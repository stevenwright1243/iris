import { describe, expect, it } from 'vitest';
import {
  appWindow,
  chromeBrowserWindow,
  currentCopy,
  focusedProgram,
  frontOnLg,
  openPrograms,
  programWindowInFront,
  sameProgram,
  windowsToMinimize,
  type WindowFacts,
} from './app-windows';

const DISCORD = 'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0\\Discord.exe';
const NOTEPAD = 'C:\\Windows\\notepad.exe';

// An ordinary program window; each test changes what it's about.
const ordinary: WindowFacts = {
  hwnd: 1,
  visible: true,
  minimized: false,
  minimizable: true,
  rect: { x: 100, y: 100, width: 800, height: 600 },
  maximizable: true,
  owned: false,
  toolWindow: false,
  cloaked: false,
  ours: false,
  exe: DISCORD,
  title: 'Discord',
};

describe('appWindow', () => {
  it("finds the front-most window of the app's program", () => {
    const windows = [
      { ...ordinary, hwnd: 2, exe: NOTEPAD },
      { ...ordinary, hwnd: 3 },
      { ...ordinary, hwnd: 4 },
    ];
    expect(appWindow(windows, DISCORD)).toBe(3);
  });

  it('takes a minimized window (it can be restored)', () => {
    expect(appWindow([{ ...ordinary, minimized: true }], DISCORD)).toBe(1);
  });

  it("matches the path whatever its letters' case", () => {
    expect(appWindow([ordinary], DISCORD.toUpperCase())).toBe(1);
  });

  it("finds the app after it updated into a new version's folder", () => {
    const updated = {
      ...ordinary,
      exe: 'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.1\\Discord.exe',
    };
    expect(appWindow([updated], DISCORD)).toBe(1);
  });

  it.each([
    ['hidden (in the tray)', { visible: false }],
    ['owned by another window (a dialog)', { owned: true }],
    ['a tool window', { toolWindow: true }],
    ['cloaked', { cloaked: true }],
    ['untitled (a helper window)', { title: '' }],
    ["of a program it can't read (run as admin)", { exe: null }],
    ["the PC app's own", { ours: true }],
  ] as const)('skips a window that is %s', (_why, change) => {
    const skipped = { ...ordinary, hwnd: 5, ...change };
    expect(appWindow([skipped, { ...ordinary, hwnd: 6 }], DISCORD)).toBe(6);
    expect(appWindow([skipped], DISCORD)).toBeUndefined();
  });
});

describe('sameProgram', () => {
  it('is false for another file in the same folder, or another folder', () => {
    expect(
      sameProgram(DISCORD, DISCORD.replace('Discord.exe', 'Update.exe')),
    ).toBe(false);
    expect(sameProgram(NOTEPAD, 'C:\\Windows\\System32\\notepad.exe')).toBe(
      false,
    );
  });
});

describe('currentCopy', () => {
  const OLD = 'C:\\Discord\\app-1.0.9268\\Discord.exe';

  it('keeps a path that is there', () => {
    expect(
      currentCopy(
        OLD,
        () => [],
        () => true,
      ),
    ).toBe(OLD);
  });

  it("finds the newest version's copy after an update", () => {
    const there = new Set([
      'C:\\Discord\\app-1.0.9270\\Discord.exe',
      'C:\\Discord\\app-1.0.10\\Discord.exe',
    ]);
    const folders = ['packages', 'app-1.0.9270', 'app-1.0.10'];
    expect(
      currentCopy(
        OLD,
        (folder) => (folder === 'C:\\Discord' ? folders : []),
        (file) => there.has(file),
      ),
    ).toBe('C:\\Discord\\app-1.0.9270\\Discord.exe');
  });

  it('gives the path back when there is no copy, or no version in it', () => {
    expect(
      currentCopy(
        OLD,
        () => ['app-1.0.9270'],
        () => false,
      ),
    ).toBe(OLD);
    expect(
      currentCopy(
        NOTEPAD,
        () => [],
        () => false,
      ),
    ).toBe(NOTEPAD);
  });
});

describe('openPrograms', () => {
  it('lists each open program once, by its front-most window, front first', () => {
    const windows = [
      { ...ordinary, hwnd: 2, exe: NOTEPAD, title: 'notes.txt - Notepad' },
      { ...ordinary, hwnd: 3, title: 'Discord | #general' },
      { ...ordinary, hwnd: 4, exe: NOTEPAD, title: 'todo.txt - Notepad' },
    ];
    expect(openPrograms(windows)).toEqual([
      { exe: NOTEPAD, name: 'notepad', title: 'notes.txt - Notepad' },
      { exe: DISCORD, name: 'Discord', title: 'Discord | #general' },
    ]);
  });

  it('leaves out Store apps, whose windows all share one host program', () => {
    const store = {
      ...ordinary,
      exe: 'C:\\Windows\\System32\\ApplicationFrameHost.exe',
      title: 'Calculator',
    };
    expect(openPrograms([store])).toEqual([]);
  });

  it("leaves out the PC app's own windows and ones it couldn't bring forward", () => {
    const windows = [
      { ...ordinary, hwnd: 2, ours: true },
      { ...ordinary, hwnd: 3, visible: false },
    ];
    expect(openPrograms(windows)).toEqual([]);
  });
});

describe('focusedProgram', () => {
  it("gives the window in front and its program's name", () => {
    const windows = [
      { ...ordinary, hwnd: 2, exe: NOTEPAD },
      { ...ordinary, hwnd: 3 },
    ];
    expect(focusedProgram(windows, 3)).toEqual({ hwnd: 3, name: 'Discord' });
  });

  it('gives nothing for the desktop, the taskbar or a fixed-size window', () => {
    // The desktop (Progman) has a title and a program, but no maximize
    // button.
    const desktop = {
      ...ordinary,
      maximizable: false,
      exe: 'C:\\Windows\\explorer.exe',
      title: 'Program Manager',
    };
    expect(focusedProgram([desktop], 1)).toBeUndefined();
  });

  it("gives nothing for the PC app's own windows, or with none in front", () => {
    expect(focusedProgram([{ ...ordinary, ours: true }], 1)).toBeUndefined();
    expect(focusedProgram([ordinary], 0)).toBeUndefined();
  });
});

describe('programWindowInFront', () => {
  it('gives a window with no maximize button too (VLC full screen), saying so', () => {
    const vlc = { ...ordinary, maximizable: false, exe: 'C:\\VLC\\vlc.exe' };
    expect(programWindowInFront([vlc], 1)).toEqual({
      hwnd: 1,
      name: 'vlc',
      maximizable: false,
    });
  });

  it("gives nothing for the PC app's own windows, or with none in front", () => {
    expect(
      programWindowInFront([{ ...ordinary, ours: true }], 1),
    ).toBeUndefined();
    expect(programWindowInFront([ordinary], 0)).toBeUndefined();
  });
});

describe('frontOnLg', () => {
  const LG = { x: 2560, y: 0, width: 5120, height: 2160 };
  const onLg = {
    ...ordinary,
    rect: { x: 3000, y: 100, width: 800, height: 600 },
  };

  it('gives the front-most program window on the LG, not minimized', () => {
    const windows = [
      { ...ordinary, hwnd: 2 },
      { ...onLg, hwnd: 3, minimized: true },
      { ...onLg, hwnd: 4, ours: true },
      { ...onLg, hwnd: 5 },
      { ...onLg, hwnd: 6 },
    ];
    expect(frontOnLg(windows, LG)).toBe(5);
    expect(frontOnLg([{ ...ordinary }], LG)).toBeUndefined();
  });
});

describe('windowsToMinimize', () => {
  // The LG, right of a 2560-wide monitor.
  const LG = { x: 2560, y: 0, width: 5120, height: 2160 };
  const onLg = {
    ...ordinary,
    rect: { x: 3000, y: 100, width: 800, height: 600 },
  };

  it("gives the programs' windows on the LG, front first", () => {
    const windows = [
      { ...onLg, hwnd: 2 },
      { ...ordinary, hwnd: 3 },
      { ...onLg, hwnd: 4 },
    ];
    expect(windowsToMinimize(windows, LG)).toEqual([2, 4]);
  });

  it('counts a maximized window by its middle, past the edges', () => {
    const maximized = {
      ...ordinary,
      rect: { x: 2552, y: -8, width: 5136, height: 2128 },
    };
    expect(windowsToMinimize([maximized], LG)).toEqual([1]);
  });

  it.each([
    ['minimized already', { minimized: true }],
    ['without a minimize button (the desktop)', { minimizable: false }],
    ['a dialog', { owned: true }],
    ['hidden', { visible: false }],
    ["the PC app's own", { ours: true }],
  ] as const)('leaves a window that is %s', (_why, change) => {
    expect(windowsToMinimize([{ ...onLg, ...change }], LG)).toEqual([]);
  });
});

describe('chromeBrowserWindow', () => {
  const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  it("finds Chrome's front-most browser window, not a web app's", () => {
    const windows = [
      { ...ordinary, hwnd: 2 },
      { ...ordinary, hwnd: 3, exe: CHROME, title: 'Spotify' },
      { ...ordinary, hwnd: 4, exe: CHROME, title: 'Inbox - Google Chrome' },
      { ...ordinary, hwnd: 5, exe: CHROME, title: 'News - Google Chrome' },
    ];
    expect(chromeBrowserWindow(windows)?.hwnd).toBe(4);
    expect(chromeBrowserWindow(windows.slice(0, 2))).toBeUndefined();
  });
});
