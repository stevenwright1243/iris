package io.github.stevenwright1243.iris.dictation

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

// The room's own noise (loudness is 0 to 1): what's guessed at first, and the
// least and most it can be taken for.
private const val ROOM = 0.008f
private const val ROOM_LEAST = 0.0005f
private const val ROOM_MOST = 0.03f

// How many seconds of steady sound before the room counts as twice as noisy.
private const val ROOM_DOUBLES = 2f

// How loud the voice is: what's guessed at first, and the least it can be.
private const val VOICE = 0.1f
private const val VOICE_LEAST = 0.05f

// How fast it forgets a louder voice, while there's sound: by about a tenth
// each second.
private const val FORGET = 0.12f

// Speech is this many times louder than the room, and this share of how loud
// the voice gets, or more.
private const val OVER_ROOM = 3f
private const val OF_VOICE = 0.15f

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
 * How high dictation's bars stand for a voice (pure logic): flat while nobody
 * speaks, and, for speech, against how loud the voice usually is, so a quiet
 * one, or a quiet mic, moves them as far as a loud one. Kept from one
 * dictation to the next: it knows the room and the voice by then. The PC
 * app's voice-level.ts is the same in TypeScript: change both.
 */
class VoiceLevel {
    /** How noisy it takes the room to be. */
    var room = ROOM
        private set

    /** How loud it takes the voice to be. */
    var voice = VOICE
        private set

    /** The level, 0 to 1, of a bit of sound [seconds] long and this [loud]. */
    fun of(
        loud: Float,
        seconds: Float,
    ): Float {
        // The room is the quietest it's been lately: even speech has gaps.
        room = min(loud, room * 2f.pow(seconds / ROOM_DOUBLES)).coerceIn(ROOM_LEAST, ROOM_MOST)
        // Silence never makes it forget the voice, or the room would become it.
        if (loud > voice) {
            voice += (loud - voice) / 2
        } else if (loud > OVER_ROOM * room) {
            voice = max(VOICE_LEAST, voice * exp(-seconds * FORGET))
        }
        val quietest = max(OVER_ROOM * room, OF_VOICE * voice)
        val loudest = max(voice, 2 * quietest)
        // The power lifts the softer parts of speech.
        return ((loud - quietest) / (loudest - quietest)).coerceIn(0f, 1f).pow(0.6f)
    }
}
