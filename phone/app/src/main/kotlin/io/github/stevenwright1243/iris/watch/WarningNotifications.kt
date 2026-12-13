package io.github.stevenwright1243.iris.watch

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.net.toUri
import io.github.stevenwright1243.iris.MainActivity
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.Shortcut
import io.github.stevenwright1243.iris.data.ThreadNews
import io.github.stevenwright1243.iris.data.ThreadNewsKind
import io.github.stevenwright1243.iris.data.isWebAddress
import io.github.stevenwright1243.iris.ui.projects.OpenThreads
import io.github.stevenwright1243.iris.ui.projects.T3_START

// The background watch's notifications: a quiet one that stays while it
// watches (Android requires one for a foreground service), which opens Iris
// with T3 Code's dropdown open when tapped while the thread watch is on;
// one per shortcut that warns, which makes a sound and opens the app that
// goes with it (AudioRelay for Voice) when tapped; and one per thread in
// the news, which opens that thread in T3 Code's app when tapped (the
// user's ask, 2026-12-12).

private const val WATCHING_CHANNEL = "watching"
private const val WARNINGS_CHANNEL = "warnings"

// Thread news has two channels, since Android fixes a channel's sound when
// it's made: one that sounds and pops up, and one that only shows in the
// list. The Silent setting picks which one each notification goes to.
private const val THREADS_CHANNEL = "threads"
private const val THREADS_SILENT_CHANNEL = "threadsSilent"

/** The watching notification's id (any number of the app's own). */
const val WATCHING_ID = 1

/** Each warning's own notification, by shortcut id (a tag), under this id. */
private const val WARNING_ID = 2

/** Each thread's own notification, by thread id (a tag), under this id. */
private const val THREAD_ID = 3

/** The New thread button's request code, apart from the other taps'. */
private const val NEW_THREAD_REQUEST = 4

/** Makes the channels (doing it again changes nothing). */
fun makeChannels(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    manager.createNotificationChannel(
        NotificationChannelCompat
            .Builder(THREADS_CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
            .setName(context.getString(R.string.threads_channel))
            .build(),
    )
    // `IMPORTANCE_LOW`: in the list, with no sound, vibration or pop-up.
    manager.createNotificationChannel(
        NotificationChannelCompat
            .Builder(THREADS_SILENT_CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
            .setName(context.getString(R.string.threads_silent_channel))
            .build(),
    )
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

// Opens Iris on the projects screen with T3 Code's dropdown open
// (OpenThreads.kt). CLEAR_TOP and SINGLE_TOP: an Iris already open gets the
// ask through onNewIntent rather than a second copy of its screen.
private fun openThreads(context: Context): PendingIntent =
    PendingIntent.getActivity(
        context,
        THREAD_ID,
        Intent(context, MainActivity::class.java)
            .putExtra(OpenThreads.EXTRA, true)
            .addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
            ),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

// Opens Iris (its main screen) when tapped.
private fun openIris(context: Context): PendingIntent =
    PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

// The New thread button's tap: T3 Code's start page, which T3 Code's app
// answers (the browser, without it).
private fun newThread(context: Context): PendingIntent =
    PendingIntent.getActivity(
        context,
        NEW_THREAD_REQUEST,
        Intent(Intent.ACTION_VIEW, T3_START.toUri())
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

/**
 * The quiet notification shown while the watch runs. [threads]: how T3
 * Code's threads stand, in a few words, while the thread watch is on; null
 * while it isn't. Tapped, it opens Iris, with T3 Code's dropdown open while
 * the thread watch is on; expanded, it has a New thread button then.
 */
fun watchingNotification(
    context: Context,
    threads: String? = null,
): Notification =
    NotificationCompat
        .Builder(context, WATCHING_CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(context.getString(R.string.watching_title))
        .setContentText(
            // `?.let`: the threads' line when there is one, otherwise the usual text.
            threads?.let { context.getString(R.string.watching_threads, it) }
                ?: context.getString(R.string.watching_text),
        ).setContentIntent(if (threads == null) openIris(context) else openThreads(context))
        .apply {
            // Expanded, a New thread button that opens T3 Code's start page,
            // as the plus on T3's row does (the user's ask, 2026-12-12).
            if (threads != null) {
                addAction(R.drawable.ic_add, context.getString(R.string.t3_new_thread_short), newThread(context))
            }
        }.setOngoing(true)
        .setSilent(true)
        .build()

/** Shows the watching notification again, with how the threads stand now. */
fun updateWatchingNotification(
    context: Context,
    threads: String?,
) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    try {
        manager.notify(WATCHING_ID, watchingNotification(context, threads))
    } catch (_: SecurityException) {
        // Notifications turned off meanwhile.
    }
}

/**
 * Tells the user a piece of thread news: the thread's title, and what
 * happened, with its project. Tapping it opens the thread's own page, which
 * T3 Code's app answers (the browser, without it), as a tap on the thread in
 * Iris does; or, when the PC app sent no page, Iris with T3 Code's dropdown
 * open. [silent]: no sound, vibration or pop-up. A thread's newer news
 * takes the place of its older.
 */
fun postThreadNews(
    context: Context,
    news: ThreadNews,
    silent: Boolean,
) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    val what =
        context.getString(
            when (news.what) {
                ThreadNewsKind.Finished -> R.string.thread_finished
                ThreadNewsKind.Failed -> R.string.thread_failed
                ThreadNewsKind.Waiting -> R.string.thread_waiting
                ThreadNewsKind.Unknown -> R.string.thread_news_unknown
            },
        )
    // "Failed · Iris", then why (or what it waits on) on a line of its own.
    val text =
        listOfNotNull(
            if (news.project.isBlank()) what else "$what · ${news.project}",
            news.detail,
        ).joinToString("\n")
    // Only a web page's address is ever opened, whatever the PC app sends.
    // Each thread's tap its own (`threadId.hashCode()`), so one thread's
    // notification never opens another's page.
    val page = news.link?.takeIf { isWebAddress(it) }
    val tap =
        if (page == null) {
            openThreads(context)
        } else {
            PendingIntent.getActivity(
                context,
                news.threadId.hashCode(),
                Intent(Intent.ACTION_VIEW, page.toUri())
                    .addCategory(Intent.CATEGORY_BROWSABLE)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        }
    val notification =
        NotificationCompat
            .Builder(context, if (silent) THREADS_SILENT_CHANNEL else THREADS_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(news.title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(tap)
            .setAutoCancel(true)
            // For Android 7, which has no channels: the same choice, said
            // on the notification itself.
            .setPriority(if (silent) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
            .setSilent(silent)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .apply {
                // A thread that finished or failed can be settled from here;
                // T3 Code won't settle one waiting on the user.
                if (news.what == ThreadNewsKind.Finished || news.what == ThreadNewsKind.Failed) {
                    addAction(R.drawable.ic_check, context.getString(R.string.t3_settle), settle(context, news))
                }
            }.build()
    try {
        manager.notify(news.threadId, THREAD_ID, notification)
    } catch (_: SecurityException) {
        // Notifications turned off meanwhile.
    }
}

// The Settle button's tap: SettleFromNotification, told which thread. Each
// thread's its own (`threadId.hashCode()`), so it never settles another.
private fun settle(
    context: Context,
    news: ThreadNews,
): PendingIntent =
    PendingIntent.getBroadcast(
        context,
        news.threadId.hashCode(),
        Intent(context, SettleFromNotification::class.java)
            .putExtra(SettleFromNotification.EXTRA_THREAD, news.threadId)
            .putExtra(SettleFromNotification.EXTRA_NEWS, news.id)
            .putExtra(SettleFromNotification.EXTRA_TITLE, news.title),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

/**
 * Says, in place of the thread's notification, that it wasn't settled, and
 * why ([why]); quietly. Tapped, it opens Iris with T3 Code's dropdown open.
 */
fun sayNotSettled(
    context: Context,
    threadId: String,
    title: String,
    why: String,
) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    val text = context.getString(R.string.thread_not_settled, why)
    val notification =
        NotificationCompat
            .Builder(context, THREADS_SILENT_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openThreads(context))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .build()
    try {
        manager.notify(threadId, THREAD_ID, notification)
    } catch (_: SecurityException) {
        // Notifications turned off meanwhile.
    }
}

/** Takes back what was said about the thread [threadId]. */
fun takeBackThreadNews(
    context: Context,
    threadId: String,
) = NotificationManagerCompat.from(context).cancel(threadId, THREAD_ID)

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

/** The warning that dictation's button is gone, under this id. */
private const val DICTATION_OFF_ID = 4

/**
 * Warns that dictation's button is gone because Iris's accessibility service
 * isn't running (after an update, the user's ask, 2026-12-12: Android had
 * stopped it and the button vanished unseen). A tap opens Android's
 * accessibility settings, where Iris is switched on again.
 */
fun warnDictationServiceOff(context: Context) {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return
    makeChannels(context)
    val tap =
        PendingIntent.getActivity(
            context,
            DICTATION_OFF_ID,
            Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    val words = context.getString(R.string.dictation_service_off_warning)
    val notification =
        NotificationCompat
            .Builder(context, WARNINGS_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.dictation_service_off_title))
            .setContentText(words)
            .setStyle(NotificationCompat.BigTextStyle().bigText(words))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .build()
    try {
        manager.notify(DICTATION_OFF_ID, notification)
    } catch (_: SecurityException) {
        // Notifications turned off meanwhile.
    }
}

/** Takes back the warning about the shortcut [shortcutId]. */
fun takeBackWarning(
    context: Context,
    shortcutId: String,
) = NotificationManagerCompat.from(context).cancel(shortcutId, WARNING_ID)
