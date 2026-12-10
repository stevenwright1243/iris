package io.github.stevenwright1243.iris.dictation

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.pow

// Quieter than this (0 to 1) is the room, not the voice.
private const val ROOM = 0.02f

// How fast it forgets how loud the voice was: by about a third each second.
private const val FORGET = 0.35f

/**
 * How high dictation's bars stand for a voice (pure logic), in one
 * dictation: against how loud it has been lately, so a quiet voice, or a
 * quiet mic, moves them as far as a loud one. The PC app's voice-level.ts is
 * the same in TypeScript: change both.
 */
class VoiceLevel {
    private var loudest = ROOM

    /** The level, 0 to 1, of a bit of speech [seconds] long and this [loud]. */
    fun of(
        loud: Float,
        seconds: Float,
    ): Float {
        loudest = max(max(loud, loudest * exp(-seconds * FORGET)), ROOM)
        // The power lifts the softer parts of speech.
        return (loud / loudest).pow(0.7f)
    }
}
