package io.github.stevenwright1243.iris.picture

import org.webrtc.VideoFrame
import kotlin.math.roundToInt

/**
 * Theater's backdrop, from Hermit Purple's (and its source, the user's
 * mobile novels app): the LG's middle, cut to the screen's shape and
 * shrunk to a tiny picture ([width] by [height], about 24 times smaller
 * than the screen), as a running average of frames (35% of each new one,
 * so the stream's flicker doesn't make blocks shimmer). The page stretches
 * it over the screen, which blurs it almost for free, and darkens it.
 * Sampled about 30 times a second, not every frame. [onPixels] gets each
 * new average (ARGB), on WebRTC's frame thread.
 */
class Backdrop(
    private val width: Int,
    private val height: Int,
    private val onPixels: (IntArray) -> Unit,
) {
    private val average = FloatArray(width * height * 3)
    private var empty = true
    private var sampledAtNs = 0L

    /** Takes a frame (of the whole LG) into the average, if it's time. */
    fun offer(frame: VideoFrame) {
        val now = System.nanoTime()
        if (!empty && now - sampledAtNs < EVERY_NS) return
        sampledAtNs = now
        val buffer = frame.buffer
        // The LG's middle in the screen's shape: as tall as the frame, cut
        // at the sides (the LG is far wider than the phone).
        val cutHeight = buffer.height
        val cutWidth = (cutHeight * width.toFloat() / height).roundToInt().coerceIn(2, buffer.width)
        val left = (buffer.width - cutWidth) / 2
        val small = buffer.cropAndScale(left, 0, cutWidth, cutHeight, width, height)
        val i420 = small.toI420()
        small.release()
        if (i420 == null) return
        try {
            blend(i420)
        } finally {
            i420.release()
        }
        onPixels(pixels())
    }

    // The new frame's colours (BT.601, from YUV), blended into the average.
    private fun blend(i420: VideoFrame.I420Buffer) {
        val share = if (empty) 1f else BLEND
        empty = false
        val y = i420.dataY
        val u = i420.dataU
        val v = i420.dataV
        for (row in 0 until height) {
            for (column in 0 until width) {
                val luma = (y.get(row * i420.strideY + column).toInt() and 0xff) - 16
                val chromaAt = (row / 2) * i420.strideU + column / 2
                val blue = (u.get(chromaAt).toInt() and 0xff) - 128
                val red = (v.get((row / 2) * i420.strideV + column / 2).toInt() and 0xff) - 128
                val at = (row * width + column) * 3
                mix(at, 1.164f * luma + 1.596f * red, share)
                mix(at + 1, 1.164f * luma - 0.392f * blue - 0.813f * red, share)
                mix(at + 2, 1.164f * luma + 2.017f * blue, share)
            }
        }
    }

    private fun mix(
        at: Int,
        value: Float,
        share: Float,
    ) {
        average[at] += (value.coerceIn(0f, 255f) - average[at]) * share
    }

    private fun pixels() =
        IntArray(width * height) { index ->
            val at = index * 3
            (0xff shl 24) or
                (average[at].toInt() shl 16) or
                (average[at + 1].toInt() shl 8) or
                average[at + 2].toInt()
        }

    private companion object {
        // Between samples: about 30 a second. (Hermit Purple's 15 a second,
        // blending 15%, took about a second to follow a change, which the
        // user found laggy, 2026-12-03.)
        const val EVERY_NS = 33_000_000L

        // How much of each new frame goes into the average: a change is
        // about 90% there after 6 samples, a fifth of a second.
        const val BLEND = 0.35f
    }
}
