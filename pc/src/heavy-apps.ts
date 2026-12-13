// The heaviest apps on the PC (part of Iris core; the user's ask,
// 2026-12-05), for the phone's Resources row: every program whose processes
// together hold more than 1 GB of RAM or more than 500 MB of the graphics
// card's memory, one line for each program (as Task Manager's Apps view
// adds them up), which the user can close from the phone.
//
// Parts of Windows itself are left out (the user's choice: force-closing
// one can freeze the PC), and so is anything Windows names no program for,
// and Iris itself.
import path from 'node:path';
import type { HeavyAppInfo } from './contract';
import type { ProcessInfo } from './windows-port';

// The limits past which an app is listed, in MiB.
const RAM_LIMIT_MIB = 1024;
const GPU_LIMIT_MIB = 500;

/** A program running, with its processes. */
export interface RunningApp {
  /** Its program's full path, in small letters: what the phone names it by. */
  id: string;
  /** Its program's file name, without `.exe`. */
  name: string;
  processes: ProcessInfo[];
}

// Windows' own folder, in small letters, with its `\`.
const windowsFolder = () =>
  `${(process.env.SystemRoot ?? 'C:\\Windows').toLowerCase()}\\`;

// Programs other apps run parts of themselves in, by file name: Microsoft's
// web view, which apps draw their windows with (55 processes of it for five
// apps on the user's PC, 2026-12-05). Such a process is counted as its
// app's, not as a program of its own: closing "msedgewebview2" would blank
// every app using it.
const HELPERS = new Set(['msedgewebview2.exe']);
const isHelper = (each: ProcessInfo) =>
  each.path !== undefined &&
  HELPERS.has(path.win32.basename(each.path).toLowerCase());

/**
 * The programs running that the user may close, each with its processes:
 * not a part of Windows (anything under its folder), not one Windows names
 * no program for, and not Iris itself (the program this code runs in). A
 * helper's process (a web view) goes with the app that started it.
 */
export const runningApps = (
  processes: readonly ProcessInfo[],
): RunningApp[] => {
  const own = process.execPath.toLowerCase();
  const byId = new Map(processes.map((each) => [each.id, each]));
  // The process a helper's belongs to: the first above it (what started
  // it, and what started that) that isn't a helper's too. One whose app has
  // gone stays its own. (A parent began before its child: one that didn't
  // has an earlier owner's id, as Windows reuses them.)
  const ownerOf = (each: ProcessInfo) => {
    let current = each;
    const seen = new Set([each.id]);
    while (isHelper(current)) {
      const parent = byId.get(current.parentId);
      if (!parent || seen.has(parent.id) || parent.created > current.created) {
        return each;
      }
      seen.add(parent.id);
      current = parent;
    }
    return current;
  };
  const apps = new Map<string, RunningApp>();
  for (const each of processes) {
    const owner = ownerOf(each);
    const id = owner.path?.toLowerCase();
    if (!id || id.startsWith(windowsFolder()) || id === own) {
      continue;
    }
    const app = apps.get(id) ?? {
      id,
      name: path.win32.basename(owner.path!, '.exe'),
      processes: [],
    };
    app.processes.push(each);
    apps.set(id, app);
  }
  return [...apps.values()];
};

/**
 * The heavy apps among `processes`, the heaviest first. `gpuByProcess` is
 * the graphics card's memory each process holds (MiB, by process id); one
 * said to hold more than the card has (`gpuTotalMiB`) isn't counted, as
 * Windows' reading is nonsense at times. `nameOf` gives a better name for a
 * process when it has one (an engine's, from the stack file).
 */
export const heavyApps = (
  processes: readonly ProcessInfo[],
  gpuByProcess: ReadonlyMap<number, number>,
  gpuTotalMiB: number | undefined,
  nameOf: (process: ProcessInfo) => string | undefined = () => undefined,
): HeavyAppInfo[] =>
  runningApps(processes)
    .map((app) => {
      // `reduce`: adds up one number from each process.
      const ramMiB = app.processes.reduce(
        (sum, each) => sum + (each.memoryMiB ?? 0),
        0,
      );
      const gpuMiB = app.processes.reduce((sum, each) => {
        const held = gpuByProcess.get(each.id) ?? 0;
        return gpuTotalMiB !== undefined && held > gpuTotalMiB
          ? sum
          : sum + held;
      }, 0);
      // `map` then `find`: the first of its processes that has a better
      // name gives it.
      const better = app.processes.map(nameOf).find((name) => name);
      return {
        id: app.id,
        name: better ?? app.name,
        ramMiB,
        ...(gpuMiB > 0 && { gpuMiB }),
        // Chrome's line offers OneTab (one-tab.ts).
        ...(path.win32.basename(app.id) === 'chrome.exe' && {
          oneTab: true as const,
        }),
      };
    })
    .filter(
      ({ ramMiB, gpuMiB }) =>
        ramMiB > RAM_LIMIT_MIB || (gpuMiB ?? 0) > GPU_LIMIT_MIB,
    )
    .toSorted(
      (a, b) => b.ramMiB + (b.gpuMiB ?? 0) - (a.ramMiB + (a.gpuMiB ?? 0)),
    );
