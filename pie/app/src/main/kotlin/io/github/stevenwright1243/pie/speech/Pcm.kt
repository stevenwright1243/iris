package io.github.stevenwright1243.pie.speech

/**
 * The recording's 16-bit little-endian numbers (what the mic gives) as the
 * engine wants them: each from -1 to 1. A last odd byte, half a number, is
 * left out.
 */
fun pcmToFloats(bytes: ByteArray): FloatArray =
    FloatArray(bytes.size / 2) { i ->
        // Two bytes to a number: the low one first, the high one's sign kept.
        val sample = (bytes[2 * i].toInt() and 0xff) or (bytes[2 * i + 1].toInt() shl 8)
        sample / 32_768f
    }
