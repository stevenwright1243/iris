// How high dictation's bars stand for a voice (voice-level.ts): pure logic.
import { expect, it } from 'vitest';
import { createVoiceLevel } from './voice-level';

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

it('forgets a shout within a few seconds', () => {
  const level = createVoiceLevel();
  level(0.5, PIECE);
  expect(level(0.05, PIECE)).toBeLessThan(0.25);
  for (let waited = 0; waited < 8; waited += PIECE) {
    level(0.05, PIECE);
  }
  expect(level(0.05, PIECE)).toBeGreaterThan(0.9);
});
