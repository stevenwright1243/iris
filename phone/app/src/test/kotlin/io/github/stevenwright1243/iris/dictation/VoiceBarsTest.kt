package io.github.stevenwright1243.iris.dictation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.sin

// How dictation's bars move: pure logic. (The PC app's voice-bars.test.ts
// checks the same of its own.)
class VoiceBarsTest {
    private val frame = 1 / 60f
    private val silence = FloatArray(BANDS)

    private fun voice(loud: Float) = FloatArray(BANDS) { loud }

    // The tallest the middle bar gets over some frames.
    private fun tallest(
        bars: VoiceBars,
        bands: FloatArray,
        frames: Int,
    ): Float {
        var most = 0f
        repeat(frames) {
            bars.hear(bands, frame)
            most = maxOf(most, bars.heights[BARS / 2])
        }
        return most
    }

    // A 25th of a second of one pitch, as the mic gives it.
    private fun tone(
        hz: Int,
        loud: Double,
    ): ByteArray {
        val piece = ByteArray(1280)
        for (i in 0 until 640) {
            val sample = (loud * 32767 * sin(2 * Math.PI * hz * i / 16_000)).toInt()
            piece[2 * i] = sample.toByte()
            piece[2 * i + 1] = (sample shr 8).toByte()
        }
        return piece
    }

    @Test
    fun `tells a voice's pitches apart`() {
        assertEquals(0f, bandsOf(ByteArray(1280)).max(), 0f)
        val low = bandsOf(tone(340, 0.5))
        assertEquals(2, low.indices.maxBy { low[it] })
        val high = bandsOf(tone(2700, 0.5))
        assertEquals(7, high.indices.maxBy { high[it] })
        assertEquals(0.5f, high[7], 0.1f)
    }

    @Test
    fun `leap up at a voice, within a fifth of a second`() {
        val bars = VoiceBars()
        assertTrue(tallest(bars, silence, 60) < 0.25f)
        assertTrue(tallest(bars, voice(0.1f), 12) > 0.9f)
    }

    @Test
    fun `move as far for a quiet voice as for a loud one`() {
        val quiet = tallest(VoiceBars(), voice(0.005f), 12)
        val loud = tallest(VoiceBars(), voice(0.3f), 12)
        assertEquals(loud, quiet, 0.001f)
    }

    @Test
    fun `settle in silence`() {
        val bars = VoiceBars()
        tallest(bars, voice(0.1f), 30)
        tallest(bars, silence, 120)
        assertTrue(bars.energy < 0.05f)
        assertTrue(bars.heights.max() < 0.25f)
        assertEquals(0, bars.sparks.size)
    }

    @Test
    fun `throw sparks when the voice leaps`() {
        val bars = VoiceBars()
        bars.hear(voice(0.1f), frame)
        assertTrue(bars.sparks.size > 2)
    }
}
