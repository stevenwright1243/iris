package io.github.stevenwright1243.iris.watch

import io.github.stevenwright1243.iris.data.ThreadNews
import io.github.stevenwright1243.iris.data.ThreadNewsKind
import io.github.stevenwright1243.iris.data.ThreadWatch

// Decides, from the thread watch the PC app sends, which thread news to
// tell the user and which to take back. The PC app has already decided
// what's news (a thread that finished, failed or waits on the user); this
// only makes sure each piece is told once, and taken back when the PC app
// drops it (the thread works again, or the watch was turned off). Kept
// apart from Android so it can be tested; the background watch
// (WarningWatchService.kt) posts and takes back the notifications it says.

/** What to do after a look at the thread watch. */
data class ThreadAlertChanges(
    /** Tell the user these, oldest first, so the newest ends up on top. */
    val tell: List<ThreadNews> = emptyList(),
    /** Clear these threads' notifications, including any superseded by a finish seen in T3. */
    val takeBack: List<String> = emptyList(),
    /** Whether the thread watch is on: false means nothing to watch. */
    val watching: Boolean = false,
)

/** [told]: the ids of the news told before this started (kept on the phone between runs). */
class ThreadAlerts(
    told: Set<String> = emptySet(),
) {
    // The ids of the news told, and still news.
    private val toldIds = told.toMutableSet()

    // The threads with a notification up, each with the id of the news it says.
    private val showing = mutableMapOf<String, String>()

    /** The ids of the news told and still news: what to keep for the next run. */
    val told: Set<String> get() = toldIds.toSet()

    /** Looks at the thread watch as the PC app last sent it. */
    fun update(
        watch: ThreadWatch,
        viewedTitle: () -> String? = { null },
    ): ThreadAlertChanges {
        val newsIds = watch.news.map { it.id }.toSet()
        // News the PC app has dropped can't come back (a thread's next
        // news has an id of its own), so it needn't be remembered.
        toldIds.retainAll(newsIds)
        // `filter` on a map gives the entries that pass: here the threads
        // whose notification says something that's no longer news.
        val gone = showing.filter { (_, newsId) -> newsId !in newsIds }.keys.toList()
        showing.keys.removeAll(gone.toSet())
        // `add` answers false for an id told already. Sorted oldest first
        // (ISO times sort as text).
        val fresh = watch.news.filter { toldIds.add(it.id) }.sortedBy { it.at }
        // A finish already on screen counts as told, even after a restart.
        // Check once per batch, never on a timer or just for a failure or question.
        val seen =
            if (fresh.any { it.what == ThreadNewsKind.Finished }) {
                watch.viewedFinish(fresh, viewedTitle())
            } else {
                null
            }
        // Every piece of news listed has been told, now or in an earlier
        // run, so its notification may be up.
        for (news in watch.news) showing[news.threadId] = news.id
        // A thread with new news keeps its notification: the new one takes
        // the old one's place.
        val takeBack = gone.filter { it !in showing } + listOfNotNull(seen?.threadId)
        return ThreadAlertChanges(fresh.filterNot { it == seen }, takeBack, watching = watch.on)
    }
}

// T3's header gives a title, not an id. If two known threads share it,
// leave the notification alone. The same id can be in several lists.
private fun ThreadWatch.viewedFinish(
    fresh: List<ThreadNews>,
    title: String?,
): ThreadNews? {
    if (title.isNullOrBlank() || title == "Untitled thread") return null
    val match = fresh.singleOrNull { it.what == ThreadNewsKind.Finished && it.title == title } ?: return null
    if (active.any { it.title == title && it.threadId != match.threadId }) return null
    if ((news + recent.orEmpty()).any { it.title == title && it.threadId != match.threadId }) return null
    return match
}

/**
 * The thread watch in a few words, for beside the app's name on the main
 * screen, under its switch in Settings, and in the background watch's own
 * notification: how many threads are working and how
 * many wait on the user ("2 working · 1 waiting on you"), or that none are.
 */
fun threadSummary(watch: ThreadWatch): String =
    listOfNotNull(
        // `takeIf`: the text only when the count isn't zero, otherwise null,
        // which `listOfNotNull` leaves out.
        "${watch.working} working".takeIf { watch.working > 0 },
        "${watch.waiting} waiting on you".takeIf { watch.waiting > 0 },
    ).joinToString(" · ").ifEmpty { "No threads working" }
