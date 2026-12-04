// Where a window goes on the LG, in real pixels (pure logic; window-mover.ts
// moves it). Hermit Purple's placement.ts: a quadrant's app fills its
// quarter of the LG's work area; the maximize button's app is maximized
// there.
import type { Quadrant } from './contract';
import type { PixelRect } from './windows-port';

/** Whether two rectangles are the same, pixel for pixel. */
export const sameRect = (a: PixelRect, b: PixelRect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * A quadrant's quarter of the LG's work area (the monitor less its taskbar,
 * so a bottom quadrant's window isn't under the taskbar). Whole pixels: an
 * odd size splits with no gap or overlap.
 */
export const quadrantArea = (
  quadrant: Quadrant,
  workArea: PixelRect,
): PixelRect => {
  const middleX = workArea.x + Math.round(workArea.width / 2);
  const middleY = workArea.y + Math.round(workArea.height / 2);
  const right = quadrant.endsWith('Right');
  const bottom = quadrant.startsWith('bottom');
  const x = right ? middleX : workArea.x;
  const y = bottom ? middleY : workArea.y;
  return {
    x,
    y,
    width: (right ? workArea.x + workArea.width : middleX) - x,
    height: (bottom ? workArea.y + workArea.height : middleY) - y,
  };
};

/**
 * Whether a window is full screen (F11 in a browser or Discord, a game's
 * full screen): covering its monitor exactly, not maximized, with no frame
 * (title bar or resizing border). Such a program holds its window there
 * itself, so Windows' moves don't stick, and only the program can leave
 * full screen (seen with Discord in Hermit Purple, 2026-11-18). `monitor`
 * is the monitor the window is on (null for none).
 */
export const isFullScreen = (window: {
  rect: PixelRect;
  monitor: PixelRect | null;
  maximized: boolean;
  framed: boolean;
}) =>
  window.monitor !== null &&
  sameRect(window.rect, window.monitor) &&
  !window.maximized &&
  !window.framed;

/**
 * The window rectangle to give a window so the part that shows fills `area`.
 * Windows counts invisible borders (for resizing) as part of a window, so
 * they're added back: how far `window` (its rectangle now) reaches past
 * `visible` (the frame that shows) at each side.
 */
export const outerRectFor = (
  area: PixelRect,
  window: PixelRect,
  visible: PixelRect,
): PixelRect => {
  const left = visible.x - window.x;
  const top = visible.y - window.y;
  const right = window.x + window.width - (visible.x + visible.width);
  const bottom = window.y + window.height - (visible.y + visible.height);
  return {
    x: area.x - left,
    y: area.y - top,
    width: area.width + left + right,
    height: area.height + top + bottom,
  };
};
