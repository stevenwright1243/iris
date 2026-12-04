import { describe, expect, it } from 'vitest';
import {
  isFullScreen,
  middleOfMonitor,
  outerRectFor,
  quadrantArea,
  whollyIn,
} from './placement';

// The LG's work area on the user's PC: 5120 x 2160 less a 48-pixel taskbar
// along the bottom.
const WORK_AREA = { x: 0, y: 0, width: 5120, height: 2112 };

describe('quadrantArea', () => {
  it.each([
    ['topLeft', { x: 0, y: 0, width: 2560, height: 1056 }],
    ['topRight', { x: 2560, y: 0, width: 2560, height: 1056 }],
    ['bottomLeft', { x: 0, y: 1056, width: 2560, height: 1056 }],
    ['bottomRight', { x: 2560, y: 1056, width: 2560, height: 1056 }],
  ] as const)('gives the %s quarter of the work area', (quadrant, area) => {
    expect(quadrantArea(quadrant, WORK_AREA)).toEqual(area);
  });

  it('splits an odd size in whole pixels, with no gap or overlap', () => {
    const odd = { x: -1441, y: 10, width: 3441, height: 1401 };
    const left = quadrantArea('bottomLeft', odd);
    const right = quadrantArea('bottomRight', odd);
    expect(left.x + left.width).toBe(right.x);
    expect(right.x + right.width).toBe(odd.x + odd.width);
    expect(left.y + left.height).toBe(odd.y + odd.height);
    expect(quadrantArea('topLeft', odd).height + left.height).toBe(1401);
  });
});

// The HP's work area: portrait, left of the LG, less a 48-pixel taskbar.
const HP_WORK_AREA = { x: -1440, y: 0, width: 1440, height: 2512 };

describe('middleOfMonitor', () => {
  it('puts a window from the LG in the middle of the HP at the size Windows gives it there', () => {
    // 1200 x 900 on the LG at 150% is 800 x 600 on the HP at 100%.
    const frame = { x: 100, y: 100, width: 1200, height: 900 };
    expect(middleOfMonitor(HP_WORK_AREA, 1, frame, 1.5)).toEqual({
      x: -1120,
      y: 956,
      width: 800,
      height: 600,
    });
  });

  it("keeps a margin to the monitor's edges for a window too wide for it", () => {
    // Proton VPN's 1872 pixels on the LG: 1248 at 100%, wider than 1440 less
    // two margins of 72.
    const frame = { x: 0, y: 0, width: 1872, height: 1200 };
    expect(middleOfMonitor(HP_WORK_AREA, 1, frame, 1.5).width).toBe(1248);
    const wide = { x: 0, y: 0, width: 3000, height: 1200 };
    expect(middleOfMonitor(HP_WORK_AREA, 1, wide, 1)).toMatchObject({
      x: -1368,
      width: 1296,
    });
  });
});

describe('whollyIn', () => {
  it('is true for a frame inside the area, edges included, and false past one', () => {
    expect(
      whollyIn({ x: -1440, y: 0, width: 1440, height: 800 }, HP_WORK_AREA),
    ).toBe(true);
    expect(
      whollyIn({ x: -1000, y: 0, width: 1010, height: 800 }, HP_WORK_AREA),
    ).toBe(false);
  });
});

describe('isFullScreen', () => {
  const LG = { x: 0, y: 0, width: 5120, height: 2160 };

  it('is true for a frameless window covering its monitor exactly (Discord after F11)', () => {
    expect(
      isFullScreen({ rect: LG, monitor: LG, maximized: false, framed: false }),
    ).toBe(true);
  });

  it('is false for a maximized window, which can be restored and moved', () => {
    expect(
      isFullScreen({ rect: LG, monitor: LG, maximized: true, framed: false }),
    ).toBe(false);
  });

  it('is false for a window with a frame sized to its monitor', () => {
    expect(
      isFullScreen({ rect: LG, monitor: LG, maximized: false, framed: true }),
    ).toBe(false);
  });

  it('is false for a frameless window smaller than its monitor, or off any', () => {
    const quadrant = { x: 2560, y: 0, width: 2560, height: 1080 };
    expect(
      isFullScreen({
        rect: quadrant,
        monitor: LG,
        maximized: false,
        framed: false,
      }),
    ).toBe(false);
    expect(
      isFullScreen({
        rect: LG,
        monitor: null,
        maximized: false,
        framed: false,
      }),
    ).toBe(false);
  });
});

describe('outerRectFor', () => {
  it('widens by the invisible borders, so the visible window fills the area', () => {
    // A Windows 11 window: 7 invisible pixels at the left, right and bottom
    // for resizing, none at the top.
    const window = { x: 100, y: 100, width: 816, height: 639 };
    const visible = { x: 107, y: 100, width: 802, height: 632 };
    const area = { x: 0, y: 0, width: 2560, height: 1056 };
    expect(outerRectFor(area, window, visible)).toEqual({
      x: -7,
      y: 0,
      width: 2574,
      height: 1063,
    });
  });

  it('gives the area itself for a window with no invisible borders', () => {
    const window = { x: 5, y: 6, width: 700, height: 500 };
    const area = { x: 2560, y: 0, width: 2560, height: 1056 };
    expect(outerRectFor(area, window, window)).toEqual(area);
  });
});
