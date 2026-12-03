package io.github.stevenwright1243.iris.data

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException

// Seam 5: what the PC link decides about its connection (PcConnection.kt),
// driven by a scripted transport that answers as each test says, on the
// coroutine test's virtual clock (`delay` waits no real time; the test moves
// the clock on with `advanceTimeBy`).
@OptIn(ExperimentalCoroutinesApi::class)
class PcConnectionTest {
    private val fullState = ContractExamples.text("full-state.json")
    private val everyState = ContractExamples.text("full-state-every-state.json")
    private val newer = ContractExamples.text("full-state-newer-version.json")
    private val refused = ContractExamples.text("refused.json")

    private fun connected(text: String) = PcLinkState.Connected(decodePcMessage(text) as FullState)

    // A scripted transport on the test's clock, answering `GET /state` with
    // each of [answers] in turn.
    private fun TestScope.transport(vararg answers: String) = ScriptedTransport({ testScheduler.currentTime }, *answers)

    // The connection's states, as collected so far, with a transport and the
    // test's clock.
    private fun TestScope.watch(transport: ScriptedTransport): List<PcLinkState> {
        val states = mutableListOf<PcLinkState>()
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) {
            pcConnection(HOST, transport) { testScheduler.currentTime }.collect { states += it }
        }
        return states
    }

    @Test
    fun `reads the full state, then follows each one the PC app sends`() =
        runTest {
            val transport = transport(fullState)
            val live = transport.nextLive()
            val states = watch(transport)
            live.send(everyState)
            runCurrent()
            assertEquals(listOf(PcLinkState.Connecting, connected(fullState), connected(everyState)), states)
        }

    @Test
    fun `after a drop, says since when, and reconnects re-reading the full state`() =
        runTest {
            val transport = transport(fullState)
            val live = transport.nextLive()
            val states = watch(transport)
            advanceTimeBy(60_000)
            // The PC goes out of reach; while it is, the state changes there.
            live.close(IOException("sent ping but didn't receive pong"))
            transport.answers += everyState
            transport.nextLive()
            runCurrent()
            assertEquals(PcLinkState.Unreachable("sent ping but didn't receive pong", 60_000), states.last())
            advanceTimeBy(FIRST_RETRY_MS + 1)
            assertEquals(connected(everyState), states.last())
            assertEquals(listOf(0L, 60_000 + FIRST_RETRY_MS), transport.stateReadAt)
        }

    @Test
    fun `keeps the first failure's time while it tries again, waiting longer each time up to the longest`() =
        runTest {
            val transport = transport()
            val states = watch(transport)
            advanceTimeBy(60_000)
            assertEquals(listOf(0L, 1_000, 3_000, 7_000, 15_000, 30_000, 45_000), transport.stateReadAt)
            assertEquals(
                setOf(PcLinkState.Unreachable("no route to host", 0)),
                states.drop(1).toSet(),
            )
        }

    @Test
    fun `waits the shortest time again after a connection that lasted`() =
        runTest {
            val transport = transport()
            watch(transport)
            advanceTimeBy(7_000 + 1) // tries at 0, 1, 3 and 7 s
            transport.answers += fullState
            val live = transport.nextLive()
            advanceTimeBy(8_000) // the try at 15 s connects
            advanceTimeBy(STEADY_MS)
            live.close() // at 45.001 s
            transport.answers += fullState
            advanceTimeBy(FIRST_RETRY_MS + 1)
            assertEquals(listOf(0L, 1_000, 3_000, 7_000, 15_000, 46_001), transport.stateReadAt)
        }

    @Test
    fun `keeps waiting longer when the PC app drops each connection as soon as it opens`() =
        runTest {
            // Each try reads the state, then the PC app closes `/live` at once.
            val transport = transport(fullState, fullState, fullState, fullState, fullState, fullState)
            watch(transport)
            advanceTimeBy(30_001)
            assertEquals(listOf(0L, 1_000, 3_000, 7_000, 15_000, 30_000), transport.stateReadAt)
        }

    @Test
    fun `counts an error from the PC app, other than a refusal, as out of reach`() =
        runTest {
            val busy = ContractExamples.text("settings-busy.json")
            val states = watch(transport(busy))
            assertEquals(PcLinkState.Unreachable((decodePcMessage(busy) as PcError).message, 0), states.last())
        }

    @Test
    fun `says when the PC app refuses this phone, and tries again`() =
        runTest {
            val transport = transport(refused, fullState)
            transport.nextLive()
            val states = watch(transport)
            assertEquals(PcLinkState.Refused((decodePcMessage(refused) as PcError).message), states.last())
            advanceTimeBy(FIRST_RETRY_MS + 1)
            assertEquals(connected(fullState), states.last())
        }

    @Test
    fun `says when the PC app's version doesn't match, even if the rest can't be read`() =
        runTest {
            val unreadable = """{ "type": "fullState", "protocolVersion": 3, "items": {} }"""
            val transport = transport(newer, unreadable)
            val states = watch(transport)
            assertEquals(PcLinkState.VersionMismatch(2), states.last())
            advanceTimeBy(FIRST_RETRY_MS + 1)
            assertEquals(PcLinkState.VersionMismatch(3), states.last())
        }

    @Test
    fun `stops following when the PC app is updated to another version meanwhile`() =
        runTest {
            val transport = transport(fullState)
            val live = transport.nextLive()
            val states = watch(transport)
            live.send(newer)
            runCurrent()
            assertEquals(PcLinkState.VersionMismatch(2), states.last())
        }

    @Test
    fun `skips a live message it can't read`() =
        runTest {
            val transport = transport(fullState)
            val live = transport.nextLive()
            val states = watch(transport)
            live.send("""{ "type": "somethingNew" }""")
            live.send(everyState)
            runCurrent()
            assertEquals(listOf(PcLinkState.Connecting, connected(fullState), connected(everyState)), states)
        }

    private companion object {
        const val HOST = "hyte.example.ts.net:4870"
    }
}

// A transport that answers as the test scripts it: `GET /state` with each
// of [answers] in turn (failing as unreachable once they run out), `/live`
// with each channel [nextLive] made in turn (none: the PC app closes it at
// once). It notes when, by [now], each state was read.
private class ScriptedTransport(
    private val now: () -> Long,
    vararg answers: String,
) : PcTransport {
    val answers = ArrayDeque(answers.toList())
    private val lives = ArrayDeque<Channel<String>>()

    /** The time of each `GET /state`. */
    val stateReadAt = mutableListOf<Long>()

    /** The next `/live`: the test sends its messages, and closes it to end it. */
    fun nextLive() = Channel<String>(Channel.UNLIMITED).also { lives += it }

    override suspend fun getState(host: String): String {
        stateReadAt += now()
        return answers.removeFirstOrNull() ?: throw IOException("no route to host")
    }

    override suspend fun followLive(
        host: String,
        onMessage: suspend (String) -> Unit,
    ) {
        val live = lives.removeFirstOrNull() ?: return
        for (text in live) onMessage(text)
    }

    override suspend fun postCommand(
        host: String,
        body: String,
    ): String = error("not used here")

    override suspend fun getBytes(
        host: String,
        path: String,
    ): ByteArray = error("not used here")
}
