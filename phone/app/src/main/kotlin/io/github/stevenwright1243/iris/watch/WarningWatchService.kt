package io.github.stevenwright1243.iris.watch

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import io.github.stevenwright1243.iris.IrisApp
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.picture.ScreenWindows
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

// The background watch: it keeps its own connection to the PC app, even
// with Iris closed or another app in front, while there's something to
// watch: the thread watch is on (it then tells each piece of thread news,
// ThreadAlerts.kt), or the user wants warnings as notifications and a
// switch that can warn is on (Voice; it tells a warning that has held a
// while, WarningAlerts.kt). A foreground service, so Android lets it run,
// with the quiet notification that requires. It stops itself once there's
// nothing to watch, or the PC has been out of reach too long.

/** How often it looks again between the PC app's changes, so a held warning is told in time. */
private const val TICK_MS = 5_000L

/** How long the PC may stay out of reach before it gives up, while only warnings are watched. */
private const val GIVE_UP_MS = 60 * 60 * 1000L

/**
 * The same while the thread watch was on when the PC was last heard from:
 * longer, since thread news is wanted hours later (a thread left working
 * overnight), but not for ever, so a PC that's been turned off isn't looked
 * for all week. Iris starts the watch again the next time it's opened.
 */
private const val GIVE_UP_THREADS_MS = 12 * 60 * 60 * 1000L

class WarningWatchService : Service() {
    // `Dispatchers.Main`: everything here runs on the main thread, one thing
    // at a time, so the fields below need no locking.
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var watching: Job? = null
    private val alerts = WarningAlerts()

    // Made once the news told in earlier runs has been read (see `watch`).
    private var threadAlerts: ThreadAlerts? = null

    // The full state as last sent, while connected; null while not.
    private var latest: FullState? = null

    // When it was last connected (or started), and whether the thread
    // watch was on then.
    private var lastInReach = System.currentTimeMillis()
    private var threadsWereOn = false

    // The user's settings, as last read: warnings as notifications, and
    // thread news silently.
    private var warningsWanted = false
    private var threadsSilent = false

    // The shortcuts it has told the user about, so they can be taken back.
    private val told = mutableSetOf<String>()

    // The threads' line in its own notification, as last shown.
    private var threadsLine: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(
        intent: Intent?,
        flags: Int,
        startId: Int,
    ): Int {
        makeChannels(this)
        // Android needs this within a few seconds of being asked to start.
        // `connectedDevice`: it keeps a connection to another device, the PC.
        ServiceCompat.startForeground(
            this,
            WATCHING_ID,
            watchingNotification(this, threadsLine),
            if (Build.VERSION.SDK_INT >=
                Build.VERSION_CODES.Q
            ) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            } else {
                0
            },
        )
        if (watching == null) {
            watching = scope.launch { watch() }
            // Marked as running, so an update to Iris starts it again
            // (WatchAfterUpdate.kt).
            (application as IrisApp).markWatchRunning(true)
        }
        // Not started again by Android if it's ever stopped to save memory:
        // the next time Iris sees something to watch, it starts it.
        return START_NOT_STICKY
    }

    private suspend fun watch() {
        val app = application as IrisApp
        // Read before the first look, so news told in an earlier run isn't
        // told again. (`first()`: the value saved now.)
        threadAlerts = ThreadAlerts(app.threadNotices.told.first())
        warningsWanted = app.warningSetting.enabled.first()
        threadsSilent = app.threadNotices.silent.first()
        scope.launch {
            app.warningSetting.enabled.collect { enabled ->
                warningsWanted = enabled
                look()
            }
        }
        scope.launch { app.threadNotices.silent.collect { threadsSilent = it } }
        scope.launch {
            app.pcLink.state.collect { link ->
                latest = (link as? PcLinkState.Connected)?.state
                look()
            }
        }
        while (true) {
            delay(TICK_MS)
            look()
        }
    }

    // Looks at the full state as last sent, posting and taking back
    // warnings and thread news.
    private fun look() {
        val now = System.currentTimeMillis()
        val state = latest
        if (state == null) {
            val giveUpAfter = if (threadsWereOn) GIVE_UP_THREADS_MS else GIVE_UP_MS
            if (now - lastInReach >= giveUpAfter) stopSelf()
            return
        }
        lastInReach = now
        threadsWereOn = state.threadWatch.on
        // With warnings turned off, no shortcut counts: what was said about
        // any is taken back.
        val changes = alerts.update(if (warningsWanted) state.shortcuts else emptyList(), now)
        for (shortcut in changes.alert) {
            postWarning(this, shortcut)
            told.add(shortcut.id)
        }
        for (id in changes.takeBack) {
            takeBackWarning(this, id)
            told.remove(id)
        }
        // `?: return`: nothing more until the news told before has been read.
        val threads = threadAlerts ?: return
        val threadChanges = threads.update(state.threadWatch, ScreenWindows::viewedT3Thread)
        for (news in threadChanges.tell) postThreadNews(this, news, threadsSilent)
        for (threadId in threadChanges.takeBack) takeBackThreadNews(this, threadId)
        if (threadChanges.tell.isNotEmpty() || threadChanges.takeBack.isNotEmpty()) {
            (application as IrisApp).saveToldThreadNews(threads.told)
        }
        // Its own notification says how the threads stand, while they're watched.
        val line = if (state.threadWatch.on) threadSummary(state.threadWatch) else null
        if (line != threadsLine) {
            threadsLine = line
            updateWatchingNotification(this, line)
        }
        if (!changes.watching && !threadChanges.watching) stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        // The warnings are taken back, as nothing would take them back
        // later. Thread news stays: a thread that finished has still
        // finished.
        for (id in told) takeBackWarning(this, id)
        // Stopped on purpose, so not started again after an update. (An
        // update ends the process without coming here, so the mark stays.)
        (application as IrisApp).markWatchRunning(false)
        super.onDestroy()
    }
}
