package io.github.stevenwright1243.iris.watch

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import io.github.stevenwright1243.iris.IrisApp
import io.github.stevenwright1243.iris.data.PcLinkState
import io.github.stevenwright1243.iris.data.Shortcut
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// The background watch: while the user wants warnings as notifications and
// a switch that can warn is on (Voice), it keeps its own connection to the
// PC app, even with Iris closed or another app in front, and tells the user
// when a warning has held a while (WarningAlerts.kt). A foreground service,
// so Android lets it run, with the quiet notification that requires. It
// stops itself once nothing that can warn is on, the setting is turned off,
// or the PC has been out of reach for an hour.

/** How often it looks again between the PC app's changes, so a held warning is told in time. */
private const val TICK_MS = 5_000L

/** How long the PC may stay out of reach before it gives up. */
private const val GIVE_UP_MS = 60 * 60 * 1000L

class WarningWatchService : Service() {
    // `Dispatchers.Main`: everything here runs on the main thread, one thing
    // at a time, so the fields below need no locking.
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var watching: Job? = null
    private val alerts = WarningAlerts()

    // The shortcuts as last sent, while connected; null while not.
    private var latest: List<Shortcut>? = null

    // When it was last connected (or started).
    private var lastInReach = System.currentTimeMillis()

    // The shortcuts it has told the user about, so they can be taken back.
    private val told = mutableSetOf<String>()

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
            watchingNotification(this),
            if (Build.VERSION.SDK_INT >=
                Build.VERSION_CODES.Q
            ) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            } else {
                0
            },
        )
        if (watching == null) watching = scope.launch { watch() }
        // Not started again by Android if it's ever stopped to save memory:
        // the next time Iris sees a switch that can warn on, it starts it.
        return START_NOT_STICKY
    }

    private suspend fun watch() {
        val app = application as IrisApp
        scope.launch {
            app.warningSetting.enabled.collect { enabled -> if (!enabled) stopSelf() }
        }
        scope.launch {
            app.pcLink.state.collect { link ->
                latest = (link as? PcLinkState.Connected)?.state?.shortcuts
                look()
            }
        }
        while (true) {
            delay(TICK_MS)
            look()
        }
    }

    // Looks at the shortcuts as last sent, posting and taking back warnings.
    private fun look() {
        val now = System.currentTimeMillis()
        val shortcuts = latest
        if (shortcuts == null) {
            if (now - lastInReach >= GIVE_UP_MS) stopSelf()
            return
        }
        lastInReach = now
        val changes = alerts.update(shortcuts, now)
        for (shortcut in changes.alert) {
            postWarning(this, shortcut)
            told.add(shortcut.id)
        }
        for (id in changes.takeBack) {
            takeBackWarning(this, id)
            told.remove(id)
        }
        if (!changes.watching) stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        for (id in told) takeBackWarning(this, id)
        super.onDestroy()
    }
}
