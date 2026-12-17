package io.github.stevenwright1243.iris.watch

import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.FullState
import io.github.stevenwright1243.iris.data.ThreadNews
import io.github.stevenwright1243.iris.data.ThreadNewsKind
import io.github.stevenwright1243.iris.data.ThreadWatch
import org.junit.Assert.assertEquals
import org.junit.Test

class ThreadAlertsTest {
    // The contract's thread watch: on, with three pieces of news, newest
    // first (one waiting, one finished, one failed).
    private val example = (ContractExamples.message("full-state-threads.json") as FullState).threadWatch
    private val waiting = example.news[0]
    private val finished = example.news[1]
    private val failed = example.news[2]

    private fun watchWith(vararg news: ThreadNews) = example.copy(news = news.toList())

    @Test
    fun `tells each piece of news once, oldest first`() {
        val alerts = ThreadAlerts()
        assertEquals(
            ThreadAlertChanges(tell = listOf(failed, finished, waiting), watching = true),
            alerts.update(example),
        )
        assertEquals(ThreadAlertChanges(watching = true), alerts.update(example))
        assertEquals(setOf(waiting.id, finished.id, failed.id), alerts.told)
    }

    @Test
    fun `a finish seen in T3 stays quiet after leaving and restarting, other news still alerts`() {
        val alerts = ThreadAlerts()
        val other = finished.copy(id = "other|finished:1", threadId = "other", title = "Other thread")
        val watch = watchWith(waiting, finished, failed, other)
        var looks = 0
        val changes =
            alerts.update(watch) {
                looks++
                finished.title
            }
        assertEquals(listOf(failed, other, waiting), changes.tell)
        assertEquals(listOf(finished.threadId), changes.takeBack)
        assertEquals(1, looks)
        assertEquals(emptyList<ThreadNews>(), alerts.update(watch) { error("Already seen") }.tell)
        assertEquals(emptyList<ThreadNews>(), ThreadAlerts(alerts.told).update(watch).tell)
        val later = finished.copy(id = "t-lag|finished:run-10")
        assertEquals(listOf(later), alerts.update(watchWith(later)).tell)
    }

    @Test
    fun `waiting and failed never need to look at T3, and a viewed finish clears a prior request`() {
        val alerts = ThreadAlerts()
        val before = waiting.copy(threadId = finished.threadId, title = finished.title)
        val changes = alerts.update(watchWith(before, failed)) { error("Nothing finished") }
        assertEquals(listOf(failed, before), changes.tell)
        assertEquals(
            ThreadAlertChanges(takeBack = listOf(finished.threadId), watching = true),
            alerts.update(watchWith(finished, failed)) { finished.title },
        )
    }

    @Test
    fun `unknown, partial and ambiguous titles leave alerts on`() {
        val watch = watchWith(finished)
        for (title in listOf(null, "", "Fix laggy", "Fix laggy back navigation again")) {
            assertEquals(listOf(finished), ThreadAlerts().update(watch) { title }.tell)
        }
        val active = example.active.first().copy(title = finished.title)
        val duplicate = finished.copy(threadId = "other", id = "other|finished:1")
        for (ambiguous in listOf(watch.copy(active = listOf(active)), watch.copy(recent = listOf(duplicate)))) {
            assertEquals(listOf(finished), ThreadAlerts().update(ambiguous) { finished.title }.tell)
        }
        val both = watchWith(finished, duplicate)
        assertEquals(both.news, ThreadAlerts().update(both) { finished.title }.tell)
    }

    @Test
    fun `tells nothing while there's no news`() {
        val alerts = ThreadAlerts()
        assertEquals(ThreadAlertChanges(watching = true), alerts.update(watchWith()))
    }

    @Test
    fun `takes back a thread's news when the thread works again`() {
        val alerts = ThreadAlerts()
        alerts.update(example)
        assertEquals(
            ThreadAlertChanges(takeBack = listOf(waiting.threadId), watching = true),
            alerts.update(watchWith(finished, failed)),
        )
        // Gone, so no longer kept.
        assertEquals(setOf(finished.id, failed.id), alerts.told)
    }

    @Test
    fun `tells a thread's newer news in place of its older, without taking anything back`() {
        val alerts = ThreadAlerts()
        alerts.update(example)
        // The thread that waited was answered, worked, and has now finished.
        val then =
            waiting.copy(
                id = "t-port|finished:run-3",
                what = ThreadNewsKind.Finished,
                at = "2026-12-03T11:30:00.000Z",
            )
        assertEquals(
            ThreadAlertChanges(tell = listOf(then), watching = true),
            alerts.update(watchWith(then, finished, failed)),
        )
    }

    @Test
    fun `doesn't tell again what an earlier run told, and still takes it back`() {
        val alerts = ThreadAlerts(told = setOf(finished.id, failed.id))
        assertEquals(
            ThreadAlertChanges(tell = listOf(waiting), watching = true),
            alerts.update(example),
        )
        assertEquals(
            ThreadAlertChanges(takeBack = listOf(finished.threadId), watching = true),
            alerts.update(watchWith(waiting, failed)),
        )
    }

    @Test
    fun `takes everything back, and says there's nothing to watch, when the watch is turned off`() {
        val alerts = ThreadAlerts()
        alerts.update(example)
        assertEquals(
            ThreadAlertChanges(
                takeBack = listOf(waiting.threadId, finished.threadId, failed.threadId),
                watching = false,
            ),
            alerts.update(ThreadWatch()),
        )
        assertEquals(emptySet<String>(), alerts.told)
    }

    @Test
    fun `sums the threads up in a few words`() {
        assertEquals("2 working · 1 waiting on you", threadSummary(example))
        assertEquals("3 working", threadSummary(ThreadWatch(on = true, working = 3)))
        assertEquals("1 waiting on you", threadSummary(ThreadWatch(on = true, waiting = 1)))
        assertEquals("No threads working", threadSummary(ThreadWatch(on = true)))
    }
}
