// How high dictation's bars stand for a voice (pure logic): against how loud
// it has been lately, so a quiet voice, or a quiet mic, moves them as far as
// a loud one. The phone app's VoiceLevel.kt is the same in Kotlin: change
// both.

// Quieter than this (0 to 1) is the room, not the voice.
const ROOM = 0.02;

// How fast it forgets how loud the voice was: by about a third each second.
const FORGET = 0.35;

/**
 * How far bar `n` has danced at this time (in seconds), as a share of the
 * height the voice gives it: 0.25 to 1.45. Each bar goes at two speeds and
 * from a start of its own, so they never move as one.
 */
export const danceOf = (n: number, seconds: number) =>
  0.85 +
  0.38 * Math.sin(seconds * (11 + ((n * 2.3) % 5)) + n * 1.9) +
  0.22 * Math.sin(seconds * (19 + ((n * 3.1) % 6)) + n * 4.2);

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
