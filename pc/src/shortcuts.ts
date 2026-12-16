// The shortcuts (part of Iris core): each shortcut's state, worked out from
// what runs on the PC, a file, or a check command; and the taps the phone
// app sends, carried out through the Windows port. Iris core owns the
// settings and the process list and hands them in; this owns only what the
// taps have started and how they came out.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  LG_MODES,
  SHORTCUT_BUSY,
  WRONG_FOR_SHORTCUT,
  type ErrorMessage,
  type LgMode,
  type ShortcutDo,
  type ShortcutInfo,
  type ShortcutState,
} from './contract';
import type { ProcessList } from './process-list';
import { processesUnder, withWhatsBelow } from './running-rules';
import type {
  BuiltIn,
  BuiltInSwitch,
  Shortcut,
  ShortcutCheck,
} from './settings';
import type { ProcessInfo, WindowsPort } from './windows-port';

/**
 * An action built into the PC app (a shortcut's `builtIn`), as its shortcut
 * runs it.
 */
export interface BuiltInAction {
  /**
   * Does it, at once or (`whenIdle`) once nothing would be cut short;
   * resolves with what it did, in words.
   */
  run(whenIdle: boolean): Promise<{ ok: boolean; text: string }>;
  /** What it would cut short now, for the phone to ask about first. */
  askFirst(): string | undefined;
}

/**
 * A switch built into the PC app (a switch shortcut's `builtIn`), as its
 * shortcut turns it.
 */
export interface BuiltInSwitchPart {
  /** Whether it's on now; undefined if that can't be told. */
  isOn(): boolean | undefined;
  /** Turns it on or off; resolves whether it did, and why not if it didn't. */
  turn(on: boolean): Promise<{ ok: true } | { ok: false; text: string }>;
}

/** What the shortcuts need from the rest of Iris core. */
export interface ShortcutHelpers {
  windows: WindowsPort;
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
  /**
   * What's running on the PC: the latest list, reading it now (so a change
   * shows without waiting), and closing processes the way a project is
   * stopped.
   */
  processList: Pick<ProcessList, 'latest' | 'lookNow' | 'closeProcesses'>;
  /**
   * The built-in actions, by the name a shortcut gives (`builtIn`).
   * `Record<A, B>`: an object with a `B` for every name in `A`.
   */
  builtIns: Record<BuiltIn, BuiltInAction>;
  /** The built-in switches, by the name a shortcut gives (`builtIn`). */
  builtInSwitches: Record<BuiltInSwitch, BuiltInSwitchPart>;
  /** The full path of a shortcut's log file in the data folder. */
  logFile(shortcutId: string): string;
  /** The same as the user sees it: where it is in the data folder. */
  logName(shortcutId: string): string;
}

export interface ShortcutTimings {
  /** How long an app may take to be seen running after Open. */
  openWindowMs: number;
  /** How often the check commands run. */
  checkMs: number;
  /** How long a check command may take before it counts as unknown. */
  checkTimeoutMs: number;
  /** How often a starting app's health address is asked. */
  healthMs: number;
}

// How long a health address may take to answer: it's on this PC, so one
// slower than this is still loading.
const HEALTH_TIMEOUT_MS = 2000;

// Whether a health address answers, with a success, in time.
const answers = async (url: string) => {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    // The answer's body isn't read: let it go, or its connection stays
    // held and each later ask opens another.
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
};

export interface Shortcuts {
  /** Each shortcut as the phone app sees it, from the latest process list. */
  infos(shortcuts: readonly Shortcut[]): ShortcutInfo[];
  /**
   * Carries out a tap: starts what it asks for, or says why not. Asking for
   * what already is changes nothing. The shortcut shows busy until done.
   */
  tap(shortcut: Shortcut, what: ShortcutDo): ErrorMessage | undefined;
  /**
   * Closes an app as a tap on Close does (busy meanwhile), resolving once
   * it's done: by its close command, or the way a project is stopped.
   */
  closeApp(shortcut: Shortcut & { kind: 'app' }): Promise<void>;
  /**
   * A shortcut's icon as a PNG (`ICON_SIZE` pixels square), or undefined if
   * it has none or it can't be read: the one whose tag is `tag` (a switch
   * with `iconOn` has two), else the one it shows now.
   */
  icon(shortcut: Shortcut, tag?: string): Promise<Buffer | undefined>;
  /** Runs the check commands now, then every `checkMs` until closed. */
  watch(shortcuts: () => readonly Shortcut[]): void;
  close(): void;
}

// What a tap may ask of each kind.
const FITS: Record<Shortcut['kind'], readonly ShortcutDo[]> = {
  switch: ['on', 'off'],
  app: ['open', 'close'],
  action: ['run', 'runWhenIdle'],
};

// The processes a check or an app names: under its folder pattern (as the
// running rules match) and/or with a command line its pattern matches.
const matching = (
  { processes, commandLine }: { processes?: string; commandLine?: string },
  list: readonly ProcessInfo[],
) => {
  const under =
    processes === undefined ? list : processesUnder(processes, list);
  if (commandLine === undefined) {
    return under;
  }
  const pattern = new RegExp(commandLine, 'i');
  return under.filter((process) => pattern.test(process.commandLine ?? ''));
};

// The last line a command printed (its log's last line with text), for an
// action's outcome; undefined if it printed nothing or the log can't be read.
const lastLine = (logFile: string) => {
  try {
    const lines = fs
      .readFileSync(logFile, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '');
    return lines.at(-1)?.slice(0, 200);
  } catch {
    return undefined;
  }
};

// A switch's warning: the first line with text of its `warning` file (a
// full path, or one in its folder), at most 200 characters; undefined if
// the file isn't there or has no text.
const warningIn = (file: string, folder: string) => {
  try {
    const text = fs.readFileSync(path.resolve(folder, file), 'utf8');
    const line = text
      .split(/\r?\n/)
      .map((each) => each.trim())
      .find((each) => each !== '');
    return line?.slice(0, 200);
  } catch {
    return undefined;
  }
};

// How big an icon is made: the phone shows it at about 48 dp, which is
// 144 pixels on the S24+ (3 pixels to a dp), so 256 stays sharp.
const ICON_SIZE = 256;

// The file and icon number a shortcut's `icon` names: `<file>,<number>`
// as Windows' own shortcuts write it, or just the file (its first icon).
const iconSource = (icon: string) => {
  const numbered = /^(.*),\s*(-?\d+)$/.exec(icon);
  return numbered
    ? { file: numbered[1]!.trim(), index: Number(numbered[2]) }
    : { file: icon.trim(), index: 0 };
};

// A tag for an icon as its file is now (its path, size and when it last
// changed), which changes when the file does; undefined if there's no file.
const iconTag = (icon: string) => {
  const { file, index } = iconSource(icon);
  try {
    const stats = fs.statSync(file);
    return createHash('sha1')
      .update(`${file}|${index}|${stats.size}|${stats.mtimeMs}`)
      .digest('hex')
      .slice(0, 12);
  } catch {
    return undefined;
  }
};

// An icon as a PNG: a .png file as it is; anything else through the
// Windows port.
const iconFrom = async (icon: string, windows: WindowsPort) => {
  const { file, index } = iconSource(icon);
  if (/\.png$/i.test(file)) {
    try {
      return await fs.promises.readFile(file);
    } catch {
      return undefined;
    }
  }
  return windows.iconPng(file, index, ICON_SIZE);
};

export const createShortcuts = (
  helpers: ShortcutHelpers,
  { openWindowMs, checkMs, checkTimeoutMs, healthMs }: ShortcutTimings,
): Shortcuts => {
  const { windows, publish, processList, logFile, logName } = helpers;
  // `latest: processes`: the process list's `latest`, under the name
  // `processes` here.
  const { lookNow, latest: processes } = processList;
  // The shortcuts a tap is still busy with.
  const busy = new Set<string>();
  // The apps opened and not yet seen running: when Open was tapped.
  const opening = new Map<string, number>();
  // What each shortcut's last tap came to, when worth saying.
  const outcomes = new Map<string, NonNullable<ShortcutInfo['outcome']>>();
  // What each check command last said: on, off, or unknown (undefined).
  const checked = new Map<string, boolean | undefined>();
  // The icons made, as PNGs, by their tags.
  const icons = new Map<string, Promise<Buffer | undefined>>();
  // The apps whose health address has answered since they were last seen
  // running: running and not here, an app with one is starting.
  const healthy = new Set<string>();
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let healthTimer: NodeJS.Timeout | undefined;

  const say = (shortcutId: string, ok: boolean, text: string) =>
    outcomes.set(shortcutId, { ok, text });
  const seeLog = (shortcutId: string) =>
    `What it printed is in ${logName(shortcutId)} in the PC app's data folder.`;

  // Whether a switch is on now, by its check; undefined if it can't tell.
  const isOn = (id: string, check: ShortcutCheck) => {
    if ('file' in check) {
      return fs.existsSync(check.file);
    }
    if ('command' in check) {
      return checked.get(id);
    }
    return matching(check, processes()).length > 0;
  };

  // Whether a switch is on now, built in or by its check, busy or not
  // (false for the other kinds); undefined if it can't tell.
  const switchOn = (shortcut: Shortcut) => {
    if (shortcut.kind !== 'switch') {
      return false;
    }
    return 'builtIn' in shortcut
      ? helpers.builtInSwitches[shortcut.builtIn].isOn()
      : isOn(shortcut.id, shortcut.isOn);
  };

  // The icon a shortcut shows now: a switch's `iconOn` while it's on.
  const iconNow = (shortcut: Shortcut) =>
    shortcut.iconOn !== undefined && switchOn(shortcut) === true
      ? shortcut.iconOn
      : shortcut.icon;

  // Runs one switch's check command and keeps what it says.
  const runCheck = async (shortcut: Shortcut) => {
    if (
      shortcut.kind !== 'switch' ||
      !('isOn' in shortcut) ||
      !('command' in shortcut.isOn)
    ) {
      return;
    }
    const code = await windows.runCheck(
      shortcut.isOn.command,
      shortcut.folder,
      checkTimeoutMs,
    );
    checked.set(shortcut.id, code === null ? undefined : code === 0);
  };

  const stateOf = (shortcut: Shortcut): ShortcutState => {
    if (busy.has(shortcut.id)) {
      return 'busy';
    }
    switch (shortcut.kind) {
      case 'switch': {
        const on = switchOn(shortcut);
        return on === undefined ? 'unknown' : on ? 'on' : 'off';
      }
      case 'app': {
        const running = matching(shortcut, processes()).length > 0;
        if (!running) {
          healthy.delete(shortcut.id);
        }
        const up =
          shortcut.health === undefined || healthy.has(shortcut.id)
            ? 'on'
            : 'starting';
        const since = opening.get(shortcut.id);
        if (since === undefined) {
          return running ? up : 'off';
        }
        if (running) {
          opening.delete(shortcut.id);
          return up;
        }
        if (Date.now() - since > openWindowMs) {
          opening.delete(shortcut.id);
          say(
            shortcut.id,
            false,
            `${shortcut.name} wasn't seen running within ${Math.round(openWindowMs / 1000)} seconds. ${seeLog(shortcut.id)}`,
          );
          return 'off';
        }
        return 'busy';
      }
      case 'action':
        return 'off';
    }
  };

  // Runs `command` for a tap on `shortcut`, busy until it ends, then
  // `after(code)` (what came of it); a command that can't be started at all
  // is said at once.
  const runForTap = (
    shortcut: Shortcut,
    command: string,
    after: (code: number | null) => Promise<void> | void,
    before?: () => Promise<void>,
  ) => {
    busy.add(shortcut.id);
    // `void`: not waited for; the tap answers at once with the shortcut busy.
    void (async () => {
      try {
        await before?.();
        const started = await windows.startCommand(
          command,
          shortcut.folder,
          logFile(shortcut.id),
        );
        await after(await started.exited);
      } catch (error) {
        say(
          shortcut.id,
          false,
          `${shortcut.name} couldn't be started: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        busy.delete(shortcut.id);
        if (!closed) {
          publish();
        }
      }
    })();
  };

  // Sets the LG to `mode` before a switch's off command, if it isn't there
  // already. If Windows refuses, the command still runs; the outcome says
  // why the resolution stayed.
  const setLgModeFirst = async (shortcut: Shortcut, mode: LgMode) => {
    const { width, height, refreshRate } = LG_MODES[mode];
    const lg = windows.lgBounds();
    if (!lg || (lg.width === width && lg.height === height)) {
      return;
    }
    const problem = await windows.setLgResolution(width, height, refreshRate);
    if (problem) {
      say(shortcut.id, false, `The LG's resolution wasn't changed: ${problem}`);
    }
  };

  // The outcome of a command that ended with `code`, if it didn't work.
  const failedIf = (shortcut: Shortcut, code: number | null) => {
    if (code !== 0) {
      say(
        shortcut.id,
        false,
        `${shortcut.name} didn't work (${code === null ? 'it was ended' : `exit code ${code}`}). ${seeLog(shortcut.id)}`,
      );
    }
  };

  // Does a built-in's `work` for a tap on `shortcut`, busy until it's done,
  // keeping what it came to when that's said.
  const runBuiltIn = (
    shortcut: Shortcut,
    work: () => Promise<{ ok: boolean; text?: string }>,
  ) => {
    busy.add(shortcut.id);
    void work()
      .then(({ ok, text }) => {
        if (text !== undefined) {
          say(shortcut.id, ok, text);
        }
      })
      .catch((error: unknown) =>
        say(
          shortcut.id,
          false,
          `${shortcut.name} didn't work: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      .finally(() => {
        busy.delete(shortcut.id);
        if (!closed) {
          publish();
        }
      });
  };

  const tap = (
    shortcut: Shortcut,
    what: ShortcutDo,
  ): ErrorMessage | undefined => {
    if (!FITS[shortcut.kind].includes(what)) {
      return WRONG_FOR_SHORTCUT;
    }
    const now = stateOf(shortcut);
    if (now === 'busy') {
      return SHORTCUT_BUSY;
    }
    if (
      ((now === 'on' || now === 'starting') &&
        (what === 'on' || what === 'open')) ||
      (now === 'off' && (what === 'off' || what === 'close'))
    ) {
      return undefined;
    }
    outcomes.delete(shortcut.id);
    switch (shortcut.kind) {
      case 'switch':
        if ('builtIn' in shortcut) {
          const part = helpers.builtInSwitches[shortcut.builtIn];
          runBuiltIn(shortcut, () => part.turn(what === 'on'));
          break;
        }
        runForTap(
          shortcut,
          what === 'on' ? shortcut.on : shortcut.off,
          async (code) => {
            failedIf(shortcut, code);
            // Its state as it is now, before it stops showing busy.
            await Promise.all([runCheck(shortcut), lookNow()]);
          },
          what === 'off' && shortcut.lgModeBeforeOff
            ? () => setLgModeFirst(shortcut, shortcut.lgModeBeforeOff!)
            : undefined,
        );
        break;
      case 'app':
        if (what === 'open') {
          // Busy until it's seen running (stateOf), not until its command
          // ends: an app's open command is often a launcher that ends at once.
          opening.set(shortcut.id, Date.now());
          void windows
            .startCommand(shortcut.open, shortcut.folder, logFile(shortcut.id))
            .then(async (started) => {
              const code = await started.exited;
              if (code !== 0 && opening.has(shortcut.id)) {
                opening.delete(shortcut.id);
                failedIf(shortcut, code);
                publish();
              }
            })
            .catch((error: unknown) => {
              opening.delete(shortcut.id);
              say(
                shortcut.id,
                false,
                `${shortcut.name} couldn't be opened: ${error instanceof Error ? error.message : String(error)}`,
              );
              publish();
            });
        } else {
          void closeApp(shortcut);
        }
        break;
      case 'action':
        if ('builtIn' in shortcut) {
          const action = helpers.builtIns[shortcut.builtIn];
          runBuiltIn(shortcut, () => action.run(what === 'runWhenIdle'));
        } else if (what === 'runWhenIdle') {
          return WRONG_FOR_SHORTCUT;
        } else {
          runForTap(shortcut, shortcut.run, (code) => {
            if (code === 0) {
              say(shortcut.id, true, lastLine(logFile(shortcut.id)) ?? 'Done.');
            } else {
              failedIf(shortcut, code);
            }
          });
        }
        break;
    }
    publish();
    return undefined;
  };

  const closeApp = (shortcut: Shortcut & { kind: 'app' }) => {
    busy.add(shortcut.id);
    publish();
    const closing =
      shortcut.close !== undefined
        ? windows
            .startCommand(shortcut.close, shortcut.folder, logFile(shortcut.id))
            .then(async (started) => {
              failedIf(shortcut, await started.exited);
              await lookNow();
            })
            .catch((error: unknown) => {
              say(
                shortcut.id,
                false,
                `${shortcut.name} couldn't be closed: ${error instanceof Error ? error.message : String(error)}`,
              );
            })
        : processList.closeProcesses(shortcut.name, (list) =>
            withWhatsBelow(
              matching(shortcut, list).map(({ id }) => id),
              list,
            ),
          );
    return closing.finally(() => {
      busy.delete(shortcut.id);
      if (!closed) {
        publish();
      }
    });
  };

  return {
    infos: (shortcuts) =>
      shortcuts.map((shortcut) => {
        // The state first: working it out can give an outcome (an app not
        // seen running in time).
        const state = stateOf(shortcut);
        const outcome = outcomes.get(shortcut.id);
        const shown = iconNow(shortcut);
        const icon = shown && iconTag(shown);
        // Only a switch can have a warning file, and it counts only while on.
        const warningFile =
          shortcut.kind === 'switch' && 'warning' in shortcut
            ? shortcut.warning
            : undefined;
        const warns = warningFile !== undefined;
        const warning =
          warns && state === 'on'
            ? warningIn(warningFile, shortcut.folder)
            : undefined;
        const askFirst =
          shortcut.kind === 'action' &&
          'builtIn' in shortcut &&
          state !== 'busy'
            ? helpers.builtIns[shortcut.builtIn].askFirst()
            : undefined;
        return {
          id: shortcut.id,
          name: shortcut.name,
          kind: shortcut.kind,
          state,
          ...(icon && { icon }),
          ...(outcome && { outcome }),
          ...(warns && { canWarn: true as const }),
          ...(warning && { warning }),
          ...(shortcut.phoneApp && { phoneApp: shortcut.phoneApp }),
          ...(shortcut.onPicturePage && { onPicturePage: true as const }),
          ...(askFirst && { askFirst }),
        };
      }),
    tap,
    closeApp,
    icon: (shortcut, asked) => {
      // The one asked for by its tag, if it's one of the shortcut's: the
      // switch may have turned since the phone read the tag.
      const icon =
        [shortcut.icon, shortcut.iconOn].find(
          (each) => each !== undefined && asked && iconTag(each) === asked,
        ) ?? iconNow(shortcut);
      const tag = icon && iconTag(icon);
      if (!icon || !tag) {
        return Promise.resolve(undefined);
      }
      // Made once for each version of the file, and kept; one that couldn't
      // be made is tried again next time.
      let png = icons.get(tag);
      if (!png) {
        png = iconFrom(icon, windows);
        icons.set(tag, png);
        void png.then((made) => {
          if (!made) icons.delete(tag);
        });
      }
      return png;
    },
    watch: (shortcuts) => {
      // Runs every check command (one after another), shows what they
      // said, then waits `checkMs` and does it again, until closed.
      const round = async () => {
        for (const shortcut of shortcuts()) {
          if (closed) return;
          if (!busy.has(shortcut.id)) {
            await runCheck(shortcut);
          }
        }
        if (!closed) {
          publish();
          timer = setTimeout(() => void round(), checkMs);
        }
      };
      void round();
      // Asks each starting app's health address every `healthMs`, so it
      // shows running soon after it's ready.
      const askHealth = async () => {
        const starting = shortcuts().filter(
          (shortcut) => stateOf(shortcut) === 'starting',
        );
        const answered = await Promise.all(
          starting.map((shortcut) =>
            shortcut.kind === 'app' && shortcut.health
              ? answers(shortcut.health)
              : false,
          ),
        );
        if (closed) return;
        starting.forEach((shortcut, at) => {
          if (answered[at]) healthy.add(shortcut.id);
        });
        if (answered.some(Boolean)) publish();
        healthTimer = setTimeout(() => void askHealth(), healthMs);
      };
      void askHealth();
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(healthTimer);
    },
  };
};
