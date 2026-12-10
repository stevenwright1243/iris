// How high dictation's bars stand (voice-level.ts): pure logic.
import { expect, it } from 'vitest';
import {
  createVoiceLevel,
  danceOf,
  glide,
  rippleOf,
  type VoiceLevel,
} from './voice-level';

const PIECE = 0.032;

// The levels over some seconds of sound this loud, all speech or all not.
const over = (level: VoiceLevel, sure: number, loud: number, seconds: number) =>
  Array.from({ length: seconds / PIECE }, () => level(sure, loud, PIECE));

it('lies flat for noise, however loud', () => {
  for (const noise of [0, 0.01, 0.1, 0.5]) {
    expect(Math.max(...over(createVoiceLevel(), 0.1, noise, 20))).toBe(0);
  }
});

it('is as high for a quiet voice as for a loud one', () => {
  for (const loud of [0.05, 0.2, 0.5]) {
    const level = createVoiceLevel();
    over(level, 0.9, loud, 20);
    expect(level(0.9, loud, PIECE)).toBeGreaterThan(0.95);
  }
});

it('stays up between words, and lies flat soon after the last', () => {
  const level = createVoiceLevel();
  over(level, 0.9, 0.2, 3);
  expect(Math.min(...over(level, 0.1, 0.01, 0.2))).toBeGreaterThan(0);
  over(level, 0.1, 0.01, 0.1);
  expect(Math.max(...over(level, 0.1, 0.01, 10))).toBe(0);
  expect(level(0.9, 0.2, PIECE)).toBeGreaterThan(0.8);
});

it('lies flat for a voice far away', () => {
  const level = createVoiceLevel();
  over(level, 0.9, 0.2, 5);
  over(level, 0.1, 0.01, 1);
  expect(Math.max(...over(level, 0.9, 0.01, 5))).toBe(0);
});

it('glides up fast and down more gently', () => {
  expect(glide(0, 1, 0.05)).toBeGreaterThan(0.6);
  expect(glide(1, 0, 0.05)).toBeGreaterThan(0.6);
  expect(glide(1, 0, 0.5)).toBeLessThan(0.02);
  expect(glide(0.5, 0.5, 1)).toBe(0.5);
});

it('has a slow ripple along the bars, within bounds', () => {
  for (let n = 0; n < 9; n++) {
    const heights = Array.from({ length: 300 }, (_, frame) =>
      rippleOf(n, frame / 60),
    );
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...heights)).toBeLessThanOrEqual(1);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.9);
    // Never more than a little from one frame to the next.
    const steps = heights.slice(1).map((at, i) => Math.abs(at - heights[i]!));
    expect(Math.max(...steps)).toBeLessThan(0.03);
  }
});

it('has each bar dance by itself, within bounds', () => {
  const danced = (n: number) =>
    Array.from({ length: 300 }, (_, frame) => danceOf(n, frame / 60));
  for (let n = 0; n < 9; n++) {
    expect(Math.min(...danced(n))).toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...danced(n))).toBeLessThanOrEqual(1.45);
    // It goes well up and well down.
    expect(Math.max(...danced(n)) - Math.min(...danced(n))).toBeGreaterThan(
      0.6,
    );
    // Its neighbour is often somewhere else.
    const next = danced(n + 1);
    const apart = danced(n).filter((at, i) => Math.abs(at - next[i]!) > 0.2);
    expect(apart.length).toBeGreaterThan(100);
  }
});
