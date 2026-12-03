package io.github.stevenwright1243.iris.watch

import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import io.github.stevenwright1243.iris.data.WarningSettingStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Starts the background watch (WarningWatchService.kt), if the user wants
 * warnings as notifications and allows Iris's notifications. Asked while Iris
 * is on screen (Android lets only an app in front start one); the watch stops
 * itself when there's nothing to watch. A `fun interface`, so a test can
 * pass a lambda.
 */
fun interface WarningWatch {
    fun keepWatching()
}

class AndroidWarningWatch(
    private val context: Context,
    private val setting: WarningSettingStore,
    private val scope: CoroutineScope,
) : WarningWatch {
    override fun keepWatching() {
        scope.launch {
            if (!setting.enabled.first()) return@launch
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return@launch
            // `runCatching`: Android refuses (throws) if Iris isn't in front
            // after all; it's asked again next time.
            runCatching {
                ContextCompat.startForegroundService(context, Intent(context, WarningWatchService::class.java))
            }
        }
    }
}
