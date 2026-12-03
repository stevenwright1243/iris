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
