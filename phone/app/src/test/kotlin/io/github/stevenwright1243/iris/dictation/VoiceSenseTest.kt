package io.github.stevenwright1243.iris.dictation

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Random

// The voice sense, against the official Silero VAD's own answers for some
// speech (the repo's voice-sense/example.*), and the bars' level (which the
// PC app's voice-level.test.ts tests too).
class VoiceSenseTest {
    private val folder = File(System.getProperty("iris.voiceSense"))
    private val numbers = VoiceSense.numbersOf(File(folder, "assets/silero-vad.bin").readBytes())
    private val speech = File(folder, "example.pcm").readBytes()

    private fun sample(n: Int) = ((speech[2 * n].toInt() and 0xff) or (speech[2 * n + 1].toInt() shl 8)) / 32768f

    @Test
    fun `answers as the official model does`() {
        val sure =
            Json
                .parseToJsonElement(File(folder, "example.json").readText())
                .jsonObject
                .getValue("speaking")
                .jsonArray
                .map { it.jsonPrimitive.content.toFloat() }
        assertEquals(120, sure.size)
        val sense = VoiceSense(numbers)
        sure.forEachIndexed { n, expected ->
            val chunk = FloatArray(CHUNK) { sample(n * CHUNK + it) }
            assertEquals("chunk $n", expected, sense.hear(chunk), 0.005f)
        }
    }

    @Test
    fun `moves the bars for speech and leaves them flat for loud noise`() {
        val ear = voiceEar(VoiceSense(numbers), VoiceLevel())
        // Pieces of a 25th of a second, as the mic gives them.
        val spoken = speech.toList().chunked(1280).map { ear.hear(it.toByteArray()).level }
        assertTrue("${spoken.max()}", spoken.max() > 0.8f)
        // Three seconds, the same on every run (the generator's seed).
        val random = Random(1)
        val noise =
            (0 until 75).map {
                val piece = ByteArray(1280)
                for (i in 0 until 640) {
                    val value = (random.nextFloat() - 0.5f) * 0.3f * 32768
                    piece[2 * i] = value.toInt().toByte()
                    piece[2 * i + 1] = (value.toInt() shr 8).toByte()
                }
                ear.hear(piece).level
            }
        // Flat once the last word has died away.
        assertEquals(0f, noise.drop(25).max(), 0f)
    }

    @Test
    fun `is as high for a quiet voice as for a loud one`() {
        for (loud in listOf(0.05f, 0.2f, 0.5f)) {
            val level = VoiceLevel()
            repeat(600) { level.of(0.9f, loud, 0.032f) }
            assertTrue("$loud", level.of(0.9f, loud, 0.032f) > 0.95f)
        }
    }
}
