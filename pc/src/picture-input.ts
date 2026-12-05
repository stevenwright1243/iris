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
import {
  createModifiers,
  pressesFor,
  pressesForShortcut,
  pressesOfCode,
  type KeyPress,
  type ModifierStates,
} from './keys';
import type { KeyName, PixelRect, WindowsPort } from './windows-port';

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
  /** Lets go of every sticky modifier and turns them off (a new viewer). */
  releaseModifiers(): void;
  /**
   * The viewer has gone (or the PC app quits): a drag under way ends where
   * it is, and every modifier held is let go at once.
   */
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

/** How long the cursor lingers after hover mode is turned off, before it goes to the HP. */
export const PARK_DELAY_MS = 5000;

/** Two minutes with a modifier on and nothing pressed lets them all go. */
export const MODIFIERS_IDLE_MS = 120_000;

// Enter, Backspace and the full-screen keys' virtual-key codes, for when
// they go with modifiers.
const NAMED_KEY_CODES: Record<KeyName, number> = {
  enter: 0x0d,
  backspace: 0x08,
  f11: 0x7a,
  f: 0x46,
};

// The once modifiers' presses to send before an action and after it.
type MouseWrap = { before: KeyPress[]; after: KeyPress[] };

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
    parkDelayMs = PARK_DELAY_MS,
    modifiersIdleMs = MODIFIERS_IDLE_MS,
    onModifiers = () => {},
    onNotice = () => {},
    now = () => performance.now(),
  }: {
    dragIdleMs?: number;
    /** How long the cursor lingers after hover mode is turned off. */
    parkDelayMs?: number;
    modifiersIdleMs?: number;
    /** Told the sticky modifiers' states whenever they change. */
    onModifiers?: (states: ModifierStates) => void;
    /** Told what to say to the user (how many File Explorer windows closed). */
    onNotice?: (message: string) => void;
    /** The time in ms, for telling a modifier's quick second tap. */
    now?: () => number;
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

  // The sticky modifiers (keys.ts): the viewer hears their states whenever
  // they change. Two minutes with one on but nothing pressed or clicked lets
  // them all go, so none is left held for good.
  const modifiers = createModifiers();
  let told = JSON.stringify(modifiers.states());
  let modifiersIdle: ReturnType<typeof setTimeout> | undefined;
  const changed = () => {
    const states = modifiers.states();
    if (JSON.stringify(states) !== told) {
      told = JSON.stringify(states);
      onModifiers(states);
    }
    clearTimeout(modifiersIdle);
    // The click-mode button's held key stays while its mode does: only
    // the keys bar's are let go when idle.
    if (modifiers.anyOnButHeld()) {
      modifiersIdle = setTimeout(() => {
        const presses = modifiers.releaseAllButHeld();
        changed();
        if (presses.length > 0) {
          enqueue('Letting go of the modifiers', () =>
            windows.sendKeys(presses),
          );
        }
      }, modifiersIdleMs);
    }
  };
  // Lets go of every modifier held, in turn, and turns them all off.
  const releaseModifiers = () => {
    const presses = modifiers.releaseAll();
    changed();
    if (presses.length > 0) {
      enqueue('Letting go of the modifiers', () => windows.sendKeys(presses));
    }
  };
  // The once modifiers for a click, key, drag or scroll, taken now.
  const forMouse = (): MouseWrap => {
    const wrap = modifiers.forMouse();
    changed();
    return wrap;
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
    // The once modifiers are held for the whole drag (Ctrl to copy a file).
    const wrap = forMouse();
    enqueue('A drag on the LG', async () => {
      const start = !current.replaced && onLg(x, y);
      if (!start) {
        return;
      }
      await withModifiers(wrap, async () => {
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
    });
  };

  // A key the port presses by name (Enter, Backspace, the full-screen key),
  // `times` times; with modifiers on, as presses with them around it.
  const pressNamed = (key: KeyName, times: number, wrap: MouseWrap) => {
    if (wrap.before.length === 0) {
      windows.pressKey(key, times);
      return;
    }
    const presses = Array.from({ length: times }, () =>
      pressesOfCode(NAMED_KEY_CODES[key]),
    ).flat();
    windows.sendKeys([...wrap.before, ...presses, ...wrap.after]);
  };

  // Runs a click, drag's press or scroll with the once modifiers pressed
  // around it; `finally` lets go of them even if it fails, so none is left
  // down.
  const withModifiers = async (wrap: MouseWrap, action: () => unknown) => {
    if (wrap.before.length > 0) {
      windows.sendKeys(wrap.before);
    }
    try {
      await action();
    } finally {
      if (wrap.after.length > 0) {
        windows.sendKeys(wrap.after);
      }
    }
  };

  // A park of the cursor waiting out its linger.
  let parkTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    take: (input) => {
      switch (input.type) {
        case 'click': {
          // The modifiers on once are taken as it arrives, so a tap on one
          // after it doesn't count for it.
          const wrap = forMouse();
          enqueue('A click on the LG', async () => {
            const at = onLg(input.x, input.y);
            if (at) {
              await withModifiers(wrap, () =>
                windows.click(at.x, at.y, input.button),
              );
            }
          });
          break;
        }
        // Hover mode: the cursor only moves (no click), in its turn.
        case 'hover':
          enqueue('Moving the cursor', () => {
            const at = onLg(input.x, input.y);
            if (at) {
              windows.moveCursor(at.x, at.y);
            }
          });
          break;
        // Hover mode turned off: the cursor lingers where it is a few
        // seconds (the user's ask, 2026-12-03), then goes to the HP,
        // whatever is done meanwhile (their correction).
        case 'parkCursor':
          clearTimeout(parkTimer);
          parkTimer = setTimeout(
            () => enqueue('Parking the cursor', () => windows.parkCursor()),
            parkDelayMs,
          );
          break;
        case 'text':
          // Into File Explorer's search box when it has focus outside a
          // text box (asked at its turn, so a tap just before has landed).
          enqueue('Typing', async () => {
            await windows.toExplorerSearch();
            windows.typeText(input.text);
          });
          break;
        case 'key': {
          const { key, times } = input;
          // The volume buttons act on the app in focus (the user's ask,
          // 2026-12-03), in their turn so a tap just before has landed;
          // the user hears where it got to.
          if (
            key === 'volumeUp' ||
            key === 'volumeDown' ||
            key === 'volumeMute'
          ) {
            const what =
              key === 'volumeUp'
                ? 'up'
                : key === 'volumeDown'
                  ? 'down'
                  : 'mute';
            enqueue('Changing the app volume', async () => {
              let notice = '';
              for (let i = 0; i < times; i++) {
                notice = await windows.appVolume(what);
              }
              onNotice(notice);
            });
            break;
          }
          if (key !== 'enter' && key !== 'backspace' && key !== 'fullScreen') {
            const presses = Array.from({ length: times }, () =>
              pressesFor(key),
            ).flat();
            const sent = modifiers.around(presses);
            changed();
            enqueue(`Pressing ${key}`, () => windows.sendKeys(sent));
            break;
          }
          const wrap = forMouse();
          enqueue(`Pressing ${key}`, () => {
            if (key !== 'fullScreen') {
              pressNamed(key, times, wrap);
              return;
            }
            // Which program has focus is asked at its turn, so a tap on
            // it just before has landed.
            const program = windows.programInFront()?.toLowerCase();
            const useF =
              program !== undefined && F_FOR_FULL_SCREEN.includes(program);
            pressNamed(useF ? 'f' : 'f11', times, wrap);
          });
          break;
        }
        case 'shortcut': {
          const { shortcut } = input;
          if (shortcut === 'playPause') {
            // In its turn, so a tap just before (focusing an app) has landed.
            enqueue('Play/pause', async () => {
              const notice = await windows.playPause();
              if (notice) {
                onNotice(notice);
              }
            });
          } else if (shortcut === 'showLgDesktop') {
            enqueue('Showing the LG desktop', () => windows.showLgDesktop());
          } else if (shortcut === 'closeExplorer') {
            enqueue('Closing File Explorer', () => {
              const count = windows.closeExplorerWindows();
              onNotice(
                count === 0
                  ? 'No File Explorer windows are open'
                  : `Closing ${count} File Explorer window${count === 1 ? '' : 's'}`,
              );
            });
          } else {
            const sent = modifiers.around(pressesForShortcut(shortcut));
            changed();
            enqueue(`The ${shortcut} shortcut`, () => windows.sendKeys(sent));
          }
          break;
        }
        case 'holdModifier': {
          const presses = modifiers.setHeld(input.modifier, input.held);
          changed();
          if (presses.length > 0) {
            enqueue(`Holding ${input.modifier}`, () =>
              windows.sendKeys(presses),
            );
          }
          break;
        }
        case 'modifier': {
          const presses = modifiers.tap(input.modifier, now());
          changed();
          if (presses.length > 0) {
            enqueue(`Pressing ${input.modifier}`, () =>
              windows.sendKeys(presses),
            );
          }
          break;
        }
        case 'scroll': {
          const wrap = forMouse();
          enqueue('Scrolling the LG', async () => {
            const at = onLg(input.x, input.y);
            if (at) {
              await withModifiers(wrap, () =>
                windows.scroll(at.x, at.y, input.notches),
              );
            }
          });
          break;
        }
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
    releaseModifiers,
    stop: () => {
      if (drag) {
        endDrag(drag);
      }
      // Straight away, not in turn: nothing more will come.
      clearTimeout(modifiersIdle);
      const presses = modifiers.releaseAll();
      if (presses.length > 0) {
        windows.sendKeys(presses);
      }
    },
  };
};
