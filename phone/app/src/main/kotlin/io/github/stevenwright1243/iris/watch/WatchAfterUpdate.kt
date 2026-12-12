package io.github.stevenwright1243.iris.watch

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import io.github.stevenwright1243.iris.data.settings
import io.github.stevenwright1243.iris.picture.ScreenWindows
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

// The background watch, started again after Iris is updated (the user's ask,
// 2026-12-12). Installing a new version ends Iris's process, the watch with
// it, and nothing else starts the watch until Iris is next opened: T3 Code's
// news would go untold meanwhile. So the watch keeps a mark of whether it's
// running (set when it starts, cleared when it stops itself), and Android's
// "this app was just updated" broadcast starts it again when the mark says
// it was running. The same broadcast checks dictation's button came back.

// The mark, in the app's settings file: true while the watch runs; false
// once it stopped itself; missing from versions before it was kept.
private val runningKey = booleanPreferencesKey("watchRunning")

/** Keeps the mark of whether the background watch is [running]. */
internal suspend fun saveWatchRunning(
    context: Context,
    running: Boolean,
) {
    context.settings.edit { it[runningKey] = running }
}

// Dictation's switch, as DataStoreDictationSettingStore keeps it.
private val dictationKey = booleanPreferencesKey("dictation")

// How long the accessibility service gets to come back after an update
// before dictation counts as gone (inside the 10 s Android gives `goAsync`).
private const val SERVICE_WAIT_MS = 8_000L

/**
 * With dictation on, warns if Iris's accessibility service (its button's
 * home, picture/CoverWatchService.kt) hasn't come back since the update: on
 * 2026-12-12 Android stopped it on an update and the button vanished
 * unseen. The service runs in this process, so ScreenWindows says.
 */
private suspend fun warnIfDictationGone(app: Context) {
    if (app.settings.data.first()[dictationKey] != true) return
    val back = withTimeoutOrNull(SERVICE_WAIT_MS) { ScreenWindows.on.first { it } }
    if (back == null) warnDictationServiceOff(app)
}

/**
 * Hears that Iris was just updated (named in AndroidManifest.xml) and starts
 * the background watch again if it was running. Android lets an app start a
 * foreground service from this broadcast, though nothing of it is on screen.
 */
class WatchAfterUpdate : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val app = context.applicationContext
        // `goAsync`: Android waits for `finish` before it counts the
        // broadcast as done, while the mark is read off the main thread.
        val done = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                // Missing (the version before kept no mark): started all the
                // same; it stops itself if there's nothing to watch.
                val wasRunning = app.settings.data.first()[runningKey] ?: true
                if (wasRunning && NotificationManagerCompat.from(app).areNotificationsEnabled()) {
                    // `runCatching`: if Android refuses after all, the watch
                    // starts the next time Iris is opened, as before.
                    runCatching {
                        ContextCompat.startForegroundService(app, Intent(app, WarningWatchService::class.java))
                    }
                }
                warnIfDictationGone(app)
            } finally {
                done.finish()
            }
        }
    }
}
