// Turning the HP to landscape as it becomes the active monitor
// (active-monitor.ts' `landscapeOf`): a
// pure reckoning, tested on its own since the real turn can only be tried
// on the real HP.
import { describe, expect, it } from 'vitest';
import { landscapeOf } from './active-monitor';

describe("the HP's landscape mode", () => {
  it('swaps a portrait HP, keeping its right edge and its middle', () => {
    // The user's HP as Windows had it (2026-12-15): portrait, left of the
    // LG, whose left edge is at 0.
    expect(
      landscapeOf({
        width: 1440,
        height: 2560,
        refreshRate: 60,
        x: -1440,
        y: -108,
        orientation: 1,
      }),
    ).toEqual({
      width: 2560,
      height: 1440,
      refreshRate: 60,
      x: -2560,
      y: 452,
      orientation: 0,
    });
  });

  it('turns a portrait HP flipped the other way too', () => {
    expect(
      landscapeOf({
        width: 1080,
        height: 1920,
        refreshRate: 75,
        x: 0,
        y: 0,
        orientation: 3,
      }),
    ).toEqual({
      width: 1920,
      height: 1080,
      refreshRate: 75,
      x: -840,
      y: 420,
      orientation: 0,
    });
  });

  it('leaves a landscape HP as it is', () => {
    expect(
      landscapeOf({
        width: 2560,
        height: 1440,
        refreshRate: 60,
        x: -2560,
        y: 0,
        orientation: 0,
      }),
    ).toBeUndefined();
  });
});
