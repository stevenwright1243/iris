// The voice sense (voice-sense.ts), against the official Silero VAD's own
// answers for some speech (voice-sense/example.*).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createVoiceLevel } from './voice-level';
import { CHUNK, createVoiceEar, createVoiceSense } from './voice-sense';

const folder = path.join(import.meta.dirname, '../../voice-sense');
const bytes = (name: string) =>
  new Uint8Array(readFileSync(path.join(folder, name))).buffer;

const numbers = new Float32Array(bytes('assets/silero-vad.bin'));
const speech = Float32Array.from(
  new Int16Array(bytes('example.pcm')),
  (x) => x / 32_768,
);
const { speaking } = JSON.parse(
  readFileSync(path.join(folder, 'example.json'), 'utf8'),
) as { speaking: number[] };

it('answers as the official model does', () => {
  const sense = createVoiceSense(numbers);
  expect(speaking.length).toBe(120);
  speaking.forEach((sure, n) => {
    const chunk = speech.slice(n * CHUNK, (n + 1) * CHUNK);
    expect(sense(chunk)).toBeCloseTo(sure, 2);
  });
});

it('moves the bars for speech and leaves them flat for loud noise', () => {
  const ear = createVoiceEar(createVoiceSense(numbers), createVoiceLevel());
  // Pieces of a 25th of a second, as the mic gives them.
  const heights = (sound: Float32Array) =>
    Array.from({ length: Math.floor(sound.length / 640) }, (_, n) =>
      ear(sound.subarray(n * 640, (n + 1) * 640)),
    );
  expect(Math.max(...heights(speech))).toBeGreaterThan(0.8);
  // A random number generator of its own, so every run hears the same.
  let seed = 1;
  const noise = Float32Array.from({ length: 48_000 }, () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return (seed / 2_147_483_647 - 0.5) * 0.3;
  });
  expect(Math.max(...heights(noise).slice(25))).toBe(0);
});
