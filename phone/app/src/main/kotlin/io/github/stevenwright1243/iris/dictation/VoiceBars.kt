package io.github.stevenwright1243.iris.dictation

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

// How dictation's bars move (pure logic), lively by the user's ask
// (2026-12-10): each on a spring that overshoots, driven by one pitch band
// of the voice, with sparks flying off when the voice leaps. The PC app's
// voice-bars.ts is the same thing in TypeScript: change both.

// The pitch bands of the voice, low to high, each by its middle in Hz.
private val BAND_HZ = floatArrayOf(140f, 220f, 340f, 520f, 800f, 1200f, 1800f, 2700f, 4000f)

/** How many pitch bands of the voice there are. */
val BANDS = BAND_HZ.size

/** How many bars: the lowest band's in the middle, the rest in pairs outwards. */
val BARS = BANDS * 2 - 1

// A hundredth of a second: what each band's loudness is told from.
private const val BLOCK = SAMPLE_RATE / 100

/**
 * How loud each pitch band of [piece] is (16-bit little-endian numbers), 0
 * to 1: in its loudest hundredth of a second. (Goertzel's method, which
 * tells how much of one pitch there is in a sound.)
 */
fun bandsOf(piece: ByteArray): FloatArray {
    val count = piece.size / 2
    val samples =
        FloatArray(count) { i ->
            ((piece[2 * i].toInt() and 0xff) or (piece[2 * i + 1].toInt() shl 8)) / 32768f
        }
    return FloatArray(BANDS) { band ->
        val turn = 2 * cos(2 * Math.PI.toFloat() * BAND_HZ[band] / SAMPLE_RATE)
        var loudest = 0f
        for (start in 0..count - BLOCK step BLOCK) {
            var one = 0f
            var two = 0f
            for (i in start until start + BLOCK) {
                val next = samples[i] + turn * one - two
                two = one
                one = next
            }
            val power = one * one + two * two - turn * one * two
            loudest = max(loudest, 2 * sqrt(max(0f, power)) / BLOCK)
        }
        loudest
    }
}

/** A spark: where it is ([x] 0 to 1 across, [y] from the middle up, 1 the top) and how much of its life is [left] (1 to 0). */
class Spark(
    var x: Float,
    var y: Float,
    val speedX: Float,
    val speedY: Float,
    val hue: Float,
) {
    var left = 1f
}

// A band quieter than this (0 to 1) is the room, not the voice.
private const val ROOM = 0.002f

// The springs: how stiff, and how little they're held back (1: no bounce).
private const val STIFF = 1500f
private const val BOUNCE = 0.38f

// The longest step worked out in one go, in seconds: longer ones make a
// spring fly off.
private const val STEP = 1f / 120

private const val SPARK_LIFE = 0.55f
private const val MOST_SPARKS = 48

/** The bars, at rest. */
class VoiceBars(
    private val random: Random = Random.Default,
) {
    private val middle = BANDS - 1

    /** Each bar's height, 0 to 1 (a little over on a bounce). */
    val heights = FloatArray(BARS) { 0.1f }
    private val speeds = FloatArray(BARS)
    private val targets = FloatArray(BARS)
    private val levels = FloatArray(BANDS)

    // The loudest each band has been lately, which its bar is measured
    // against, so a quiet voice moves them as far as a loud one.
    private val loudest = FloatArray(BANDS) { ROOM }

    val sparks = mutableListOf<Spark>()

    /** How lively it is now, 0 to 1. */
    var energy = 0f
        private set

    /** How far the colours have turned, in radians. */
    var turn = 0f
        private set

    private var time = 0f
    private var sinceBurst = 1f

    /** Bar [n]'s colour: its hue, in degrees (cyan, violet, pink). */
    fun hue(n: Int) = 250 + 75 * sin(turn + n * 0.35f)

    /** A handful of sparks (the start of a dictation). */
    fun burst(count: Int = 14) {
        sinceBurst = 0f
        repeat(min(count, MOST_SPARKS - sparks.size)) {
            val n = random.nextInt(BARS)
            val up = if (random.nextBoolean()) 1f else -1f
            sparks +=
                Spark(
                    x = (n + 0.5f) / BARS,
                    y = up * min(1f, heights[n]),
                    speedX = (random.nextFloat() - 0.5f) * 0.5f,
                    speedY = up * (0.6f + random.nextFloat() * 1.6f),
                    hue = hue(n) + 30,
                )
        }
    }

    /** Moves on [dt] seconds, with the voice's [bands] (`bandsOf`) just now. */
    fun hear(
        bands: FloatArray,
        dt: Float,
    ) {
        var sum = 0f
        for (b in 0 until BANDS) {
            loudest[b] = max(max(bands[b], loudest[b] * exp(-dt * 0.35f)), ROOM)
            levels[b] = (bands[b] / loudest[b]).pow(0.7f)
            sum += levels[b]
        }
        val loud = sum / BANDS
        if (loud - energy > 0.22f && sinceBurst > 0.11f) burst(3 + (loud * 5).toInt())
        for (n in 0 until BARS) {
            val out = abs(n - middle)
            // Never quite still, even in silence.
            val idle = 0.11f + 0.06f * sin(time * 7 + n * 0.8f)
            val jitter = 0.82f + 0.18f * sin(time * 21 + n * 1.9f)
            // All of them dance to the whole voice, besides their own pitch.
            val dance = energy * 0.4f * (0.5f + 0.5f * sin(time * 18 + n * 2.4f))
            targets[n] = idle + dance + levels[out] * (1 - 0.35f * out / middle) * jitter
        }
        move(loud, dt)
    }

    /** Moves on [dt] seconds while the PC works it out: a pulse racing to and fro. */
    fun work(dt: Float) {
        val way = (time * 26) % (2 * (BARS - 1))
        val head = if (way < BARS) way else 2 * (BARS - 1) - way
        for (n in 0 until BARS) targets[n] = 0.12f + 0.85f * exp(-(n - head) * (n - head) / 3)
        move(0.45f, dt)
    }

    private fun move(
        loud: Float,
        dt: Float,
    ) {
        time += dt
        // Up fast, down slower.
        energy += (loud - energy) * min(1f, dt * (if (loud > energy) 25 else 6))
        turn += dt * (1.5f + 7 * energy)
        sinceBurst += dt
        var done = 0f
        while (done < dt) {
            spring(min(STEP, dt - done))
            done += STEP
        }
        for (spark in sparks) {
            spark.x += spark.speedX * dt
            spark.y += spark.speedY * dt
            spark.left -= dt / SPARK_LIFE
        }
        sparks.removeAll { it.left <= 0 }
    }

    // One short step, the bars pulled towards their targets.
    private fun spring(dt: Float) {
        val held = 2 * BOUNCE * sqrt(STIFF)
        for (n in 0 until BARS) {
            speeds[n] += (STIFF * (targets[n] - heights[n]) - held * speeds[n]) * dt
            heights[n] = max(0.05f, heights[n] + speeds[n] * dt)
        }
    }
}
