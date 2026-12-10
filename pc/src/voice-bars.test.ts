// How dictation's bars move (voice-bars.ts): pure logic.
import { describe, expect, it } from 'vitest';
import { BANDS, BARS, createVoiceBars } from './voice-bars';

const MIDDLE = (BARS - 1) / 2;
const FRAME = 1 / 60;
const SILENCE = Array.from({ length: BANDS }, () => 0);
const voice = (loud: number) => SILENCE.map(() => loud);

// The tallest the middle bar gets over some frames.
const tallest = (
  bars: ReturnType<typeof createVoiceBars>,
  bands: number[],
  frames: number,
) => {
  let most = 0;
  for (let i = 0; i < frames; i++) {
    bars.hear(bands, FRAME);
    most = Math.max(most, bars.heights[MIDDLE]!);
  }
  return most;
};

describe("dictation's bars", () => {
  it('leap up at a voice, within a fifth of a second', () => {
    const bars = createVoiceBars();
    expect(tallest(bars, SILENCE, 60)).toBeLessThan(0.25);
    expect(tallest(bars, voice(0.1), 12)).toBeGreaterThan(0.9);
  });

  it('move as far for a quiet voice as for a loud one', () => {
    const quiet = tallest(createVoiceBars(), voice(0.005), 12);
    const loud = tallest(createVoiceBars(), voice(0.3), 12);
    expect(quiet).toBeCloseTo(loud, 5);
  });

  it('settle in silence, but never stop', () => {
    const bars = createVoiceBars();
    tallest(bars, voice(0.1), 30);
    tallest(bars, SILENCE, 120);
    expect(bars.energy()).toBeLessThan(0.05);
    const before = bars.heights[0]!;
    tallest(bars, SILENCE, 8);
    expect(bars.heights[0]).not.toBeCloseTo(before, 3);
    expect(bars.heights[0]).toBeLessThan(0.25);
  });

  it('throw sparks when the voice leaps, which die away', () => {
    const bars = createVoiceBars();
    tallest(bars, SILENCE, 30);
    expect(bars.sparks()).toHaveLength(0);
    bars.hear(voice(0.1), FRAME);
    expect(bars.sparks().length).toBeGreaterThan(2);
    tallest(bars, SILENCE, 60);
    expect(bars.sparks()).toHaveLength(0);
  });

  it('stay in bounds through a long pause between frames', () => {
    const bars = createVoiceBars();
    bars.hear(voice(0.1), 0.5);
    for (const height of bars.heights) {
      expect(height).toBeLessThan(2);
    }
  });

  it('race a pulse to and fro while the PC works', () => {
    const bars = createVoiceBars();
    const where = () => bars.heights.indexOf(Math.max(...bars.heights));
    const seen = new Set<number>();
    for (let i = 0; i < 120; i++) {
      bars.work(FRAME);
      seen.add(where());
    }
    expect(seen.size).toBeGreaterThan(10);
  });
});
