// Tells speech from noise: Silero VAD, a small neural network, worked out
// here in plain arithmetic (what it is, and the order its numbers come in:
// voice-sense/README.md). The phone app's VoiceSense.kt is the same in
// Kotlin: change both.
import type { VoiceLevel } from './voice-level';

/** It listens to this many samples at a time (16,000 a second). */
export const CHUNK = 512;
const CHUNK_SECONDS = CHUNK / 16_000;

// The end of the chunk before, which it hears again, and how far the sound
// is mirrored at its end.
const BEFORE = 64;
const MIRRORED = 128;

// Its first step: how much of each of 129 pitches there is, four times over.
const WINDOW = 256;
const HOP = 128;
const PITCHES = 129;
const TIMES = 4;

// Then four layers, each looking at three moments at a time.
const LAYERS = [
  { from: PITCHES, to: 128, step: 1 },
  { from: 128, to: 64, step: 2 },
  { from: 64, to: 64, step: 2 },
  { from: 64, to: 128, step: 1 },
];

// Then its memory, of this many numbers.
const MEMORY = 128;

const squash = (x: number) => 1 / (1 + Math.exp(-x));

/** How many numbers the model has. */
export const VOICE_NUMBERS = 309_121;

/** How sure it is, 0 to 1, that the next chunk of sound (-1 to 1) is speech. */
export type VoiceSense = (chunk: Float32Array) => number;

/** Starts listening afresh. `numbers`: the model's (silero-vad.bin). */
export const createVoiceSense = (numbers: Float32Array): VoiceSense => {
  let taken = 0;
  const take = (count: number) => {
    taken += count;
    return numbers.subarray(taken - count, taken);
  };
  const waves = take(2 * PITCHES * WINDOW);
  const layers = LAYERS.map((layer) => ({
    ...layer,
    weights: take(layer.to * layer.from * 3),
    bias: take(layer.to),
  }));
  const newWeights = take(4 * MEMORY * MEMORY);
  const oldWeights = take(4 * MEMORY * MEMORY);
  const memoryBias = take(4 * MEMORY);
  const lastWeights = take(MEMORY);
  const lastBias = take(1)[0]!;

  const sound = new Float32Array(BEFORE + CHUNK + MIRRORED);
  const short = new Float32Array(MEMORY);
  const long = new Float32Array(MEMORY);
  const gates = new Float32Array(4 * MEMORY);

  return (chunk) => {
    sound.copyWithin(0, CHUNK, CHUNK + BEFORE);
    sound.set(chunk, BEFORE);
    const end = BEFORE + CHUNK;
    for (let i = 0; i < MIRRORED; i++) {
      sound[end + i] = sound[end - 2 - i]!;
    }

    let at = new Float32Array(PITCHES * TIMES);
    for (let pitch = 0; pitch < PITCHES; pitch++) {
      for (let time = 0; time < TIMES; time++) {
        let a = 0;
        let b = 0;
        for (let k = 0; k < WINDOW; k++) {
          const heard = sound[time * HOP + k]!;
          a += waves[pitch * WINDOW + k]! * heard;
          b += waves[(PITCHES + pitch) * WINDOW + k]! * heard;
        }
        at[pitch * TIMES + time] = Math.sqrt(a * a + b * b);
      }
    }

    let times = TIMES;
    for (const { from, to, step, weights, bias } of layers) {
      const after = Math.ceil(times / step);
      const next = new Float32Array(to * after);
      for (let o = 0; o < to; o++) {
        for (let time = 0; time < after; time++) {
          let sum = bias[o]!;
          for (let k = 0; k < 3; k++) {
            const when = time * step + k - 1;
            if (when >= 0 && when < times) {
              for (let i = 0; i < from; i++) {
                sum += weights[(o * from + i) * 3 + k]! * at[i * times + when]!;
              }
            }
          }
          next[o * after + time] = Math.max(0, sum);
        }
      }
      at = next;
      times = after;
    }

    // The memory's four gates: what to take in, give out, keep, and add.
    for (let g = 0; g < 4 * MEMORY; g++) {
      let sum = memoryBias[g]!;
      for (let j = 0; j < MEMORY; j++) {
        sum +=
          newWeights[g * MEMORY + j]! * at[j]! +
          oldWeights[g * MEMORY + j]! * short[j]!;
      }
      gates[g] = sum;
    }
    let sure = lastBias;
    for (let j = 0; j < MEMORY; j++) {
      const takeIn = squash(gates[j]!);
      const giveOut = squash(gates[MEMORY + j]!);
      const keep = squash(gates[2 * MEMORY + j]!);
      const add = Math.tanh(gates[3 * MEMORY + j]!);
      const kept = keep * long[j]! + takeIn * add;
      long[j] = kept;
      short[j] = giveOut * Math.tanh(kept);
      sure += lastWeights[j]! * Math.max(0, short[j]!);
    }
    return squash(sure);
  };
};

/**
 * How high the bars should stand as sound comes in, in pieces of any size
 * (samples from -1 to 1).
 */
export const createVoiceEar = (sense: VoiceSense, level: VoiceLevel) => {
  const chunk = new Float32Array(CHUNK);
  let filled = 0;
  let height = 0;
  return (samples: Float32Array) => {
    for (const sample of samples) {
      chunk[filled++] = sample;
      if (filled === CHUNK) {
        filled = 0;
        const loud = Math.sqrt(
          chunk.reduce((sum, x) => sum + x * x, 0) / CHUNK,
        );
        height = level(sense(chunk), loud, CHUNK_SECONDS);
      }
    }
    return height;
  };
};
