// How high dictation's bars stand for a voice (pure logic): flat while nobody
// speaks, and, for speech, against how loud the voice usually is, so a quiet
// one, or a quiet mic, moves them as far as a loud one. The phone app's
// VoiceLevel.kt is the same in Kotlin: change both. (Loudness is 0 to 1.)

// The room's own noise: what's guessed at first, and the least and most it
// can be taken for.
const ROOM = 0.008;
const ROOM_LEAST = 0.0005;
const ROOM_MOST = 0.03;

// How many seconds of steady sound before the room counts as twice as noisy.
const ROOM_DOUBLES = 2;

// How loud the voice is: what's guessed at first, and the least it can be.
const VOICE = 0.1;
const VOICE_LEAST = 0.05;

// How fast it forgets a louder voice, while there's sound: by about a tenth
// each second.
const FORGET = 0.12;

// Speech is this many times louder than the room, and this share of how loud
// the voice gets, or more.
const OVER_ROOM = 3;
const OF_VOICE = 0.15;

/**
 * How far bar `n` has danced at this time (in seconds), as a share of the
 * height the voice gives it: 0.25 to 1.45. Each bar goes at two speeds and
 * from a start of its own, so they never move as one.
 */
export const danceOf = (n: number, seconds: number) =>
  0.85 +
  0.38 * Math.sin(seconds * (11 + ((n * 2.3) % 5)) + n * 1.9) +
  0.22 * Math.sin(seconds * (19 + ((n * 3.1) % 6)) + n * 4.2);

/**
 * A voice's level. Kept from one dictation to the next: it knows the room
 * and the voice by then.
 */
export const createVoiceLevel = () => {
  let room = ROOM;
  let voice = VOICE;
  /** The level, 0 to 1, of a bit of sound `seconds` long and this `loud`. */
  return (loud: number, seconds: number) => {
    // The room is the quietest it's been lately: even speech has gaps.
    room = Math.min(loud, room * 2 ** (seconds / ROOM_DOUBLES));
    room = Math.max(ROOM_LEAST, Math.min(ROOM_MOST, room));
    // Silence never makes it forget the voice, or the room would become it.
    if (loud > voice) {
      voice += (loud - voice) / 2;
    } else if (loud > OVER_ROOM * room) {
      voice = Math.max(VOICE_LEAST, voice * Math.exp(-seconds * FORGET));
    }
    const quietest = Math.max(OVER_ROOM * room, OF_VOICE * voice);
    const loudest = Math.max(voice, 2 * quietest);
    const share = (loud - quietest) / (loudest - quietest);
    // The power lifts the softer parts of speech.
    return Math.max(0, Math.min(1, share)) ** 0.6;
  };
};
