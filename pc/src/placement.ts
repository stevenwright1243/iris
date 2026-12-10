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
 * A window of `size` in the middle of `area` (whole pixels), each side
 * shrunk if need be to leave at least `margin` pixels to the area's edges.
 */
export const centeredIn = (
  area: PixelRect,
  size: { width: number; height: number },
  margin = 0,
): PixelRect => {
  const width = Math.min(size.width, area.width - 2 * margin);
  const height = Math.min(size.height, area.height - 2 * margin);
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  };
};

/**
 * Where a window goes in the middle of the PC's other monitor (Proton VPN,
 * which belongs on the PC's own screen): at the size it will have there.
 * Its size now is in the pixels of the monitor it's on: on the LG (at 150%)
 * half as big again as on a monitor at 100%, where Windows rescales it; so
 * it's scaled first (Hermit Purple found it overfilling the HP otherwise).
 * A margin of 5% of the monitor's width is kept from its edges.
 */
export const middleOfMonitor = (
  work: PixelRect,
  monitorScale: number,
  frame: PixelRect,
  windowScale: number,
) => {
  const scale = monitorScale / windowScale;
  return centeredIn(
    work,
    {
      width: Math.round(frame.width * scale),
      height: Math.round(frame.height * scale),
    },
    Math.round(work.width * 0.05),
  );
};

/** Whether `frame` lies wholly inside `area` (touching its edges counts). */
export const whollyIn = (frame: PixelRect, area: PixelRect) =>
  frame.x >= area.x &&
  frame.y >= area.y &&
  frame.x + frame.width <= area.x + area.width &&
  frame.y + frame.height <= area.y + area.height;

/**
 * Whether a window is full screen (F11 in a browser or Discord, a game's
 * full screen): covering its monitor exactly, with no frame (title bar or
 * resizing border). Such a program holds its window there itself, so
 * Windows' moves don't stick, and only the program can leave full screen
 * (seen with Discord in Hermit Purple, 2026-11-18). Whether Windows calls
 * it maximized says nothing: Discord full-screened while maximized still
 * is (seen 2026-12-09), and a maximized window that isn't full screen has
 * its frame. `monitor` is the monitor the window is on (null for none).
 */
export const isFullScreen = (window: {
  rect: PixelRect;
  monitor: PixelRect | null;
  framed: boolean;
}) =>
  window.monitor !== null &&
  sameRect(window.rect, window.monitor) &&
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
