package io.github.stevenwright1243.iris.watch

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.github.stevenwright1243.iris.MainActivity
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.Shortcut

// The background watch's notifications: a quiet one that stays while it
// watches (Android requires one for a foreground service), and one per
// shortcut that warns, which makes a sound and opens the app that goes with
// it (AudioRelay for Voice) when tapped.

private const val WATCHING_CHANNEL = "watching"
private const val WARNINGS_CHANNEL = "warnings"

/** The watching notification's id (any number of the app's own). */
const val WATCHING_ID = 1

/** Each warning's own notification, by shortcut id (a tag), under this id. */
private const val WARNING_ID = 2

/** Makes the two channels (doing it again changes nothing). */
fun makeChannels(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    manager.createNotificationChannel(
        NotificationChannelCompat
            .Builder(WATCHING_CHANNEL, NotificationManagerCompat.IMPORTANCE_MIN)
            .setName(context.getString(R.string.watching_channel))
            .build(),
    )
    manager.createNotificationChannel(
        NotificationChannelCompat
            .Builder(WARNINGS_CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
            .setName(context.getString(R.string.warnings_channel))
            .build(),
    )
}

// Opens Iris (its main screen) when tapped.
private fun openIris(context: Context): PendingIntent =
    PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

/** The quiet notification shown while the watch runs. */
fun watchingNotification(context: Context): Notification =
    NotificationCompat
        .Builder(context, WATCHING_CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(context.getString(R.string.watching_title))
        .setContentText(context.getString(R.string.watching_text))
        .setContentIntent(openIris(context))
        .setOngoing(true)
        .setSilent(true)
        .build()

/**
 * Tells the user [shortcut] needs them: its warning, opening the app that
 * goes with it when tapped (or Iris, if that app isn't installed).
 * Notifications the user has turned off are skipped.
 */
fun postWarning(
    context: Context,
    shortcut: Shortcut,
) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    // `getLaunchIntentForPackage`: the app's own start screen, or null if
    // it isn't installed (or this app can't see it: the manifest's <queries>).
    val app = shortcut.phoneApp?.let { context.packageManager.getLaunchIntentForPackage(it) }
    val tap =
        if (app == null) {
            openIris(context)
        } else {
            PendingIntent.getActivity(
                context,
                shortcut.id.hashCode(),
                app.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        }
    val notification =
        NotificationCompat
            .Builder(context, WARNINGS_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(shortcut.name)
            .setContentText(shortcut.warning)
            .setStyle(NotificationCompat.BigTextStyle().bigText(shortcut.warning))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .build()
    // Checked above; the linter wants the permission's own exception handled too.
    try {
        manager.notify(shortcut.id, WARNING_ID, notification)
    } catch (_: SecurityException) {
        // Notifications turned off meanwhile.
    }
}

/** Takes back the warning about the shortcut [shortcutId]. */
fun takeBackWarning(
    context: Context,
    shortcutId: String,
) = NotificationManagerCompat.from(context).cancel(shortcutId, WARNING_ID)
