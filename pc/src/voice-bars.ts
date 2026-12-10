// How dictation's bars move (pure logic), lively by the user's ask
// (2026-12-10): each on a spring that overshoots, driven by one pitch band of
// the voice, with sparks flying off when the voice leaps. The phone app's
// VoiceBars.kt is the same thing in Kotlin: change both.

/** How many pitch bands of the voice there are, low to high. */
export const BANDS = 9;

/** How many bars: the lowest band's in the middle, the rest in pairs outwards. */
export const BARS = BANDS * 2 - 1;

const MIDDLE = BANDS - 1;

/** A spark: where it is (`x` 0 to 1 across, `y` from the middle up, 1 the top) and how much of its life is left (1 to 0). */
export interface Spark {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  left: number;
  hue: number;
}

// A band quieter than this (0 to 1) is the room, not the voice.
const ROOM = 0.002;

// The springs: how stiff, and how little they're held back (1: no bounce).
const STIFF = 1500;
const BOUNCE = 0.38;

// The longest step worked out in one go, in seconds: longer ones make a
// spring fly off.
const STEP = 1 / 120;

const SPARK_LIFE = 0.55;
const MOST_SPARKS = 48;

/** The bars, at rest. `random` is tests' to fix. */
export const createVoiceBars = (random: () => number = Math.random) => {
  const heights: number[] = Array.from({ length: BARS }, () => 0.1);
  const speeds: number[] = Array.from({ length: BARS }, () => 0);
  // The loudest each band has been lately, which its bar is measured
  // against, so a quiet voice moves them as far as a loud one.
  const loudest: number[] = Array.from({ length: BANDS }, () => ROOM);
  let sparks: Spark[] = [];
  let time = 0;
  let energy = 0;
  let turn = 0;
  let sinceBurst = 1;

  const hue = (n: number) => 250 + 75 * Math.sin(turn + n * 0.35);

  const burst = (count: number) => {
    sinceBurst = 0;
    for (let i = 0; i < count && sparks.length < MOST_SPARKS; i++) {
      const n = Math.floor(random() * BARS);
      const up = random() < 0.5 ? 1 : -1;
      sparks.push({
        x: (n + 0.5) / BARS,
        y: up * Math.min(1, heights[n]!),
        speedX: (random() - 0.5) * 0.5,
        speedY: up * (0.6 + random() * 1.6),
        left: 1,
        hue: hue(n) + 30,
      });
    }
  };

  // One short step, the bars pulled towards `targets`.
  const spring = (targets: number[], dt: number) => {
    const held = 2 * BOUNCE * Math.sqrt(STIFF);
    for (let n = 0; n < BARS; n++) {
      const pull = STIFF * (targets[n]! - heights[n]!) - held * speeds[n]!;
      speeds[n]! += pull * dt;
      heights[n] = Math.max(0.05, heights[n]! + speeds[n]! * dt);
    }
  };

  const move = (targets: number[], loud: number, dt: number) => {
    time += dt;
    // Up fast, down slower.
    energy += (loud - energy) * Math.min(1, dt * (loud > energy ? 25 : 6));
    turn += dt * (1.5 + 7 * energy);
    sinceBurst += dt;
    for (let done = 0; done < dt; done += STEP) {
      spring(targets, Math.min(STEP, dt - done));
    }
    for (const each of sparks) {
      each.x += each.speedX * dt;
      each.y += each.speedY * dt;
      each.left -= dt / SPARK_LIFE;
    }
    sparks = sparks.filter((each) => each.left > 0);
  };

  return {
    /** Each bar's height, 0 to 1 (a little over on a bounce). */
    heights: heights as readonly number[],
    sparks: () => sparks as readonly Spark[],
    /** How lively it is now, 0 to 1. */
    energy: () => energy,
    /** How far the colours have turned, in radians. */
    turn: () => turn,
    /** Bar `n`'s colour: its hue, in degrees (cyan, violet, pink). */
    hue,
    /** A handful of sparks (the start of a dictation). */
    burst: () => burst(14),

    /** Moves on `dt` seconds, with the voice's `bands` (each 0 to 1) just now. */
    hear: (bands: readonly number[], dt: number) => {
      let sum = 0;
      const levels = loudest.map((before, b) => {
        const now = bands[b] ?? 0;
        loudest[b] = Math.max(now, before * Math.exp(-dt * 0.35), ROOM);
        const level = (now / loudest[b]!) ** 0.7;
        sum += level;
        return level;
      });
      const loud = sum / BANDS;
      if (loud - energy > 0.22 && sinceBurst > 0.11) {
        burst(3 + Math.round(loud * 5));
      }
      const targets = heights.map((_, n) => {
        const out = Math.abs(n - MIDDLE);
        // Never quite still, even in silence.
        const idle = 0.11 + 0.06 * Math.sin(time * 7 + n * 0.8);
        const jitter = 0.82 + 0.18 * Math.sin(time * 21 + n * 1.9);
        // All of them dance to the whole voice, besides their own pitch.
        const dance =
          energy * 0.4 * (0.5 + 0.5 * Math.sin(time * 18 + n * 2.4));
        return (
          idle + dance + levels[out]! * (1 - (0.35 * out) / MIDDLE) * jitter
        );
      });
      move(targets, loud, dt);
    },

    /** Moves on `dt` seconds while the PC works it out: a pulse racing to and fro. */
    work: (dt: number) => {
      const way = (time * 26) % (2 * (BARS - 1));
      const head = way < BARS ? way : 2 * (BARS - 1) - way;
      move(
        heights.map((_, n) => 0.12 + 0.85 * Math.exp(-((n - head) ** 2) / 3)),
        0.45,
        dt,
      );
    },
  };
};

/** The bars, as `createVoiceBars` makes them. */
export type VoiceBars = ReturnType<typeof createVoiceBars>;
