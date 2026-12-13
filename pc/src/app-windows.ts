// Apps' windows (pure logic, from Hermit Purple's app-windows.ts; the
// Windows port asks Windows for the facts, in win32.ts's
// `topLevelWindows`): which window is an app's, which programs are open to
// pick a quadrant's app from, which program window is in focus, and which
// windows the LG's Show desktop minimizes.
import type { PixelRect } from './windows-port';

/** What Windows says about one top-level window. Rectangles in real pixels. */
export interface WindowFacts {
  hwnd: number;
  visible: boolean;
  minimized: boolean;
  /** Has a minimize button (programs' windows do; the desktop and taskbar don't). */
  minimizable: boolean;
  /** Its place and size, invisible borders included. */
  rect: PixelRect;
  /** Has a maximize button (most programs' windows; not the desktop, the taskbar or a fixed-size window). */
  maximizable: boolean;
  /** Belongs to another window (a dialog), which goes with it. */
  owned: boolean;
  /** A floating palette or similar, not in the taskbar. */
  toolWindow: boolean;
  /** Hidden by the system though "visible" (a suspended Store app). */
  cloaked: boolean;
  /** One of the PC app's own windows (the settings window, the picture sender's). */
  ours: boolean;
  /** The program's .exe, or null when Windows won't say (one run as admin). */
  exe: string | null;
  title: string;
}

// A window that can be brought forward: one of a program's own windows
// (shown, or minimized, which can be restored), with a title, and of a
// program Windows says the path of. (`window is …`: a `true` answer tells
// TypeScript its `exe` is surely a string, not null.)
const isProgramWindow = (
  window: WindowFacts,
): window is WindowFacts & { exe: string } =>
  window.visible &&
  !window.owned &&
  !window.toolWindow &&
  !window.cloaked &&
  !window.ours &&
  window.title !== '' &&
  window.exe !== null;

/** Whether two paths are the same file: Windows ignores letters' case. */
const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// A version number in a folder's name: "1.0.9268" in "app-1.0.9268".
const VERSION = /\d+(?:\.\d+)+/;

// A folder's name with its version swapped for "#", to compare folders
// whatever their version ("app-1.0.9268" and "app-1.0.9270": "app-#").
const unversioned = (folder: string) =>
  folder.toLowerCase().replace(VERSION, '#');

/**
 * Whether two paths are the same program, though a folder's version may
 * differ: some programs update into a new folder named after the version
 * and delete the old one (Discord's app-1.0.9268, a Store app's
 * SpotifyAB.SpotifyMusic_1.309.2055.0_x64__…), so a saved path goes stale.
 */
export const sameProgram = (a: string, b: string) => {
  const aParts = a.split('\\');
  const bParts = b.split('\\');
  return (
    aParts.length === bParts.length &&
    // The file itself by its whole name; only its folders by version.
    samePath(aParts.at(-1)!, bParts.at(-1)!) &&
    aParts.every((part, at) => unversioned(part) === unversioned(bParts[at]!))
  );
};

// A folder's version as numbers, to sort by: "app-1.0.9270" → [1, 0, 9270].
const versionOf = (folder: string) =>
  (VERSION.exec(folder)?.[0] ?? '').split('.').map(Number);

// Newest first: compares versions number by number (so 1.0.10 comes
// before 1.0.9, as text wouldn't sort it).
const newestFirst = (a: number[], b: number[]) => {
  for (let at = 0; at < Math.max(a.length, b.length); at++) {
    const difference = (b[at] ?? 0) - (a[at] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
};

/**
 * The path to start a program from: `exe` while it's there; otherwise, when
 * it's in a folder named after a version, the same file in the newest
 * version's folder beside it (e.g. after Discord updated from app-1.0.9268
 * to app-1.0.9270). `exe` again when there's none. The caller gives the
 * facts: `foldersIn` lists a folder's folders (none if it can't be read: a
 * Store app's WindowsApps can't be), `exists` whether a file is there.
 */
export const currentCopy = (
  exe: string,
  foldersIn: (folder: string) => string[],
  exists: (file: string) => boolean,
) => {
  if (exists(exe)) {
    return exe;
  }
  const parts = exe.split('\\');
  // The versioned folder nearest the file.
  const at = parts.findLastIndex(
    (part, index) => index < parts.length - 1 && VERSION.test(part),
  );
  if (at <= 0) {
    return exe;
  }
  const parent = parts.slice(0, at).join('\\');
  const copies = foldersIn(parent)
    .filter((folder) => unversioned(folder) === unversioned(parts[at]!))
    .sort((a, b) => newestFirst(versionOf(a), versionOf(b)))
    .map((folder) => [parent, folder, ...parts.slice(at + 1)].join('\\'));
  return copies.find(exists) ?? exe;
};

/**
 * The window to bring forward for an app: its program's front-most window
 * (the windows come front first), or undefined when it has none open.
 */
export const appWindow = (windows: WindowFacts[], exe: string) =>
  windows.find(
    (window) => isProgramWindow(window) && sameProgram(window.exe, exe),
  )?.hwnd;

// A path's file name: "C:\Windows\notepad.exe" → "notepad.exe".
const fileNameOf = (exe: string) => exe.split('\\').at(-1) ?? exe;

/**
 * A program's front-most window by its .exe's file name alone (e.g.
 * "ProtonVPN.Client.exe", whose folder changes with each version), or
 * undefined when it has none open.
 */
export const windowOfProgramNamed = (windows: WindowFacts[], file: string) =>
  windows.find(
    (window) =>
      isProgramWindow(window) && samePath(fileNameOf(window.exe), file),
  );

/**
 * Chrome's front-most browser window (titled "… - Google Chrome"; not an
 * installed web app's window, which Chrome also runs), or undefined.
 */
export const chromeBrowserWindow = (windows: WindowFacts[]) =>
  windows.find(
    (window) =>
      isProgramWindow(window) &&
      samePath(fileNameOf(window.exe), 'chrome.exe') &&
      window.title.endsWith(' - Google Chrome'),
  );

/** A program's name from its path: the file name without `.exe`. */
export const nameOf = (exe: string) => fileNameOf(exe).replace(/\.exe$/i, '');

/** An open program, to pick a quadrant's app from. */
export interface OpenProgram {
  exe: string;
  /** The file name without `.exe`: "Discord", "notepad". */
  name: string;
  /** Its front-most window's title, to tell it by. */
  title: string;
}

// Store apps' windows all belong to this one program, so it can't stand
// for any one of them.
const STORE_APPS_HOST = 'applicationframehost';

/** Each program with a window open, once, front first (not Store apps). */
export const openPrograms = (windows: WindowFacts[]): OpenProgram[] => {
  const programs: OpenProgram[] = [];
  for (const window of windows) {
    if (
      isProgramWindow(window) &&
      nameOf(window.exe).toLowerCase() !== STORE_APPS_HOST &&
      !programs.some((program) => samePath(program.exe, window.exe))
    ) {
      programs.push({
        exe: window.exe,
        name: nameOf(window.exe),
        title: window.title,
      });
    }
  }
  return programs;
};

/**
 * The program window in front (`foreground`, the root of the window Windows
 * says has focus), to maximize on the LG, with its program's name; or
 * undefined when it isn't one that can be (the desktop, the taskbar, a
 * fixed-size window, one of the PC app's own, or none).
 */
export const focusedProgram = (
  windows: WindowFacts[],
  foreground: number,
): { hwnd: number; name: string } | undefined => {
  const program = programWindowInFront(windows, foreground);
  return program?.maximizable
    ? { hwnd: program.hwnd, name: program.name }
    : undefined;
};

/**
 * The program window in front, as `focusedProgram` finds it, but whether or
 * not it can be maximized (`maximizable` says): a full-screen window may
 * have lost its maximize button (Qt's, so VLC's, do). Still undefined for
 * the PC app's own windows and with none in front; the desktop counts, so
 * the caller tells it apart (it's never full screen on the LG beside the
 * PC's other monitor, which it spans too).
 */
export const programWindowInFront = (
  windows: WindowFacts[],
  foreground: number,
): { hwnd: number; name: string; maximizable: boolean } | undefined => {
  const window = windows.find((each) => each.hwnd === foreground);
  return window && isProgramWindow(window)
    ? {
        hwnd: window.hwnd,
        name: nameOf(window.exe),
        maximizable: window.maximizable,
      }
    : undefined;
};

// Whether a window's middle is on `area` (a maximized window's edges hang
// past its monitor's).
const middleOn = (rect: PixelRect, area: PixelRect) => {
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  return (
    x >= area.x &&
    x < area.x + area.width &&
    y >= area.y &&
    y < area.y + area.height
  );
};

/**
 * The front-most program window showing on the LG (not minimized, not the
 * PC app's own), for the whole-LG button to focus; undefined if none.
 */
export const frontOnLg = (windows: WindowFacts[], lg: PixelRect) =>
  windows.find(
    (window) =>
      isProgramWindow(window) && !window.minimized && middleOn(window.rect, lg),
  )?.hwnd;

/**
 * The windows the LG's Show desktop minimizes (Hermit Purple's
 * lg-windows.ts): programs' own windows showing on the LG (their middle on
 * it: a maximized window's edges hang past its monitor), not the PC app's.
 * Front first, as given. Windows' own Show desktop (Win+D) hides every
 * window on every monitor, and doesn't mark them minimized.
 */
export const windowsToMinimize = (windows: WindowFacts[], lg: PixelRect) =>
  windows
    .filter((window) => {
      const x = window.rect.x + window.rect.width / 2;
      const y = window.rect.y + window.rect.height / 2;
      return (
        window.visible &&
        !window.minimized &&
        window.minimizable &&
        !window.owned &&
        !window.toolWindow &&
        !window.cloaked &&
        !window.ours &&
        x >= lg.x &&
        x < lg.x + lg.width &&
        y >= lg.y &&
        y < lg.y + lg.height
      );
    })
    .map(({ hwnd }) => hwnd);
