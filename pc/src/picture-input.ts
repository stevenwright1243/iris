// What the viewer does on the PC through the picture: taps and long presses
// on it click the LG, drags drag on it (drag mode), the zoom pad's scroll
// buttons turn the wheel, its full-screen button presses F11, and the
// phone's keyboard types into the program with keyboard focus. Changes of
// the LG's resolution (the zoom pad's buttons, and the server's own while
// there's a viewer) wait their turn among them. Points come as fractions
// of the LG; the Windows port gives the LG's real pixels and does the
// clicking and typing. The rules are Hermit Purple's (`click-lg.ts`).
import type { LgMode, PictureInput, PictureLgResolution } from './contract';
import { LG_MODES } from './contract';
import type { PixelRect, WindowsPort } from './windows-port';

/**
 * How a change of the LG's resolution went: it was at that size already,
 * it changed, or why not, in words for the user.
 */
export type LgChange = 'same' | 'changed' | { problem: string };

/** Takes the viewer's clicks and keys, one at a time, in order. */
export interface PictureInputs {
  take(input: Exclude<PictureInput, PictureLgResolution>): void;
  /** Sets the LG to `mode` in its turn, after what came before. */
  setLgMode(mode: LgMode): Promise<LgChange>;
  /**
   * Runs `action` in its turn among the clicks and keys (moving an app's
   * window, so a tap just before it has landed and no click lands in the
   * middle of it), and resolves with what it gives. If it throws, the error
   * is logged and `fallback` given instead.
   */
  inTurn<T>(what: string, action: () => Promise<T>, fallback: T): Promise<T>;
  /** The viewer has gone (or the PC app quits): a drag under way ends where it is. */
  stop(): void;
}

// A fraction of the LG to its real pixel. A fraction of 1 (the right or
// bottom edge) is one pixel past the LG's last, so it keeps to its last.
const pixelOn = (lg: PixelRect, fx: number, fy: number) => ({
  x: Math.min(Math.floor(lg.x + fx * lg.width), lg.x + lg.width - 1),
  y: Math.min(Math.floor(lg.y + fy * lg.height), lg.y + lg.height - 1),
});

// The programs, by file name, whose full-screen key is F rather than F11
// (the user's asks in Hermit Purple, 2026-11-18): Chrome, for YouTube's and
// most web video players' F (F11 would make Chrome itself full screen), and
// VLC.
const F_FOR_FULL_SCREEN = ['chrome', 'vlc'];

/**
 * A drag that hears nothing for this long (the phone lost mid-drag) is
 * ended where it was, so the LG's button is never left held. Long enough
 * for a finger held still on purpose, say over a folder.
 */
export const DRAG_IDLE_MS = 60_000;

// A drag under way: where the finger is now (fractions of the LG), whether
// the button is down yet, how to end it, and its idle timer. The drag holds
// the queue from its start to its end, so no click or scroll can move the
// cursor in the middle of it; its moves skip the queue.
interface Drag {
  to: { x: number; y: number };
  pressed: boolean;
  // Replaced by a newer drag before its turn came: it never presses.
  replaced: boolean;
  finish: () => void;
  idle?: ReturnType<typeof setTimeout>;
}

/** Makes the viewer's input. */
export const pictureInputs = (
  windows: WindowsPort,
  {
    // `= ...`: the default when none (or undefined) is given.
    dragIdleMs = DRAG_IDLE_MS,
  }: {
    dragIdleMs?: number;
  } = {},
): PictureInputs => {
  // Every action waits its turn, so a second tap can't move the cursor
  // while the first still holds the button (which would make it a drag),
  // and typing lands after the click that chose where it goes. A failure is
  // logged and the next action goes ahead.
  let queue = Promise.resolve();
  const enqueue = (what: string, action: () => void | Promise<void>) => {
    queue = queue
      .then(action)
      .catch((error: unknown) => console.error(`${what} went wrong:`, error));
  };

  // An action with an answer, in its turn; the next waits for it, however
  // it went.
  const inTurn = <T>(
    what: string,
    action: () => Promise<T>,
    fallback: T,
  ): Promise<T> => {
    const done = queue.then(action);
    queue = done.then(
      () => {},
      () => {},
    );
    return done.catch((error: unknown) => {
      console.error(`${what} went wrong:`, error);
      return fallback;
    });
  };

  // A point on the LG in real pixels, looked up at its turn so a new
  // resolution is used at once; undefined with no monitor.
  const onLg = (x: number, y: number) => {
    const lg = windows.lgBounds();
    return lg ? pixelOn(lg, x, y) : undefined;
  };

  let drag: Drag | undefined;

  const endDrag = (current: Drag) => {
    clearTimeout(current.idle);
    current.finish();
    if (drag === current) {
      drag = undefined;
    }
  };

  const restartIdle = (current: Drag) => {
    clearTimeout(current.idle);
    current.idle = setTimeout(() => endDrag(current), dragIdleMs);
  };

  // Moves the cursor to where the finger is, once the button is down.
  const followFinger = (current: Drag) => {
    const at = current.pressed && onLg(current.to.x, current.to.y);
    if (at) {
      windows.moveCursor(at.x, at.y);
    }
  };

  const startDrag = (x: number, y: number) => {
    // One while another is going (its end was lost) ends the old one,
    // which, if it hasn't pressed yet, never will.
    if (drag) {
      drag.replaced = true;
      endDrag(drag);
    }
    let finish!: () => void;
    // `!` above: the promise sets it straight away.
    const ended = new Promise<void>((resolve) => (finish = resolve));
    const current: Drag = {
      to: { x, y },
      pressed: false,
      replaced: false,
      finish,
    };
    drag = current;
    restartIdle(current);
    enqueue('A drag on the LG', async () => {
      const start = !current.replaced && onLg(x, y);
      if (!start) {
        return;
      }
      await windows.pressLeft(start.x, start.y);
      current.pressed = true;
      // Catch up with moves made while the drag waited its turn.
      if (current.to.x !== x || current.to.y !== y) {
        followFinger(current);
      }
      await ended;
      // `??`: with no monitor now, let go where the cursor is.
      const end = onLg(current.to.x, current.to.y) ?? start;
      windows.releaseLeft(end.x, end.y);
    });
  };

  return {
    take: (input) => {
      switch (input.type) {
        case 'click':
          enqueue('A click on the LG', async () => {
            const at = onLg(input.x, input.y);
            if (at) {
              await windows.click(at.x, at.y, input.button);
            }
          });
          break;
        case 'text':
          enqueue('Typing', () => windows.typeText(input.text));
          break;
        case 'key':
          enqueue(`Pressing ${input.key}`, () => {
            if (input.key !== 'fullScreen') {
              windows.pressKey(input.key, input.times);
              return;
            }
            // Which program has focus is asked at its turn, so a tap on
            // it just before has landed.
            const program = windows.programInFront()?.toLowerCase();
            const useF =
              program !== undefined && F_FOR_FULL_SCREEN.includes(program);
            windows.pressKey(useF ? 'f' : 'f11', input.times);
          });
          break;
        case 'scroll':
          enqueue('Scrolling the LG', () => {
            const at = onLg(input.x, input.y);
            if (at) {
              windows.scroll(at.x, at.y, input.notches);
            }
          });
          break;
        case 'drag':
          if (input.stage === 'start') {
            startDrag(input.x, input.y);
          } else if (drag) {
            drag.to = { x: input.x, y: input.y };
            if (input.stage === 'move') {
              restartIdle(drag);
              followFinger(drag);
            } else {
              endDrag(drag);
            }
          }
          break;
      }
    },
    // In the queue, so it can't change the LG under a click or drag.
    setLgMode: (mode) =>
      inTurn(
        "Changing the LG's resolution",
        async (): Promise<LgChange> => {
          const { width, height, refreshRate } = LG_MODES[mode];
          const lg = windows.lgBounds();
          if (lg?.width === width && lg.height === height) {
            return 'same';
          }
          const problem = await windows.setLgResolution(
            width,
            height,
            refreshRate,
          );
          return problem === undefined ? 'changed' : { problem };
        },
        { problem: 'something went wrong (see the PC app’s log).' },
      ),
    inTurn,
    stop: () => {
      if (drag) {
        endDrag(drag);
      }
    },
  };
};
