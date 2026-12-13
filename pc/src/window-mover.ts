// Moving a program's window on the LG (main process, real Windows): the
// Windows port's `placeApp`, `fillFocused` and `startProgram`, from
// Hermit Purple's move-window.ts, quadrant-apps.ts and start-program.ts.
// A window is restored from minimized or maximized, placed so the part
// that shows fills its area (placement.ts), and brought to the front with
// keyboard focus. The caller runs each in its turn among the clicks and
// keys (picture-input.ts), so a tap just before has landed.
//
// Windows only lets a program take the front in some cases ("foreground
// rules"). If `SetForegroundWindow` is refused, AutoHotkey's way: two taps
// of Alt (as input from this app), then ask again.
import fs from 'node:fs';
import path from 'node:path';
import {
  appWindow,
  chromeBrowserWindow,
  currentCopy,
  frontOnLg,
  nameOf,
  openPrograms,
  programWindowInFront,
  windowOfProgramNamed,
  windowsToMinimize,
} from './app-windows';
import type { Quadrant } from './contract';
import { fullScreenKeyOf, pressesOfCode, pressesWith } from './keys';
import {
  ONETAB_TITLE,
  oneTabShortcutIn,
  pressesForChromeShortcut,
} from './apps/chrome/one-tab';
import {
  isFullScreen,
  middleOfMonitor,
  outerRectFor,
  quadrantArea,
  sameRect,
  whollyIn,
} from './placement';
import { startDetached, VLC } from './vlc';
import {
  monitorScaleAt,
  moveCursorTo,
  windowScale,
  bringToFront,
  closeWindow,
  foregroundRoot,
  minimizeWindow,
  windowClassName,
  hasFrame,
  isElevated,
  isMaximized,
  isMinimized,
  maximizeWindow,
  monitors,
  placeWindow,
  pressVirtualKey,
  processIdOfWindow,
  restoreWindow,
  sendKeyPresses,
  topLevelWindows,
  visibleBounds,
  windowExists,
  windowRect,
} from './win32';
import type { Fill, PixelRect, WindowMove, WindowsPort } from './windows-port';

type Monitor = ReturnType<typeof monitors>[number];

// Presses the Full Screen button of the stream being watched in Discord's
// window `hwnd`, or its Exit Full Screen (`on` false); answers whether
// there was one, or (leaving) that Discord is `stuck`: full screen without
// one, which only Esc leaves.
type FullScreenDiscordStream = (
  hwnd: number,
  on: boolean,
) => Promise<'pressed' | 'none' | 'stuck'>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Waits up to `ms` for `done` to be true, looking every `everyMs`; answers
// whether it was.
const waitFor = async (done: () => boolean, ms: number, everyMs = 20) => {
  for (let waited = 0; waited < ms; waited += everyMs) {
    if (done()) {
      return true;
    }
    await sleep(everyMs);
  }
  return done();
};

// The monitor a point is on, if any.
const monitorAt = (x: number, y: number) =>
  monitors().find(
    (each) =>
      x >= each.x &&
      x < each.x + each.width &&
      y >= each.y &&
      y < each.y + each.height,
  );

// A rectangle's middle.
const middleOf = (rect: PixelRect) => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

// Whether the PC app runs as admin, looked up once: then it can move and
// focus programs run as admin too.
let weAreElevated: boolean | null | undefined;
// Whether Windows will stop the PC app moving a window: its program runs
// as admin, and the PC app doesn't.
const outOfReach = (hwnd: number) => {
  // `??=` assigns only while it's still undefined or null (not known).
  weAreElevated ??= isElevated(process.pid);
  return !weAreElevated && isElevated(processIdOfWindow(hwnd)) === true;
};

// Whether a window is full screen, on the monitor its middle is on.
const windowIsFullScreen = (hwnd: number) => {
  const rect = windowRect(hwnd);
  const { x, y } = middleOf(rect);
  return isFullScreen({
    rect,
    monitor: monitorAt(x, y) ?? null,
    framed: hasFrame(hwnd),
  });
};

// Whether a window is Discord's.
const isDiscord = (hwnd: number) => {
  const exe = topLevelWindows().find((each) => each.hwnd === hwnd)?.exe;
  // `!= null`: neither null (Windows won't say) nor undefined (no window).
  return exe != null && nameOf(exe).toLowerCase() === 'discord';
};

// Brings the window to the front with focus; answers whether it got there
// (it, or a dialog of its own, in front).
const focusWindow = async (hwnd: number) => {
  const inFront = () => foregroundRoot() === hwnd;
  bringToFront(hwnd);
  if (await waitFor(inFront, 200)) {
    return true;
  }
  // Twice, so a menu bar the first Alt opens is closed again.
  pressVirtualKey(0x12, 2);
  bringToFront(hwnd);
  return waitFor(inFront, 300);
};

// Takes a full-screen window out of full screen the way the user did in
// Hermit Purple (2026-11-18, Discord): F11, which leaves full screen in
// most programs; it must be in front for the key to reach it. Up to 1.5 s
// for it to leave. If it doesn't, and its `program` (by name) has F as its
// full-screen key (VLC), F, for 1.5 s more; otherwise no more keys are
// sent, since F11 may mean something else to it. A stream in Discord leaves
// by its own button first: F11 would leave the stream filling the window.
// A call that ended full screen has no button, and leaves by Esc (the
// user's, 2026-12-10).
const leaveFullScreen = async (
  hwnd: number,
  fullScreenDiscordStream: FullScreenDiscordStream,
  program?: string,
) => {
  if (isDiscord(hwnd)) {
    const exit = await fullScreenDiscordStream(hwnd, false);
    if (exit === 'stuck') {
      pressVirtualKey(0x1b, 1);
    }
    if (
      exit !== 'none' &&
      (await waitFor(() => !windowIsFullScreen(hwnd), 1500))
    ) {
      return true;
    }
  }
  pressVirtualKey(0x7a, 1);
  if (await waitFor(() => !windowIsFullScreen(hwnd), 1500)) {
    return true;
  }
  const key = fullScreenKeyOf(program);
  if (key === 0x7a) {
    return false;
  }
  pressVirtualKey(key, 1);
  return waitFor(() => !windowIsFullScreen(hwnd), 1500);
};

// Restores a minimized or maximized window to a normal one, which can be
// placed. Restoring a minimized window that was maximized brings it back
// maximized, hence twice.
const unMaximize = async (hwnd: number) => {
  for (let tries = 0; tries < 2; tries++) {
    if (!isMinimized(hwnd) && !isMaximized(hwnd)) {
      return;
    }
    restoreWindow(hwnd);
    await waitFor(() => !isMinimized(hwnd) && !isMaximized(hwnd), 1000);
  }
};

// Places the window so the part that shows fills `area`. Checked after a
// moment and placed again if it's off: a window moved onto a monitor with
// other scaling resizes itself once it gets there, and a restore's
// animation can still be under way.
const place = async (hwnd: number, area: PixelRect) => {
  for (let tries = 0; tries < 3; tries++) {
    placeWindow(
      hwnd,
      outerRectFor(area, windowRect(hwnd), visibleBounds(hwnd)),
    );
    if (await waitFor(() => sameRect(visibleBounds(hwnd), area), 300)) {
      return;
    }
  }
};

// Whether a window is on the LG, by its middle (a maximized window's edges
// hang a few pixels past its monitor's).
const onLg = (hwnd: number, lg: Monitor) => {
  const { x, y } = middleOf(visibleBounds(hwnd));
  const on = monitorAt(x, y);
  return on !== undefined && sameRect(on, lg);
};

// Whether a window is maximized on the LG already.
const maximizedOn = (hwnd: number, lg: Monitor) =>
  isMaximized(hwnd) && onLg(hwnd, lg);

// The desktop's windows' classes: they cover the monitors as a full-screen
// window does, but are no program's.
const DESKTOP_CLASSES = new Set(['Progman', 'WorkerW']);

// Whether a window is full screen on the LG (not the desktop).
const fullScreenOn = (hwnd: number, lg: Monitor) =>
  !DESKTOP_CLASSES.has(windowClassName(hwnd)) &&
  windowIsFullScreen(hwnd) &&
  onLg(hwnd, lg);

/**
 * Moves a window to a quadrant of the LG, or maximizes it there (`whole`),
 * and brings it to the front with focus if asked.
 */
const moveWindow = async (
  hwnd: number,
  lg: Monitor | undefined,
  to: Quadrant | 'whole',
  focus: boolean,
  fullScreenDiscordStream: FullScreenDiscordStream,
): Promise<WindowMove> => {
  if (!lg) {
    return 'noLg';
  }
  if (!windowExists(hwnd)) {
    return 'noWindow';
  }
  if (outOfReach(hwnd)) {
    return 'admin';
  }
  // Full screen holds it in place, so it's taken out first; if it stays,
  // it's left where it is (in front, so the user can try its own key).
  if (windowIsFullScreen(hwnd)) {
    if (!(await focusWindow(hwnd))) {
      return windowExists(hwnd) ? 'noFocus' : 'noWindow';
    }
    if (!(await leaveFullScreen(hwnd, fullScreenDiscordStream))) {
      return 'fullScreen';
    }
  }
  if (to !== 'whole' || !maximizedOn(hwnd, lg)) {
    await unMaximize(hwnd);
    await place(hwnd, to === 'whole' ? lg.work : quadrantArea(to, lg.work));
    if (to === 'whole') {
      maximizeWindow(hwnd);
      await waitFor(() => isMaximized(hwnd), 1000);
    }
  }
  if (focus && !(await focusWindow(hwnd))) {
    return windowExists(hwnd) ? 'noFocus' : 'noWindow';
  }
  return 'moved';
};

// The Fill button's step for the program window in front (see the Windows
// port's `fillFocused`); it keeps focus, so its keys reach it.
const fill = async (
  program: { hwnd: number; name: string; maximizable: boolean },
  lg: Monitor | undefined,
  fullScreenDiscordStream: FullScreenDiscordStream,
): Promise<Fill> => {
  const { hwnd, name } = program;
  // A program may show full screen in another window of its own (a video
  // player's), which then has focus.
  const fullScreenNow = () => {
    const front = foregroundRoot();
    return (
      lg !== undefined &&
      (fullScreenOn(hwnd, lg) ||
        (front !== 0 && front !== hwnd && fullScreenOn(front, lg)))
    );
  };
  if (lg && fullScreenOn(hwnd, lg)) {
    if (outOfReach(hwnd)) {
      return 'admin';
    }
    return (await leaveFullScreen(hwnd, fullScreenDiscordStream, name))
      ? 'leftFullScreen'
      : 'fullScreen';
  }
  // Someone's stream being watched in Discord goes full screen straight
  // away, maximized or not (the user's ask, 2026-12-09): F11 would only
  // full-screen Discord's window round it.
  if (
    lg &&
    isDiscord(hwnd) &&
    onLg(hwnd, lg) &&
    !outOfReach(hwnd) &&
    (await fullScreenDiscordStream(hwnd, true)) === 'pressed'
  ) {
    return (await waitFor(fullScreenNow, 1500))
      ? 'enteredFullScreen'
      : 'noFullScreen';
  }
  if (!program.maximizable) {
    return 'noWindow';
  }
  if (lg && maximizedOn(hwnd, lg)) {
    if (outOfReach(hwnd)) {
      return 'admin';
    }
    pressVirtualKey(fullScreenKeyOf(name), 1);
    return (await waitFor(fullScreenNow, 1500))
      ? 'enteredFullScreen'
      : 'noFullScreen';
  }
  const moved = await moveWindow(
    hwnd,
    lg,
    'whole',
    false,
    fullScreenDiscordStream,
  );
  return moved === 'moved' ? 'maximized' : moved;
};

// A folder's folders, or none if it can't be read.
const foldersIn = (folder: string) => {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
};

// The LG: the monitor with the most pixels (as the picture sender picks
// it); the other, the PC's own.
const otherMonitor = () => {
  const all = monitors();
  const lg = all.reduce<Monitor | undefined>(
    (best, each) =>
      !best || each.width * each.height > best.width * best.height
        ? each
        : best,
    undefined,
  );
  // The biggest of the rest: the HP, not a phone-sized virtual display.
  return all
    .filter((each) => each !== lg)
    .reduce<Monitor | undefined>(
      (best, each) =>
        !best || each.width * each.height > best.width * best.height
          ? each
          : best,
      undefined,
    );
};

// Places a window in the middle of the PC's other monitor, at the size it
// will have there; answers whether there was one.
const placeOnOther = async (hwnd: number) => {
  const other = otherMonitor();
  if (!other) {
    return false;
  }
  await unMaximize(hwnd);
  const { x, y } = middleOf(other);
  await place(
    hwnd,
    middleOfMonitor(
      other.work,
      monitorScaleAt(x, y),
      visibleBounds(hwnd),
      windowScale(hwnd),
    ),
  );
  return true;
};

/**
 * Moves a window to the middle of the PC's other monitor (Proton VPN), then
 * watches it for 10 seconds and moves it back, at most 3 times, whenever
 * it leaves that monitor: Proton VPN puts its window back where it last
 * saved it a moment after opening (Hermit Purple's user saw it go back to
 * the LG). Not waited for past the first move.
 */
export const moveToOtherMonitor = async (hwnd: number) => {
  if (!windowExists(hwnd) || outOfReach(hwnd) || !(await placeOnOther(hwnd))) {
    return;
  }
  void (async () => {
    for (let waited = 0, moves = 0; waited < 10_000 && moves < 3;) {
      await sleep(250);
      waited += 250;
      const other = otherMonitor();
      if (!windowExists(hwnd) || !other) {
        return;
      }
      if (!whollyIn(visibleBounds(hwnd), other.work)) {
        await placeOnOther(hwnd);
        moves++;
      }
    }
  })().catch((error: unknown) =>
    console.error('Holding a window in place failed:', error),
  );
};

// Where Chrome's installer puts it: for every user, or for one.
const installedChrome = () =>
  [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA,
  ]
    .filter((folder): folder is string => Boolean(folder))
    .map((folder) =>
      path.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    )
    .find((exe) => fs.existsSync(exe));

// Chrome's settings for the user's profile (its only one, Default), parsed;
// undefined if they can't be read.
const chromePreferences = (): unknown => {
  const file = path.join(
    process.env.LOCALAPPDATA ?? '',
    'Google',
    'Chrome',
    'User Data',
    'Default',
    'Preferences',
  );
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

// The windows the LG's Show desktop last minimized, front first.
let minimizedForDesktop: number[] = [];

/**
 * The Windows port's part for the LG's apps; `lg` finds the LG now, and
 * `fullScreenDiscordStream` presses a Discord stream's Full Screen button
 * (or Exit Full Screen).
 */
export const windowMover = (
  lg: () => Monitor | undefined,
  fullScreenDiscordStream: FullScreenDiscordStream,
): Pick<
  WindowsPort,
  | 'openPrograms'
  | 'hasWindow'
  | 'startProgram'
  | 'placeApp'
  | 'fillFocused'
  | 'showLgDesktop'
  | 'closeExplorerWindows'
  | 'installedChrome'
  | 'parkCursor'
  | 'focusedWindowMiddle'
  | 'focusLgFront'
  | 'lgFrontIsFullScreen'
  | 'vlcTitle'
  | 'bringVlcForward'
  | 'fileExists'
  | 'quitChrome'
  | 'sendTabsToOneTab'
> & {
  /** Brings Discord's window to the front on the LG, with focus: maximized there if it's elsewhere. */
  bringDiscordForward(): Promise<void>;
} => ({
  bringDiscordForward: async () => {
    const hwnd = windowOfProgramNamed(topLevelWindows(), 'Discord.exe')?.hwnd;
    const monitor = lg();
    if (hwnd === undefined) {
      return;
    }
    if (isMinimized(hwnd)) {
      restoreWindow(hwnd);
      await waitFor(() => !isMinimized(hwnd), 1000);
    }
    if (monitor && !onLg(hwnd, monitor)) {
      await moveWindow(hwnd, monitor, 'whole', true, fullScreenDiscordStream);
    } else if (foregroundRoot() !== hwnd) {
      await focusWindow(hwnd);
    }
  },
  installedChrome,
  focusedWindowMiddle: () => {
    const front = foregroundRoot();
    return front === 0 ? undefined : middleOf(visibleBounds(front));
  },
  parkCursor: () => {
    const other = otherMonitor();
    const monitor = lg();
    if (other) {
      const { x, y } = middleOf(other);
      moveCursorTo(Math.round(x), Math.round(y));
    } else if (monitor) {
      moveCursorTo(
        monitor.x + monitor.width - 1,
        monitor.y + monitor.height - 1,
      );
    }
  },
  focusLgFront: async () => {
    const monitor = lg();
    const hwnd = monitor && frontOnLg(topLevelWindows(), monitor);
    return hwnd !== undefined && hwnd !== null && focusWindow(hwnd);
  },
  lgFrontIsFullScreen: () => {
    const monitor = lg();
    const hwnd = monitor && frontOnLg(topLevelWindows(), monitor);
    return hwnd !== undefined && fullScreenOn(hwnd, monitor!);
  },
  vlcTitle: () => windowOfProgramNamed(topLevelWindows(), 'vlc.exe')?.title,
  bringVlcForward: async () => {
    const vlcWindow = () =>
      windowOfProgramNamed(topLevelWindows(), 'vlc.exe')?.hwnd;
    let hwnd = vlcWindow();
    if (hwnd === undefined) {
      if (!(await startDetached(VLC))) {
        return false;
      }
      await waitFor(() => vlcWindow() !== undefined, 10_000, 250);
      hwnd = vlcWindow();
      if (hwnd === undefined) {
        return false;
      }
    }
    return foregroundRoot() === hwnd || focusWindow(hwnd);
  },
  fileExists: (file) => fs.existsSync(file),
  // Alt+F opens Chrome's menu, and X is its Exit's key (E&xit); a moment
  // between, for the menu to open.
  quitChrome: async (exe) => {
    const hwnd = appWindow(topLevelWindows(), exe);
    if (hwnd === undefined) {
      return false;
    }
    if (!(foregroundRoot() === hwnd || (await focusWindow(hwnd)))) {
      return false;
    }
    sendKeyPresses(pressesWith(['alt'], 0x46));
    await new Promise((resolve) => setTimeout(resolve, 400));
    sendKeyPresses(pressesOfCode(0x58));
    return true;
  },
  sendTabsToOneTab: async () => {
    const shortcut = oneTabShortcutIn(chromePreferences());
    if (shortcut === undefined) {
      return 'noShortcut';
    }
    const presses = pressesForChromeShortcut(shortcut);
    if (!presses) {
      return 'unpressable';
    }
    const hwnd = chromeBrowserWindow(topLevelWindows())?.hwnd;
    if (hwnd === undefined) {
      return 'noChrome';
    }
    if (isMinimized(hwnd)) {
      restoreWindow(hwnd);
      await waitFor(() => !isMinimized(hwnd), 1000);
    }
    if (!(foregroundRoot() === hwnd || (await focusWindow(hwnd)))) {
      return 'noFocus';
    }
    sendKeyPresses(presses);
    // OneTab closes the tabs and shows its page, in front.
    const showsOneTab = () =>
      chromeBrowserWindow(topLevelWindows())?.title === ONETAB_TITLE;
    return (await waitFor(showsOneTab, 5000, 100)) ? 'sent' : 'noAnswer';
  },
  // Those it minimized come back if they're still minimized, the back one
  // first so the front one ends up in front again.
  showLgDesktop: () => {
    const back = minimizedForDesktop.filter(
      (hwnd) => windowExists(hwnd) && isMinimized(hwnd),
    );
    minimizedForDesktop = [];
    if (back.length > 0) {
      for (const hwnd of back.toReversed()) {
        restoreWindow(hwnd);
      }
      return;
    }
    const monitor = lg();
    if (monitor) {
      minimizedForDesktop = windowsToMinimize(topLevelWindows(), monitor);
      for (const hwnd of minimizedForDesktop) {
        minimizeWindow(hwnd);
      }
    }
  },
  // Each is asked to close, as its ✕ does, never ended: explorer.exe is also
  // the taskbar and the desktop. File Explorer's windows are told apart by
  // their class, CabinetWClass (the taskbar's is Shell_TrayWnd); only shown
  // ones, since Windows keeps a hidden one about.
  closeExplorerWindows: () => {
    const explorers = topLevelWindows().filter(
      (window) =>
        window.visible &&
        window.exe?.toLowerCase().endsWith('\\explorer.exe') &&
        windowClassName(window.hwnd) === 'CabinetWClass',
    );
    for (const { hwnd } of explorers) {
      closeWindow(hwnd);
    }
    return explorers.length;
  },
  openPrograms: () => openPrograms(topLevelWindows()),
  hasWindow: (exe) => appWindow(topLevelWindows(), exe) !== undefined,
  // In its own folder (as some programs expect); `detached` and `unref()`
  // let it run on after the PC app.
  startProgram: (exe, args) =>
    startDetached(currentCopy(exe, foldersIn, fs.existsSync), args),
  placeApp: async (exe, quadrant, keepFullScreen) => {
    const hwnd = appWindow(topLevelWindows(), exe);
    if (hwnd === undefined) {
      return 'noWindow';
    }
    const monitor = lg();
    if (
      keepFullScreen &&
      monitor &&
      fullScreenOn(hwnd, monitor) &&
      !outOfReach(hwnd)
    ) {
      return (await focusWindow(hwnd)) ? 'keptFullScreen' : 'noFocus';
    }
    return moveWindow(hwnd, monitor, quadrant, true, fullScreenDiscordStream);
  },
  // Focus stays with it (the phone never takes it).
  fillFocused: async () => {
    const program = programWindowInFront(topLevelWindows(), foregroundRoot());
    if (!program) {
      return { outcome: 'noWindow' };
    }
    return {
      outcome: await fill(program, lg(), fullScreenDiscordStream),
      name: program.name,
    };
  },
});
