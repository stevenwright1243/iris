// How high dictation's bars stand for a voice (voice-level.ts): pure logic.
import { expect, it } from 'vitest';
import { createVoiceLevel, danceOf } from './voice-level';

const PIECE = 0.04;

type Level = ReturnType<typeof createVoiceLevel>;

// The levels over some seconds of a room this noisy, its noise going up and
// down by a third.
const ofRoom = (level: Level, noise: number, seconds: number) =>
  Array.from({ length: seconds / PIECE }, (_, n) =>
    level(noise * (1 + 0.33 * Math.sin(n * 2.4)), PIECE),
  );

// The levels over some seconds of speech this loud in that room: syllables
// of 0.2 s with gaps as long.
const ofSpeech = (level: Level, loud: number, noise: number, seconds: number) =>
  Array.from({ length: seconds / PIECE }, (_, n) =>
    level(n % 10 < 5 ? loud * (0.7 + 0.1 * (n % 4)) : noise, PIECE),
  );

it('lies flat for the room, with nobody speaking', () => {
  for (const noise of [0, 0.002, 0.006, 0.015]) {
    expect(Math.max(...ofRoom(createVoiceLevel(), noise, 20))).toBe(0);
  }
});

it('soon lies flat in a noisy room', () => {
  const level = createVoiceLevel();
  ofRoom(level, 0.03, 4);
  expect(Math.max(...ofRoom(level, 0.03, 20))).toBe(0);
});

it('is as high for a quiet voice as for a loud one', () => {
  for (const loud of [0.06, 0.2, 0.5]) {
    const level = createVoiceLevel();
    ofSpeech(level, loud, 0.003, 4);
    expect(Math.max(...ofSpeech(level, loud, 0.003, 2))).toBeGreaterThan(0.8);
  }
});

it('lies flat again after speech, and jumps at the next word', () => {
  const level = createVoiceLevel();
  ofSpeech(level, 0.2, 0.004, 5);
  expect(Math.max(...ofRoom(level, 0.004, 30))).toBe(0);
  expect(level(0.12, PIECE)).toBeGreaterThan(0.5);
});

it('forgets a shout after some speech', () => {
  const level = createVoiceLevel();
  ofSpeech(level, 0.6, 0.003, 1);
  expect(Math.max(...ofSpeech(level, 0.06, 0.003, 1))).toBeLessThan(0.3);
  ofSpeech(level, 0.06, 0.003, 40);
  expect(Math.max(...ofSpeech(level, 0.06, 0.003, 1))).toBeGreaterThan(0.6);
});

it('has each bar dance by itself, within bounds', () => {
  const over = (n: number) =>
    Array.from({ length: 300 }, (_, frame) => danceOf(n, frame / 60));
  for (let n = 0; n < 9; n++) {
    expect(Math.min(...over(n))).toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...over(n))).toBeLessThanOrEqual(1.45);
    // It goes well up and well down.
    expect(Math.max(...over(n)) - Math.min(...over(n))).toBeGreaterThan(0.6);
    // Its neighbour is often somewhere else.
    const next = over(n + 1);
    const apart = over(n).filter((at, i) => Math.abs(at - next[i]!) > 0.2);
    expect(apart.length).toBeGreaterThan(100);
  }
});
