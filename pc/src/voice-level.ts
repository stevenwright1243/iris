// How high dictation's bars stand for a voice (pure logic): against how loud
// it has been lately, so a quiet voice, or a quiet mic, moves them as far as
// a loud one. The phone app's VoiceLevel.kt is the same in Kotlin: change
// both.

// Quieter than this (0 to 1) is the room, not the voice.
const ROOM = 0.02;

// How fast it forgets how loud the voice was: by about a third each second.
const FORGET = 0.35;

/** A voice's level, for one dictation. */
export const createVoiceLevel = () => {
  let loudest = ROOM;
  /** The level, 0 to 1, of a bit of speech `seconds` long and this `loud`. */
  return (loud: number, seconds: number) => {
    loudest = Math.max(loud, loudest * Math.exp(-seconds * FORGET), ROOM);
    // The power lifts the softer parts of speech.
    return (loud / loudest) ** 0.7;
  };
};
