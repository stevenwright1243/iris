package io.github.stevenwright1243.pie.dictation

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.sqrt
import kotlin.math.tanh

/** The voice sense listens to this many samples at a time ([SAMPLE_RATE] a second). */
const val CHUNK = 512

// The end of the chunk before, which it hears again, and how far the sound
// is mirrored at its end.
private const val BEFORE = 64
private const val MIRRORED = 128

// Its first step: how much of each of 129 pitches there is, four times over.
private const val WINDOW = 256
private const val HOP = 128
private const val PITCHES = 129
private const val TIMES = 4

// Then its memory, of this many numbers.
private const val MEMORY = 128

private fun squash(x: Float) = 1 / (1 + exp(-x))

/**
 * Tells speech from noise: Silero VAD, a small neural network, worked out
 * here in plain arithmetic (what it is, and the order its [numbers] come in:
 * voice-sense/README.md). One for each dictation. Copied from Iris's phone
 * app, whose PC app has it in TypeScript too (voice-sense.ts).
 */
class VoiceSense(
    private val numbers: FloatArray,
) {
    // One of its four layers, each looking at three moments at a time; its
    // numbers start at [weights] and [bias].
    private class Layer(
        val from: Int,
        val to: Int,
        val step: Int,
        val weights: Int,
        val bias: Int,
    )

    private var taken = 0

    // Where the next [count] numbers start.
    private fun take(count: Int): Int {
        taken += count
        return taken - count
    }

    private fun layer(
        from: Int,
        to: Int,
        step: Int,
    ) = Layer(from, to, step, take(to * from * 3), take(to))

    private val waves = take(2 * PITCHES * WINDOW)
    private val layers = listOf(layer(PITCHES, 128, 1), layer(128, 64, 2), layer(64, 64, 2), layer(64, 128, 1))
    private val newWeights = take(4 * MEMORY * MEMORY)
    private val oldWeights = take(4 * MEMORY * MEMORY)
    private val memoryBias = take(4 * MEMORY)
    private val lastWeights = take(MEMORY)
    private val lastBias = take(1)

    private val sound = FloatArray(BEFORE + CHUNK + MIRRORED)
    private val short = FloatArray(MEMORY)
    private val long = FloatArray(MEMORY)
    private val gates = FloatArray(4 * MEMORY)

    /** How sure it is, 0 to 1, that the next [chunk] of sound (-1 to 1) is speech. */
    fun hear(chunk: FloatArray): Float {
        sound.copyInto(sound, 0, CHUNK, CHUNK + BEFORE)
        chunk.copyInto(sound, BEFORE)
        val end = BEFORE + CHUNK
        for (i in 0 until MIRRORED) sound[end + i] = sound[end - 2 - i]
        var at = pitches()
        var times = TIMES
        for (layer in layers) {
            at = through(layer, at, times)
            times = at.size / layer.to
        }
        return remember(at)
    }

    private fun pitches(): FloatArray {
        val found = FloatArray(PITCHES * TIMES)
        for (pitch in 0 until PITCHES) {
            val one = waves + pitch * WINDOW
            val two = waves + (PITCHES + pitch) * WINDOW
            for (time in 0 until TIMES) {
                var a = 0f
                var b = 0f
                for (k in 0 until WINDOW) {
                    val heard = sound[time * HOP + k]
                    a += numbers[one + k] * heard
                    b += numbers[two + k] * heard
                }
                found[pitch * TIMES + time] = sqrt(a * a + b * b)
            }
        }
        return found
    }

    private fun through(
        layer: Layer,
        at: FloatArray,
        times: Int,
    ): FloatArray {
        val from = layer.from
        val after = (times + layer.step - 1) / layer.step
        val next = FloatArray(layer.to * after)
        for (o in 0 until layer.to) {
            for (time in 0 until after) {
                var sum = numbers[layer.bias + o]
                for (k in 0 until 3) {
                    val moment = time * layer.step + k - 1
                    if (moment !in 0 until times) continue
                    val weights = layer.weights + o * from * 3 + k
                    for (i in 0 until from) sum += numbers[weights + i * 3] * at[i * times + moment]
                }
                next[o * after + time] = max(0f, sum)
            }
        }
        return next
    }

    // The memory's four gates: what to take in, give out, keep, and add.
    private fun remember(at: FloatArray): Float {
        for (g in gates.indices) {
            var sum = numbers[memoryBias + g]
            for (j in 0 until MEMORY) {
                sum += numbers[newWeights + g * MEMORY + j] * at[j] + numbers[oldWeights + g * MEMORY + j] * short[j]
            }
            gates[g] = sum
        }
        var sure = numbers[lastBias]
        for (j in 0 until MEMORY) {
            val takeIn = squash(gates[j])
            val giveOut = squash(gates[MEMORY + j])
            val keep = squash(gates[2 * MEMORY + j])
            val add = tanh(gates[3 * MEMORY + j])
            long[j] = keep * long[j] + takeIn * add
            short[j] = giveOut * tanh(long[j])
            sure += numbers[lastWeights + j] * max(0f, short[j])
        }
        return squash(sure)
    }

    companion object {
        /** The model's numbers, from silero-vad.bin's bytes. */
        fun numbersOf(bytes: ByteArray): FloatArray {
            val floats = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
            return FloatArray(floats.remaining()).also { floats.get(it) }
        }
    }
}

/** The bars' [level], 0 to 1, and how [sure] the voice sense is that it heard speech. */
class Heard(
    val level: Float,
    val sure: Float,
)

/** How high the bars should stand as sound comes in, for one dictation. */
fun interface VoiceEar {
    /** Where they should be after the next [piece] (16-bit numbers, of any size). */
    fun hear(piece: ByteArray): Heard
}

/** The real ear. */
fun voiceEar(
    sense: VoiceSense,
    level: VoiceLevel,
): VoiceEar {
    val chunk = FloatArray(CHUNK)
    var filled = 0
    var sure = 0f
    var height = 0f
    return VoiceEar { piece ->
        for (i in 0 until piece.size / 2) {
            // Two bytes to a number: the low one first, the high one's sign kept.
            val sample = (piece[2 * i].toInt() and 0xff) or (piece[2 * i + 1].toInt() shl 8)
            chunk[filled++] = sample / 32768f
            if (filled == CHUNK) {
                filled = 0
                var sum = 0f
                for (each in chunk) sum += each * each
                sure = sense.hear(chunk)
                height = level.of(sure, sqrt(sum / CHUNK), CHUNK.toFloat() / SAMPLE_RATE)
            }
        }
        Heard(height, sure)
    }
}
