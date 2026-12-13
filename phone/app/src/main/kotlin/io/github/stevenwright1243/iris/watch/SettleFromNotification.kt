package io.github.stevenwright1243.iris.watch

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.stevenwright1243.iris.IrisApp
import io.github.stevenwright1243.iris.R
import io.github.stevenwright1243.iris.data.CommandAnswer
import io.github.stevenwright1243.iris.data.PhoneLog
import io.github.stevenwright1243.iris.data.settleThread
import io.github.stevenwright1243.iris.ui.projects.threadNewsKey
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

// How long the PC app has to settle it: Android gives a broadcast about 10 s.
private const val SETTLE_MS = 8_000L

/**
 * The Settle button on a T3 Code thread's notification (the user's ask,
 * 2026-12-12): settles the thread in T3 Code through the PC app, as a long
 * press on it in Iris does, then takes the notification away and the thread
 * off Iris's T3 row. If T3 Code won't, or the PC can't be reached, the
 * notification says why instead.
 */
class SettleFromNotification : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        val threadId = intent.getStringExtra(EXTRA_THREAD) ?: return
        val newsId = intent.getStringExtra(EXTRA_NEWS) ?: return
        val title = intent.getStringExtra(EXTRA_TITLE).orEmpty()
        val app = context.applicationContext as IrisApp
        // `goAsync`: Android keeps the app alive past `onReceive` until
        // `finish`, for the PC app's answer.
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try {
                val answer = withTimeoutOrNull(SETTLE_MS) { app.pcLink.settleThread(threadId) }
                when (answer) {
                    is CommandAnswer.Done -> {
                        app.threadDismissStore.dismiss(threadNewsKey(newsId))
                        takeBackThreadNews(context, threadId)
                    }

                    is CommandAnswer.NotDone -> {
                        sayNotSettled(context, threadId, title, answer.message)
                    }

                    null -> {
                        sayNotSettled(context, threadId, title, context.getString(R.string.thread_settle_slow))
                    }
                }
                PhoneLog.say("threads", "settled from a notification: ${answer?.let { it::class.simpleName }}")
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        const val EXTRA_THREAD = "threadId"
        const val EXTRA_NEWS = "newsId"
        const val EXTRA_TITLE = "title"
    }
}
