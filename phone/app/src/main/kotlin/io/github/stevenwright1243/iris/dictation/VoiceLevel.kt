package io.github.stevenwright1243.iris.dictation

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin

// The user is speaking when the voice sense (VoiceSense.kt) is this sure
// it's speech (over loud music, it's less sure of a voice, and still not
// this sure of the music), and it's at least this share of how loud they
// are. (A small one: the rooms they're in are loud, but seldom with anyone
// else's voice.)
private const val SURE = 0.3f
private const val OF_VOICE = 0.1f

// How loud the user is (0 to 1): what's guessed at first, and the least it
// can be.
private const val VOICE = 0.1f
private const val VOICE_LEAST = 0.04f

// How fast it learns they're louder (the share of the difference, each time
// it looks), and that they're quieter (each second).
private const val LEARN = 0.1f
private const val FORGET = 0.06f

// The bars stay up this long (in seconds) between words, and at least this
// high while the user speaks.
private const val BETWEEN_WORDS = 0.25f
private const val SPEAKING = 0.3f

// How long (in seconds) the bars take to rise and to fall, most of the way.
private const val RISE = 0.05f
private const val FALL = 0.12f

/**
 * How far bar [n] has danced at this time ([seconds]), as a share of the
 * height the voice gives it: 0.25 to 1.45. Each bar goes at two speeds and
 * from a start of its own, so they never move as one.
 */
fun danceOf(
    n: Int,
    seconds: Float,
): Float =
    0.85f +
        0.38f * sin(seconds * (11 + (n * 2.3f) % 5) + n * 1.9f) +
        0.22f * sin(seconds * (19 + (n * 3.1f) % 6) + n * 4.2f)

/**
 * How far bar [n] is up in the slow, small ripple the bars make while nobody
 * speaks, at this time ([seconds]): 0 to 1.
 */
fun rippleOf(
    n: Int,
    seconds: Float,
): Float = 0.5f + 0.5f * sin(seconds * 2.6f - n * 0.9f)

/** The bars' height [seconds] later, on their way from [now] to [level]: they glide, rather than jump. */
fun glide(
    now: Float,
    level: Float,
    seconds: Float,
): Float = now + (level - now) * (1 - exp(-seconds / (if (level > now) RISE else FALL)))

/**
 * How high dictation's bars stand (pure logic): down (with a small ripple,
 * to show they're alive) unless the user is speaking, and then against how loud they usually are, so a quiet voice, or
 * a quiet mic, moves them as far as a loud one. Kept from one dictation to
 * the next: it knows the user's voice by then. The PC app's voice-level.ts is
 * the same in TypeScript: change both.
 */
class VoiceLevel {
    private var voice = VOICE
    private var since = Float.POSITIVE_INFINITY

    /**
     * The level, 0 to 1, of a bit of sound [seconds] long and this [loud],
     * which the voice sense is this [sure] is speech.
     */
    fun of(
        sure: Float,
        loud: Float,
        seconds: Float,
    ): Float {
        if (sure >= SURE) {
            voice =
                if (loud > voice) {
                    voice + (loud - voice) * LEARN
                } else {
                    max(VOICE_LEAST, voice * exp(-seconds * FORGET))
                }
        }
        since = if (sure >= SURE && loud >= OF_VOICE * voice) 0f else since + seconds
        if (since > BETWEEN_WORDS) return 0f
        // The power lifts the softer parts of speech.
        return (loud / voice).pow(0.6f).coerceIn(SPEAKING, 1f)
    }
}
