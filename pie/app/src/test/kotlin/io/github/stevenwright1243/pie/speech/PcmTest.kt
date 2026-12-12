package io.github.stevenwright1243.pie.speech

import org.junit.Assert.assertArrayEquals
import org.junit.Test

class PcmTest {
    @Test
    fun `reads little-endian 16-bit numbers as -1 to 1`() {
        // 0, 16384 (0x4000), -32768 (0x8000), -1 (0xFFFF), and half a number left over.
        val bytes = byteArrayOf(0, 0, 0, 0x40, 0, 0x80.toByte(), 0xFF.toByte(), 0xFF.toByte(), 7)
        assertArrayEquals(floatArrayOf(0f, 0.5f, -1f, -1 / 32_768f), pcmToFloats(bytes), 0f)
    }
}
