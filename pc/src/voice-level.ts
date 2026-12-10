// How high dictation's bars stand (pure logic): down (with a small ripple,
// to show they're alive) unless the user is speaking, and then against how
// loud they usually are, so a quiet voice, or a quiet mic, moves them as far
// as a loud one. The phone app's VoiceLevel.kt is the same in Kotlin: change
// both. (Loudness is 0 to 1.)

// The user is speaking when the voice sense (voice-sense.ts) is this sure
// it's speech (over loud music, it's less sure of a voice, and still not
// this sure of the music), and it's at least this share of how loud they
// are. (A small one: the rooms they're in are loud, but seldom with anyone
// else's voice.)
const SURE = 0.3;
const OF_VOICE = 0.1;

// How loud the user is: what's guessed at first, and the least it can be.
const VOICE = 0.1;
const VOICE_LEAST = 0.04;

// How fast it learns they're louder (the share of the difference, each time
// it looks), and that they're quieter (each second).
const LEARN = 0.1;
const FORGET = 0.06;

// The bars stay up this long (in seconds) between words, and at least this
// high while the user speaks.
const BETWEEN_WORDS = 0.25;
const SPEAKING = 0.3;

// How long (in seconds) the bars take to rise and to fall, most of the way.
const RISE = 0.05;
const FALL = 0.12;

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
 * How far bar `n` is up in the slow, small ripple the bars make while nobody
 * speaks, at this time (in seconds): 0 to 1.
 */
export const rippleOf = (n: number, seconds: number) =>
  0.5 + 0.5 * Math.sin(seconds * 2.6 - n * 0.9);

/** The bars' height `seconds` later, on their way from `now` to `level`: they glide, rather than jump. */
export const glide = (now: number, level: number, seconds: number) =>
  now + (level - now) * (1 - Math.exp(-seconds / (level > now ? RISE : FALL)));

/**
 * The level, 0 to 1, of a bit of sound `seconds` long and this `loud`, which
 * the voice sense is this `sure` is speech.
 */
export type VoiceLevel = (
  sure: number,
  loud: number,
  seconds: number,
) => number;

/** Kept from one dictation to the next: it knows the user's voice by then. */
export const createVoiceLevel = (): VoiceLevel => {
  let voice = VOICE;
  let since = Infinity;
  return (sure, loud, seconds) => {
    if (sure >= SURE) {
      voice =
        loud > voice
          ? voice + (loud - voice) * LEARN
          : Math.max(VOICE_LEAST, voice * Math.exp(-seconds * FORGET));
    }
    since = sure >= SURE && loud >= OF_VOICE * voice ? 0 : since + seconds;
    if (since > BETWEEN_WORDS) {
      return 0;
    }
    // The power lifts the softer parts of speech.
    return Math.max(SPEAKING, Math.min(1, loud / voice) ** 0.6);
  };
};
