// How high dictation's bars stand for a voice (voice-level.ts): pure logic.
import { expect, it } from 'vitest';
import { createVoiceLevel, danceOf } from './voice-level';

const PIECE = 0.04;

it('is as high for a quiet voice as for a loud one', () => {
  const quiet = createVoiceLevel();
  const loud = createVoiceLevel();
  expect(quiet(0.05, PIECE)).toBe(1);
  expect(loud(0.5, PIECE)).toBe(1);
  expect(quiet(0.02, PIECE)).toBeCloseTo(loud(0.2, PIECE), 2);
});

it('is low for the room, with nobody speaking', () => {
  const level = createVoiceLevel();
  expect(level(0.002, PIECE)).toBeLessThan(0.25);
  expect(level(0, PIECE)).toBe(0);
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

it('forgets a shout within a few seconds', () => {
  const level = createVoiceLevel();
  level(0.5, PIECE);
  expect(level(0.05, PIECE)).toBeLessThan(0.25);
  for (let waited = 0; waited < 8; waited += PIECE) {
    level(0.05, PIECE);
  }
  expect(level(0.05, PIECE)).toBeGreaterThan(0.9);
});
