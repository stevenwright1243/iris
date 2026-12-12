package io.github.stevenwright1243.pie.dictation

import io.github.stevenwright1243.pie.data.DictationAnswer
import io.github.stevenwright1243.pie.data.DictationFailed
import io.github.stevenwright1243.pie.data.DictationText
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException
import kotlin.coroutines.EmptyCoroutineContext

// Dictating on the phone, with a made-up mic and speech engine, on the
// test's own clock.
@OptIn(ExperimentalCoroutinesApi::class)
class DictationTest {
    // What the mic gives once it's on, and what the engine answers each time
    // it's asked (a lambda, so one can throw or wait for ever).
    private var spoken = listOf(sound(16_000), sound(16_000))
    private var micFails = false
    private var earFails = false
    private val answers = mutableListOf<suspend () -> DictationAnswer>({ text })

    // How many bytes the engine was given each time, and how often it was warmed.
    private val heard = mutableListOf<Int>()
    private var warmed = 0

    // What was put in the field, and whether it takes it.
    private val putIn = mutableListOf<DictationText>()
    private var fieldTakes = true

    // Half a second of sound for every 16,000 bytes.
    private fun sound(bytes: Int) = ByteArray(bytes) { 20 }

    private val text = DictationText("Is Tailscale up? Ask Snowball.", pressEnter = true)

    private fun TestScope.dictation() =
        Dictation(
            backgroundScope,
            { onPiece ->
                if (micFails) throw IOException("no mic")
                spoken.forEach(onPiece)
                awaitCancellation()
            },
            warm = { warmed++ },
            hear = { recording ->
                heard += recording.size
                answers.removeAt(0)()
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
            dictation.start(held = false)
            runCurrent()
            assertEquals(0.5f, dictation.loudness.value, 0f)
            dictation.cancel()
            runCurrent()
            assertEquals(0f, dictation.loudness.value, 0f)
            earFails = true
            dictation.start(held = false)
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `warms the engine as it starts, and hears the whole recording at the end`() =
        runTest {
            val dictation = dictation()
            dictation.start(held = true)
            assertEquals(1, warmed)
            assertEquals(DictationState.Listening(held = true), dictation.state.value)
            runCurrent()
            assertEquals(emptyList<Int>(), heard)
            dictation.finish()
            assertEquals(DictationState.Working, dictation.state.value)
            advanceTimeBy(1000)
            assertEquals(DictationState.Idle, dictation.state.value)
            assertEquals(listOf(32_000), heard)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `a dropped dictation puts nothing in`() =
        runTest {
            val dictation = dictation()
            dictation.start(held = false)
            runCurrent()
            dictation.cancel()
            assertEquals(DictationState.Idle, dictation.state.value)
            dictation.finish()
            advanceTimeBy(10_000)
            assertEquals(emptyList<DictationText>(), putIn)
            assertEquals(emptyList<Int>(), heard)
        }

    @Test
    fun `keeps the speech to try again when the engine throws`() =
        runTest {
            answers.add(0) { throw IllegalStateException("The model isn't there.") }
            val dictation = dictation()
            dictation.start(held = false)
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Failed("The model isn't there."), dictation.state.value)
            dictation.retry()
            assertEquals(DictationState.Working, dictation.state.value)
            advanceTimeBy(1000)
            assertEquals(DictationState.Idle, dictation.state.value)
            // The same recording both times.
            assertEquals(listOf(32_000, 32_000), heard)
            assertEquals(listOf(text), putIn)
        }

    @Test
    fun `fails, with a message, when the engine takes too long`() =
        runTest {
            answers.add(0) { awaitCancellation() }
            val dictation = dictation()
            dictation.start(held = false)
            runCurrent()
            dictation.finish()
            advanceTimeBy(61_000)
            assertEquals(
                DictationState.Failed("Working out the words took too long. Try again."),
                dictation.state.value,
            )
            assertEquals(emptyList<DictationText>(), putIn)
        }

    @Test
    fun `says what went wrong when the engine answers with a failure`() =
        runTest {
            answers[0] = { DictationFailed("The speech engine stopped. Try again.") }
            val dictation = dictation()
            dictation.start(held = false)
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
            dictation.start(held = false)
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Says(DictationSays.Copied), dictation.state.value)
            advanceTimeBy(5000)
            assertEquals(DictationState.Idle, dictation.state.value)
        }

    @Test
    fun `says so when no words were heard`() =
        runTest {
            answers[0] = { DictationText("") }
            val dictation = dictation()
            dictation.start(held = false)
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Says(DictationSays.NoWords), dictation.state.value)
            assertEquals(emptyList<DictationText>(), putIn)
        }

    @Test
    fun `says so when the mic can't be had, or gives only silence`() =
        runTest {
            val dictation = dictation()
            micFails = true
            dictation.start(held = false)
            runCurrent()
            assertEquals(DictationState.Says(DictationSays.NoMic), dictation.state.value)
            micFails = false
            spoken = listOf(ByteArray(32_000))
            dictation.start(held = false)
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Says(DictationSays.NoSound), dictation.state.value)
            assertEquals(emptyList<DictationText>(), putIn)
            assertEquals(emptyList<Int>(), heard)
        }

    @Test
    fun `a slip of the finger is nothing`() =
        runTest {
            spoken = listOf(sound(3200))
            val dictation = dictation()
            dictation.start(held = true)
            runCurrent()
            dictation.finish()
            advanceTimeBy(1000)
            assertEquals(DictationState.Idle, dictation.state.value)
            assertEquals(emptyList<DictationText>(), putIn)
            assertEquals(emptyList<Int>(), heard)
        }

    @Test
    fun `ends by itself after five minutes`() =
        runTest {
            val dictation = dictation()
            dictation.start(held = false)
            advanceTimeBy(5 * 60_000L + 2000)
            assertEquals(listOf(text), putIn)
            advanceUntilIdle()
        }
}
