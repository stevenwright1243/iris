package io.github.stevenwright1243.iris.dictation

import io.github.stevenwright1243.iris.data.ContractExamples
import io.github.stevenwright1243.iris.data.DictationText
import io.github.stevenwright1243.iris.data.DictationTransport
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import kotlin.coroutines.EmptyCoroutineContext

// Dictating on the phone, with a made-up mic and PC, on the test's own clock.
@OptIn(ExperimentalCoroutinesApi::class)
class DictationTest {
    // What the mic gives once it's on, what the PC answers each time it's
    // asked (null: out of reach), and what it was sent.
    private var spoken = listOf(sound(16_000), sound(16_000))
    private var micFails = false
    private var earFails = false
    private val answers = mutableListOf<String?>(ContractExamples.text("dictation-text.json"))
    private val sent = mutableListOf<Int>()

    // What was put in the field, and whether it takes it.
    private val putIn = mutableListOf<DictationText>()
    private var fieldTakes = true

    // Half a second of sound for every 16,000 bytes.
    private fun sound(bytes: Int) = ByteArray(bytes) { 20 }

    private val text = DictationText("Is Tailscale up? Ask Snowball.", pressEnter = true)

    private fun TestScope.dictation() =
        Dictation(
            backgroundScope,
            flowOf("hyte"),
            { onPiece ->
                if (micFails) throw IOException("no mic")
                spoken.forEach(onPiece)
                awaitCancellation()
            },
            DictationTransport { host, speech ->
                assertEquals("hyte:4870", host)
                var bytes = 0
                for (piece in speech) bytes += piece.size
                sent += bytes
                answers.removeAt(0) ?: throw IOException("no route to host")
            },
            newEar = {
                if (earFails) throw IOException("no numbers")
                VoiceEar { Heard(level = 0.5f, sure = 0.9f) }
            },
            // The test's own clock.
            hearing = EmptyCoroutineContext,
            putIn = {
                putIn += it
                fieldTakes
            },
        )

    @Test
    fun `moves the bars while it listens, and dictates without them if need be`() =
        runTest {
            val dictation = dictation()
            dictation.start()
            runCurrent()
            assertEquals(0.5f, dictation.loudness.value, 0f)
            dictation.cancel()
            runCurrent()
            assertEquals(0f, dictation.loudness.value, 0f)
            earFails = true
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `sends what's said and puts the PC's text in`() =
        runTest {
            val dictation = dictation()
            dictation.start()
            assertEquals(DictationState.Listening, dictation.state.value)
            assertTrue(dictation.micOn.value)
            runCurrent()
            dictation.finish()
            assertEquals(DictationState.Working, dictation.state.value)
            // The mic stays on a moment, for a last word.
            assertTrue(dictation.micOn.value)
            advanceTimeBy(1000)
            assertFalse(dictation.micOn.value)
            assertEquals(DictationState.Idle, dictation.state.value)
            assertEquals(listOf(32_000), sent)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `a dropped dictation puts nothing in`() =
        runTest {
            val dictation = dictation()
            dictation.start()
            runCurrent()
            dictation.cancel()
            assertEquals(DictationState.Idle, dictation.state.value)
            assertFalse(dictation.micOn.value)
            dictation.finish()
            advanceTimeBy(10_000)
            assertEquals(emptyList<DictationText>(), putIn)
        }

    @Test
    fun `sends it all again by itself when the connection is lost on the way`() =
        runTest {
            answers.add(0, null)
            val dictation = dictation()
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(listOf(32_000, 32_000), sent)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `keeps the speech to try again when the PC can't be reached`() =
        runTest {
            answers.add(0, null)
            answers.add(0, null)
            val dictation = dictation()
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(60_000)
            assertEquals(DictationState.Failed(null), dictation.state.value)
            dictation.retry()
            advanceTimeBy(1000)
            assertEquals(DictationState.Idle, dictation.state.value)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `says what went wrong on the PC`() =
        runTest {
            answers[0] = ContractExamples.text("dictation-failed.json")
            val dictation = dictation()
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(
                DictationState.Failed("The speech engine stopped. Try again."),
                dictation.state.value,
            )
        }

    @Test
    fun `says so, for a moment, when the text is only on the clipboard`() =
        runTest {
            fieldTakes = false
            val dictation = dictation()
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Says(DictationSays.Copied), dictation.state.value)
            advanceTimeBy(5000)
            assertEquals(DictationState.Idle, dictation.state.value)
        }

    @Test
    fun `says so when the mic can't be had, or gives only silence`() =
        runTest {
            val dictation = dictation()
            micFails = true
            dictation.start()
            runCurrent()
            assertEquals(DictationState.Says(DictationSays.NoMic), dictation.state.value)
            micFails = false
            spoken = listOf(ByteArray(32_000))
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Says(DictationSays.NoSound), dictation.state.value)
            assertEquals(emptyList<DictationText>(), putIn)
        }

    @Test
    fun `a slip of the finger is nothing`() =
        runTest {
            spoken = listOf(sound(3200))
            val dictation = dictation()
            dictation.start()
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Idle, dictation.state.value)
            assertEquals(emptyList<DictationText>(), putIn)
        }

    @Test
    fun `ends by itself after five minutes`() =
        runTest {
            val dictation = dictation()
            dictation.start()
            advanceTimeBy(5 * 60_000L + 2000)
            assertEquals(listOf(text), putIn)
            advanceUntilIdle()
        }
}
