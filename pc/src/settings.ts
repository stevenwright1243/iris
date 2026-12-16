// What the PC app's settings hold, read from and saved to `settings.json` in
// the data folder (app-data.ts does the safe reading and writing). Later
// tickets add the spec's other settings (start at sign-in),
// each read the same way, and each named in the data folder's ABOUT.md (in
// app-data.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readSaved,
  readSavedIfWhole,
  saveChanges,
  writeSaved,
  type Saved,
} from './app-data';
import {
  DICTATION_STYLES,
  notAList,
  QUADRANTS,
  SAVE_FAILED,
  SETTINGS_BUSY,
  type DictationStyle,
  type ErrorMessage,
  type LgMode,
  type Quadrant,
  type WatchedVideo,
  type WebAddressInfo,
} from './contract';
import type { VoiceChannelSeen } from './discord';
import type { DisplayMode } from './windows-port';
import { webAddress } from './apps/chrome/web-address';

/** One of the user's projects: a folder and the command that starts it. */
export interface Project {
  /** Made when the project is added; renaming it keeps it the same project. */
  id: string;
  name: string;
  folder: string;
  command: string;
  /** Where it comes in the list, lowest first. */
  order: number;
  /** The page it serves, for the phone's Open button; none if not given. */
  webAddress?: string;
  /**
   * A guest page (ADR 0005, mobile novels): the phone shows the project as
   * a row of its own and opens its page inside Iris rather than in Chrome.
   * Set by hand in settings.json; only when true.
   */
  guestPage?: true;
}

/**
 * How Iris tells whether a switch is on: a file exists (`file`); a process
 * is running (`processes`: under that folder, as the running rules match,
 * where `*` in the path stands for any part of one folder's name; and/or
 * `commandLine`: a pattern its command line matches, a regular expression,
 * ignoring case); or a check command exits with 0 (`command`, run in the
 * shortcut's folder every few seconds).
 */
export type ShortcutCheck =
  | { file: string }
  | { processes?: string; commandLine?: string }
  | { command: string };

/** What every shortcut has, whatever its kind. */
interface ShortcutBase {
  /** Written by hand; tells the shortcut apart in commands and its log. */
  id: string;
  name: string;
  /** Where its commands run. */
  folder: string;
  /** Its icon: an `.ico`, `.exe` or `.dll` (`,<index>` picks one), or `.png`. */
  icon?: string;
  /**
   * The Android app that goes with it on the phone, by package name (e.g.
   * AudioRelay's for Voice): what tapping its warning notification opens.
   */
  phoneApp?: string;
  /**
   * Shown on the phone's Picture page (under the LG's resolution button)
   * instead of in the shortcut grid, e.g. Voice. Only when true.
   */
  onPicturePage?: true;
  /**
   * A switch's icon while it's on, in place of `icon` (the monitor switch's
   * shows the HP in front while the HP is active).
   */
  iconOn?: string;
}

/**
 * One of the user's shortcuts, by kind (`&`: the base's fields as well).
 * A switch runs `on` or `off` and is on while `isOn` says so; while it's on
 * and its `warning` file is there (a full path, or one in its folder), the
 * file's first line is a warning for the phone (Voice's watcher writes one
 * when the phone's mic has been disconnected a while). An app runs
 * `open`, is running while a process is under `processes` (its folder unless
 * given), and is closed by `close` if given, otherwise the way a project is
 * stopped; an action runs `run`, or does what's built in (`builtIn`).
 */
export type Shortcut = ShortcutBase &
  (
    | {
        kind: 'switch';
        on: string;
        off: string;
        isOn: ShortcutCheck;
        warning?: string;
        /**
         * The LG's resolution to set (if it isn't at it already) before
         * the `off` command runs: the LG monitor's switch sets 5K2K before
         * turning the monitor off (the user's ask, 2026-12-03).
         */
        lgModeBeforeOff?: LgMode;
      }
    | {
        kind: 'app';
        open: string;
        close?: string;
        processes: string;
        /**
         * An address that answers once it's ready (the stack file's
         * `health`): until then, running shows as starting.
         */
        health?: string;
      }
    // Built into the PC app rather than commands: the monitor switch, on
    // while the HP is the active monitor (the user's ask, 2026-12-16).
    | { kind: 'switch'; builtIn: BuiltInSwitch }
    | { kind: 'action'; run: string }
    // Built into the PC app rather than a command: Stop AI stops every AI
    // engine in the stack file (the user's ask, 2026-12-05).
    | { kind: 'action'; builtIn: BuiltIn }
  );

/** The actions built into the PC app, by the name a shortcut gives. */
export type BuiltIn = 'stopAi';

/** The switches built into the PC app, by the name a shortcut gives. */
export type BuiltInSwitch = 'monitorSwitch';

/**
 * A place in the shortcut list given to an entry of the AI stack file: the
 * list says `{ "stack": "<the entry's id>" }`, and the stack file says the
 * rest (its name, how it starts and stops, its icon). The grid shows only
 * what the list names (the user's rule, 2026-12-05): nothing from the stack
 * file appears by itself. `at`: how many of the list's own shortcuts come
 * before it.
 */
export interface StackPlace {
  id: string;
  at: number;
}

/** The one device let in: the user's phone, as Tailscale names it. */
export interface AllowedPhone {
  /** Tailscale's stable device id. */
  id: string;
  name: string;
}

export interface Settings {
  // The projects, in no particular order in the file (`order` sorts them).
  projects: Project[];
  // The phone; until one is set, every device is refused.
  allowedPhone: AllowedPhone | null;
  // The port the PC app listens on, on the PC's Tailscale address.
  port: number;
  // Where the project finder looks for projects to add.
  projectFolders: string[];
  // Folders the user hid from what the project finder offers (the phone's
  // Add project list shows them apart, to show again).
  hiddenFolders: string[];
  // The phone's shortcut buttons, in the file's order. Written by hand for
  // now: no command changes them.
  shortcuts: Shortcut[];
  // The entries of the AI stack file the same list names, each with its
  // place among the shortcuts above.
  stackShortcuts: StackPlace[];
  // Whether the thread watch is on: the PC app reads T3 Code's threads and
  // the phone is told when one finishes, fails or waits on the user. Turned
  // on and off from the phone.
  threadWatch: boolean;
  // T3 Code's own folder, where its command and its running server's
  // details are.
  t3Folder: string;
  // Each quadrant's app on the LG (null: none), picked on the phone's
  // Picture page; undefined while none has been saved, when they're copied
  // once from Hermit Purple's settings.
  quadrantApps?: QuadrantApps;
  // The web addresses the Picture page's panel opens in Chrome, in order;
  // undefined while none have been saved (then copied from Hermit Purple's).
  webAddresses?: WebAddressInfo[];
  // The last videos played in VLC, newest first (at most 20); undefined
  // while none have been saved (then copied from Hermit Purple's).
  watchHistory?: WatchedVideo[];
  // File Explorer's menu's folder shortcuts, in order; undefined while none
  // have been saved (Hermit Purple had none to copy).
  explorerFolders?: string[];
  // The voice channel Discord was last seen in (by the PC status, or as
  // Disconnect left it), which Reconnect joins; undefined before any.
  discordLastVoice?: VoiceChannelSeen;
  // The voice channels of servers Discord was seen in, one per server,
  // newest first (at most 5; calls aren't kept), which the Discord menu's
  // "Join a server" lists; undefined before any (then started from
  // `discordLastVoice`).
  discordRecentVoice?: VoiceChannelSeen[];
  // The torrents qBittorrent's menu's Pause stopped, each by its hash with
  // when (an ISO time), for its Resume; undefined before any.
  qbittorrentPaused?: PausedTorrent[];
  // The user's own words for dictation to get right, as they write them;
  // undefined before any.
  dictationWords?: string[];
  // How dictations are written: formal, casual or very casual.
  dictationStyle: DictationStyle;
  // Whether holding Ctrl+Win dictates on the PC itself; on unless turned
  // off (the tray's menu).
  pcDictation: boolean;
  // The HP, while it's the active monitor (the phone's monitor switch);
  // undefined while the LG is (or the file's entry can't be used).
  activeMonitor?: ActiveHp;
}

/**
 * The HP as the active monitor: what's needed to undo it, saved before
 * anything changes, so a PC app that stops midway can still put the HP back.
 */
export interface ActiveHp {
  monitor: 'hp';
  /** The HP's device name (e.g. `\\.\DISPLAY2`). */
  device: string;
  /** The HP's whole mode from before, put back as it was. */
  mode: DisplayMode;
}

// The active monitor as saved: the HP, if the entry is whole.
const readActiveHp = (saved: unknown): ActiveHp | undefined => {
  if (
    !isObject(saved) ||
    saved.monitor !== 'hp' ||
    !isText(saved.device) ||
    !isObject(saved.mode)
  ) {
    return undefined;
  }
  const { width, height, refreshRate, x, y, orientation } = saved.mode;
  if (
    ![width, height, refreshRate, x, y, orientation].every((number) =>
      Number.isInteger(number),
    )
  ) {
    return undefined;
  }
  // `as number`: each was checked to be a whole number just above.
  return {
    monitor: 'hp',
    device: saved.device,
    mode: {
      width: width as number,
      height: height as number,
      refreshRate: refreshRate as number,
      x: x as number,
      y: y as number,
      orientation: orientation as number,
    },
  };
};

/** A torrent Pause stopped: its hash, and when (an ISO time). */
export interface PausedTorrent {
  hash: string;
  pausedAt: string;
}

const readPaused = (saved: unknown): PausedTorrent | undefined =>
  isObject(saved) &&
  isText(saved.hash) &&
  typeof saved.pausedAt === 'string' &&
  !Number.isNaN(Date.parse(saved.pausedAt))
    ? { hash: saved.hash, pausedAt: saved.pausedAt }
    : undefined;

// A saved web address: an id, a name, and a plain http(s) address of a site.
const readWebAddress = (saved: unknown): WebAddressInfo | undefined =>
  isObject(saved) &&
  isText(saved.id) &&
  typeof saved.name === 'string' &&
  typeof saved.url === 'string' &&
  webAddress(saved.url) === saved.url
    ? { id: saved.id, name: saved.name, url: saved.url }
    : undefined;

// A video in the watch history: its file, VLC's name for it, and when (an
// ISO time that reads as a date).
const readWatched = (saved: unknown): WatchedVideo | undefined =>
  isObject(saved) &&
  isText(saved.file) &&
  typeof saved.name === 'string' &&
  typeof saved.watchedAt === 'string' &&
  !Number.isNaN(Date.parse(saved.watchedAt))
    ? { file: saved.file, name: saved.name, watchedAt: saved.watchedAt }
    : undefined;

// A saved voice channel, if it's whole.
const readVoiceChannel = (saved: unknown): VoiceChannelSeen | undefined =>
  isObject(saved) &&
  isText(saved.channel) &&
  typeof saved.server === 'string' &&
  isText(saved.link)
    ? { channel: saved.channel, server: saved.server, link: saved.link }
    : undefined;

// The entries of a saved list that `read` can use; undefined if it isn't a list.
const readList = <T>(saved: unknown, read: (entry: unknown) => T | undefined) =>
  Array.isArray(saved)
    ? saved.map(read).filter((entry) => entry !== undefined)
    : undefined;

/** A quadrant's app: a program, by its `.exe`, and its name. */
export interface QuadrantApp {
  name: string;
  exe: string;
}

/** Each quadrant's app, or null for none. */
export type QuadrantApps = Record<Quadrant, QuadrantApp | null>;

/** No quadrant with an app. */
export const NO_QUADRANT_APPS: QuadrantApps = {
  topLeft: null,
  topRight: null,
  bottomLeft: null,
  bottomRight: null,
};

// A quadrant's app as saved, or null if it isn't one.
const readQuadrantApp = (saved: unknown): QuadrantApp | null =>
  isObject(saved) && isText(saved.name) && isText(saved.exe)
    ? { name: saved.name, exe: saved.exe }
    : null;

/** The quadrants' apps as saved, or undefined if none are. */
const readQuadrantApps = (saved: unknown): QuadrantApps | undefined => {
  if (!isObject(saved)) {
    return undefined;
  }
  const apps = { ...NO_QUADRANT_APPS };
  for (const quadrant of QUADRANTS) {
    apps[quadrant] = readQuadrantApp(saved[quadrant]);
  }
  return apps;
};

// What a setting is when nothing (or nothing usable) has been saved.
export const DEFAULTS: Settings = {
  projectFolders: [],
  hiddenFolders: [],
  shortcuts: [],
  stackShortcuts: [],
  projects: [],
  allowedPhone: null,
  port: 4870,
  threadWatch: false,
  dictationStyle: 'formal',
  pcDictation: true,
  // `.t3` in the user's own folder, where T3 Code's installer puts it.
  t3Folder: path.join(os.homedir(), '.t3'),
};

const settingsFile = (folder: string) => path.join(folder, 'settings.json');

/**
 * Whether `value` is a web page's address: `http://` or `https://`, then
 * something, with no spaces. Nothing else (`file:`, `intent:`) is kept, as
 * the phone opens it.
 */
export const isWebAddress = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\/\S+$/i.test(value);

export const isObject = (value: unknown): value is Saved =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

// A project this version can use, or (as text) what's wrong with the entry.
// `order` falls back to its place in the file.
const readProject = (saved: unknown, index: number): Project | string => {
  if (!isObject(saved)) {
    return 'not a project';
  }
  // Pulls the seven fields out of the entry into variables of the same names.
  const { id, name, folder, command, order, webAddress, guestPage } = saved;
  if (!isText(id)) return 'no id';
  if (!isText(name)) return 'no name';
  if (!isText(folder)) return 'no folder';
  if (!isText(command)) return 'no command';
  return {
    id,
    name,
    folder,
    command,
    order: Number.isFinite(order) ? (order as number) : index,
    // Only a web page's address, so the phone never opens anything else.
    ...(isWebAddress(webAddress) && { webAddress }),
    // `as const`: the value is the literal `true`, as the type says.
    ...(guestPage === true && { guestPage: true as const }),
  };
};

// The project list as saved: the projects this version can use, where each
// is in the file (`places`: its entry's index, by id), and a line for each
// entry it can't use (which one, and why). Those stay in the file,
// untouched. Of two entries with the same id (a copy made by hand), the
// first is the project.
const readProjects = (saved: unknown) => {
  const projects: Project[] = [];
  const places = new Map<string, number>();
  const unusable: string[] = [];
  const entries: unknown[] = Array.isArray(saved) ? saved : [];
  entries.forEach((entry, index) => {
    const read = readProject(entry, index);
    const isCopy = typeof read !== 'string' && places.has(read.id);
    if (typeof read !== 'string' && !isCopy) {
      projects.push(read);
      places.set(read.id, index);
      return;
    }
    const problem = isCopy ? 'the same id as an earlier project' : read;
    const name =
      isObject(entry) && isText(entry.name) ? ` ("${entry.name}")` : '';
    unusable.push(`project ${index + 1}${name} can't be used: ${problem}`);
  });
  return { projects, places, unusable };
};

// How a switch's check reads, or (as text) what's wrong with it.
const readCheck = (saved: unknown): ShortcutCheck | string => {
  if (!isObject(saved)) {
    return 'no isOn (how Iris tells whether it is on)';
  }
  const { file, processes, commandLine, command } = saved;
  if (isText(file)) return { file };
  if (isText(command)) return { command };
  if (isText(commandLine)) {
    try {
      new RegExp(commandLine, 'i');
    } catch {
      return 'an isOn commandLine that is not a valid pattern';
    }
  }
  if (isText(processes) || isText(commandLine)) {
    return {
      ...(isText(processes) && { processes }),
      ...(isText(commandLine) && { commandLine }),
    };
  }
  return 'an isOn with none of file, processes, commandLine or command';
};

// A shortcut this version can use, or (as text) what's wrong with the entry.
const readShortcut = (saved: unknown): Shortcut | string => {
  if (!isObject(saved)) {
    return 'not a shortcut';
  }
  const { id, name, folder, icon, iconOn, phoneApp, onPicturePage, kind } =
    saved;
  if (!isText(id)) return 'no id';
  if (!isText(name)) return 'no name';
  if (!isText(folder)) return 'no folder';
  const base = {
    id,
    name,
    folder,
    ...(isText(icon) && { icon }),
    ...(isText(iconOn) && { iconOn }),
    ...(isText(phoneApp) && { phoneApp }),
    ...(onPicturePage === true && { onPicturePage: true as const }),
  };
  if (kind === 'switch' && saved.builtIn === 'monitorSwitch') {
    return { ...base, kind, builtIn: saved.builtIn };
  }
  if (kind === 'switch') {
    const { on, off, warning } = saved;
    if (!isText(on)) return 'no on command';
    if (!isText(off)) return 'no off command';
    const isOn = readCheck(saved.isOn);
    if (typeof isOn === 'string') return isOn;
    return {
      ...base,
      kind,
      on,
      off,
      isOn,
      ...(isText(warning) && { warning }),
      ...((saved.lgModeBeforeOff === '4k' ||
        saved.lgModeBeforeOff === '5k2k') && {
        lgModeBeforeOff: saved.lgModeBeforeOff,
      }),
    };
  }
  if (kind === 'app') {
    const { open, close, processes } = saved;
    if (!isText(open)) return 'no open command';
    return {
      ...base,
      kind,
      open,
      ...(isText(close) && { close }),
      processes: isText(processes) ? processes : folder,
    };
  }
  if (kind === 'action') {
    const { run, builtIn } = saved;
    if (builtIn === 'stopAi') return { ...base, kind, builtIn };
    if (!isText(run)) return 'no run command';
    return { ...base, kind, run };
  }
  return 'a kind other than switch, app or action';
};

// The shortcuts this version can use, the places the list gives to entries
// of the AI stack file (`{ "stack": "<id>" }`), and a line for each entry it
// can't use (which one, and why). Of two with the same id, the first is the
// shortcut.
const readShortcuts = (saved: unknown) => {
  const shortcuts: Shortcut[] = [];
  const fromStack: StackPlace[] = [];
  const unusable: string[] = [];
  const entries: unknown[] = Array.isArray(saved) ? saved : [];
  const taken = (id: string) =>
    shortcuts.some((each) => each.id === id) ||
    fromStack.some((each) => each.id === id);
  entries.forEach((entry, index) => {
    const again = 'the same id as an earlier shortcut';
    if (isObject(entry) && isText(entry.stack)) {
      if (taken(entry.stack)) {
        unusable.push(
          `shortcut ${index + 1} ("${entry.stack}") can't be used: ${again}`,
        );
      } else {
        fromStack.push({ id: entry.stack, at: shortcuts.length });
      }
      return;
    }
    const read = readShortcut(entry);
    const isCopy = typeof read !== 'string' && taken(read.id);
    if (typeof read !== 'string' && !isCopy) {
      shortcuts.push(read);
      return;
    }
    const problem = isCopy ? again : read;
    const name =
      isObject(entry) && isText(entry.name) ? ` ("${entry.name}")` : '';
    unusable.push(`shortcut ${index + 1}${name} can't be used: ${problem}`);
  });
  return { shortcuts, fromStack, unusable };
};

// The settings this version knows, each read over its default on its own: a
// missing setting (one a newer version added) or one of the wrong kind gets
// its default, and the rest keep their saved values. One broken project
// costs only that project.
const known = (saved: Saved): Settings => ({
  projects: readProjects(saved.projects).projects,
  allowedPhone:
    isObject(saved.allowedPhone) &&
    isText(saved.allowedPhone.id) &&
    typeof saved.allowedPhone.name === 'string'
      ? { id: saved.allowedPhone.id, name: saved.allowedPhone.name }
      : DEFAULTS.allowedPhone,
  port:
    Number.isInteger(saved.port) &&
    (saved.port as number) > 0 &&
    (saved.port as number) < 65536
      ? (saved.port as number)
      : DEFAULTS.port,
  // The entries that are text; anything else in the list is skipped.
  projectFolders: Array.isArray(saved.projectFolders)
    ? saved.projectFolders.filter(isText)
    : DEFAULTS.projectFolders,
  hiddenFolders: Array.isArray(saved.hiddenFolders)
    ? saved.hiddenFolders.filter(isText)
    : DEFAULTS.hiddenFolders,
  shortcuts: readShortcuts(saved.shortcuts).shortcuts,
  stackShortcuts: readShortcuts(saved.shortcuts).fromStack,
  // On only if the file says exactly `true`.
  threadWatch: saved.threadWatch === true,
  t3Folder: isText(saved.t3Folder) ? saved.t3Folder : DEFAULTS.t3Folder,
  quadrantApps: readQuadrantApps(saved.quadrantApps),
  webAddresses: readList(saved.webAddresses, readWebAddress),
  watchHistory: readList(saved.watchHistory, readWatched),
  explorerFolders: readList(saved.explorerFolders, (entry) =>
    isText(entry) ? entry : undefined,
  ),
  discordLastVoice: readVoiceChannel(saved.discordLastVoice),
  discordRecentVoice: readList(saved.discordRecentVoice, readVoiceChannel),
  qbittorrentPaused: readList(saved.qbittorrentPaused, readPaused),
  dictationWords: readList(saved.dictationWords, (entry) =>
    isText(entry) ? entry : undefined,
  ),
  dictationStyle:
    DICTATION_STYLES.find((style) => style === saved.dictationStyle) ??
    DEFAULTS.dictationStyle,
  // Off only if the file says exactly `false`.
  pcDictation: saved.pcDictation !== false,
  activeMonitor: readActiveHp(saved.activeMonitor),
});

// What a save writes back of the known settings. Not the lists (projects,
// project folders, hidden folders) unless they're being changed: the file's
// own lists keep entries this version can't use, and the fields of each it
// doesn't know.
const knownToWrite = (saved: Saved): Partial<Settings> => {
  const settings: Partial<Settings> = known(saved);
  delete settings.projects;
  delete settings.projectFolders;
  delete settings.hiddenFolders;
  delete settings.shortcuts;
  // (Read from the same list in the file as the shortcuts.)
  delete settings.stackShortcuts;
  // Nor the quadrants' apps: their own changes write them.
  delete settings.quadrantApps;
  delete settings.webAddresses;
  delete settings.watchHistory;
  delete settings.explorerFolders;
  delete settings.discordRecentVoice;
  delete settings.qbittorrentPaused;
  delete settings.dictationWords;
  delete settings.activeMonitor;
  // Nor T3 Code's folder unless the file names one: its default is in the
  // PC's own user folder, and a file copied to another PC should find that
  // PC's.
  if (!isText(saved.t3Folder)) {
    delete settings.t3Folder;
  }
  return settings;
};

/**
 * Whether two folder paths name the same folder: Windows ignores case, and
 * a slash at the end or `/` for `\` makes no difference.
 */
export const samePath = (a: string, b: string) =>
  path.win32.resolve(a).toLowerCase() === path.win32.resolve(b).toLowerCase();

/** The saved settings, or their defaults. */
export const readSettings = (folder: string): Settings =>
  known(readSaved(settingsFile(folder)));

/**
 * The saved settings, or undefined while the file is missing or half
 * written (mid-edit), which is then left alone. For reading the file again
 * after a change. (`a ? b : c` reads "if a, then b, else c".)
 */
export const rereadSettings = (folder: string): Settings | undefined => {
  const saved = readSavedIfWhole(settingsFile(folder));
  return saved ? known(saved) : undefined;
};

/**
 * A line for each entry in the saved project and shortcut lists that can't
 * be used: which one, and what's wrong with it. Empty while the file is
 * missing or half written.
 */
export const unusableEntries = (folder: string): string[] => {
  const saved = readSavedIfWhole(settingsFile(folder));
  return saved
    ? [
        ...readProjects(saved.projects).unusable,
        ...readShortcuts(saved.shortcuts).unusable,
      ]
    : [];
};

/**
 * What a save may change: any of the settings (`Partial`) but not the lists
 * (`Omit`). Writing a list whole would drop the entries this version can't
 * use and the fields of each it doesn't know; `saveOneChange` below changes
 * one entry at a time, onto the file's own list.
 */
export type SettingsChanges = Partial<
  Omit<Settings, 'projects' | 'projectFolders' | 'hiddenFolders' | 'shortcuts'>
>;

/** Saves changes to the settings, keeping every other field in the file. */
export const saveSettings = (folder: string, changes: SettingsChanges) =>
  saveChanges<Partial<Settings>>(settingsFile(folder), knownToWrite, changes);

/**
 * One change to the settings file. Given everything in it now (`saved`) and
 * the settings read from that (`now`), it answers with what the file should
 * hold after, or the error saying why the change can't be made.
 */
export type Change = (
  saved: Saved,
  now: Settings,
) => { saved: Saved } | { error: ErrorMessage };

/** What came of `saveOneChange`: the settings saved, or why nothing was. */
export type SaveOutcome =
  | { ok: true; settings: Settings }
  | { ok: false; error: ErrorMessage };

/**
 * Saves one change: reads the settings file as it is now (the file is the
 * truth, not what was read before), makes the change on top, and writes it
 * back safely. A file that can't be read just now (mid-edit) is left alone.
 */
export const saveOneChange = (folder: string, change: Change): SaveOutcome => {
  const file = settingsFile(folder);
  const saved = fs.existsSync(file) ? readSavedIfWhole(file) : {};
  if (!saved) {
    return { ok: false, error: SETTINGS_BUSY };
  }
  const changed = change(saved, known(saved));
  // `'error' in changed`: whether the change answered with an error.
  if ('error' in changed) {
    return { ok: false, error: changed.error };
  }
  try {
    writeSaved(file, changed.saved);
  } catch (error) {
    console.error("Iris couldn't save its settings:", error);
    return { ok: false, error: SAVE_FAILED };
  }
  return { ok: true, settings: known(changed.saved) };
};

// The file's list at `key`, or undefined if what's there isn't a list. No
// list yet is an empty one.
const listAt = (saved: Saved, key: string): unknown[] | undefined => {
  const list = saved[key] ?? [];
  return Array.isArray(list) ? list : undefined;
};

// The change that replaces the file's list at `key` with what `update` makes
// of it; refused if what's there isn't a list (hand-edited), which is left
// for the user to fix rather than written over.
const changingList =
  (key: string, update: (entries: unknown[]) => unknown[]): Change =>
  (saved) => {
    const entries = listAt(saved, key);
    return entries
      ? { saved: { ...saved, [key]: update(entries) } }
      : { error: notAList(key) };
  };

/** What a new project is made from. */
export interface NewProject {
  name: string;
  folder: string;
  command: string;
}

// An id for a project in `folder` that no entry in `entries` has, even one
// this version can't use: `p-` and the folder's name in lower case, with
// anything but letters and digits as `-` (`C:\AI\Mobile Novels` gives
// `p-mobile-novels`), and `-2`, `-3`... if that's taken.
const newId = (folder: string, entries: unknown[]) => {
  const slug =
    path.win32
      .basename(path.win32.resolve(folder))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'project';
  const taken = new Set(
    entries.map((entry) => (isObject(entry) ? entry.id : undefined)),
  );
  let id = `p-${slug}`;
  for (let n = 2; taken.has(id); n++) {
    id = `p-${slug}-${n}`;
  }
  return id;
};

/**
 * The change that adds a project at the end of the file's list, with an id
 * of its own, after every entry there now.
 */
export const addingProject = ({ name, folder, command }: NewProject): Change =>
  changingList('projects', (entries) => {
    const orders = readProjects(entries).projects.map(({ order }) => order);
    // `...orders` spreads the list into separate arguments; `-1` makes the
    // first project's order 0.
    const order = Math.max(-1, ...orders) + 1;
    const project = {
      id: newId(folder, entries),
      name,
      folder,
      command,
      order,
    };
    return [...entries, project];
  });

// The change that replaces each project's own entry in the file (by id)
// with what `update` makes of it, given the project as read; an entry
// `update` answers undefined for is taken out. Every other entry stays as
// it is, where it is: those this version can't use, a later copy with the
// same id, and the fields of each that it doesn't know.
const changingProjects = (
  update: (entry: Saved, project: Project) => Saved | undefined,
): Change =>
  changingList('projects', (entries) => {
    const { projects, places } = readProjects(entries);
    const changed = new Map(
      projects.map((project) => {
        // `!`: every project read has its place.
        const index = places.get(project.id)!;
        return [index, update(entries[index] as Saved, project)];
      }),
    );
    // `flatMap`: each entry gives a list of none or one, joined into one
    // list, so a removed entry simply isn't there.
    return entries.flatMap((entry, index) => {
      if (!changed.has(index)) return [entry];
      const after = changed.get(index);
      return after ? [after] : [];
    });
  });

/**
 * The change that gives a project a new name and command, and a new web
 * address if `webAddress` is given (`''` takes it away).
 */
export const editingProject = (
  id: string,
  {
    name,
    command,
    webAddress,
  }: { name: string; command: string; webAddress?: string },
): Change =>
  changingProjects((entry, project) => {
    if (project.id !== id) return entry;
    const edited: Saved = { ...entry, name, command };
    if (webAddress === '') {
      delete edited.webAddress;
    } else if (webAddress !== undefined) {
      edited.webAddress = webAddress;
    }
    return edited;
  });

/**
 * The change that puts the projects in `ids` first, in that order, and the
 * rest after them in the order they had; only `order` changes in the file.
 */
export const reorderingProjects = (ids: readonly string[]): Change => {
  // `new Set`: each id once, where it first comes.
  const named = [...new Set(ids)];
  return (saved, now) => {
    const rest = now.projects
      .toSorted((a, b) => a.order - b.order)
      .map(({ id }) => id)
      .filter((id) => !named.includes(id));
    const order = [...named, ...rest];
    return changingProjects((entry, project) => ({
      ...entry,
      order: order.indexOf(project.id),
    }))(saved, now);
  };
};

/**
 * The change that takes a project off the list. Only its own entry goes;
 * nothing on the PC is stopped or deleted.
 */
export const removingProject = (id: string): Change =>
  changingProjects((entry, project) => (project.id === id ? undefined : entry));

/**
 * The change that makes `phone` the one device let in (only the settings
 * window makes it; the server has no command for it).
 */
export const settingAllowedPhone =
  (phone: AllowedPhone): Change =>
  (saved) => ({ saved: { ...saved, allowedPhone: phone } });

/** The change that keeps `channel` as the voice channel Discord was last seen in. */
export const settingLastVoice =
  (channel: VoiceChannelSeen): Change =>
  (saved) => ({ saved: { ...saved, discordLastVoice: channel } });

/** The change that keeps the recent server voice channels (the whole list). */
export const settingRecentVoice =
  (channels: VoiceChannelSeen[]): Change =>
  (saved) => ({ saved: { ...saved, discordRecentVoice: channels } });

/** The change that keeps the torrents Pause stopped (the whole list). */
export const settingQbittorrentPaused =
  (paused: PausedTorrent[]): Change =>
  (saved) => ({ saved: { ...saved, qbittorrentPaused: paused } });

/** The change that keeps the user's words for dictation (the whole list). */
export const settingDictationWords =
  (words: string[]): Change =>
  (saved) => ({ saved: { ...saved, dictationWords: words } });

/** The change that has dictations written in `style`. */
export const settingDictationStyle =
  (style: DictationStyle): Change =>
  (saved) => ({ saved: { ...saved, dictationStyle: style } });

/** The change that turns dictating on the PC on or off. */
export const settingPcDictation =
  (on: boolean): Change =>
  (saved) => ({ saved: { ...saved, pcDictation: on } });

/**
 * The change that keeps the HP as the active monitor with what's needed to
 * undo it, or (null) takes it out of the file: the LG.
 */
export const settingActiveHp =
  (activeMonitor: ActiveHp | null): Change =>
  (saved) => {
    // Every field of the file but `activeMonitor` (`_`: not used).
    const { activeMonitor: _before, ...rest } = saved;
    return { saved: activeMonitor ? { ...rest, activeMonitor } : rest };
  };

/** The change that turns the thread watch on or off. */
export const settingThreadWatch =
  (on: boolean): Change =>
  (saved) => ({ saved: { ...saved, threadWatch: on } });

/**
 * The change that sets one quadrant's app (null: none), keeping the
 * others as the file has them (all none if it has no quadrants' apps yet).
 */
export const settingQuadrantApp =
  (quadrant: Quadrant, app: QuadrantApp | null): Change =>
  (saved, now) => ({
    saved: {
      ...saved,
      quadrantApps: {
        ...(now.quadrantApps ?? NO_QUADRANT_APPS),
        [quadrant]: app,
      },
    },
  });

/** The Picture page's picks, which are copied once from Hermit Purple. */
export interface Picks {
  quadrantApps: QuadrantApps;
  webAddresses: WebAddressInfo[];
  watchHistory: WatchedVideo[];
  explorerFolders: string[];
}

/** The change that sets one of the picks whole (a copy, or a list's new state). */
export const settingPick =
  <K extends keyof Picks>(key: K, value: Picks[K]): Change =>
  (saved) => ({ saved: { ...saved, [key]: value } });

/**
 * The picks Hermit Purple has saved in its data folder, for Iris to copy
 * once: each quadrant's app (by its `apps` and each quadrant's app id
 * there; none for one that can't be read), its web addresses and its watch
 * history. All empty without the file (or while it can't be read). Hermit
 * Purple's file is only read, never moved aside or written.
 */
export const hermitPurplePicks = (hermitFolder: string): Picks => {
  const saved = readSavedIfWhole(settingsFile(hermitFolder)) ?? {};
  return {
    quadrantApps: hermitQuadrantApps(saved),
    webAddresses: readList(saved.webAddresses, readWebAddress) ?? [],
    watchHistory: readList(saved.watchHistory, readWatched) ?? [],
    // Hermit Purple had no folder shortcuts.
    explorerFolders: [],
  };
};

const hermitQuadrantApps = (saved: Saved): QuadrantApps => {
  const apps = Array.isArray(saved.apps) ? saved.apps.filter(isObject) : [];
  const quadrants = isObject(saved.quadrants) ? saved.quadrants : {};
  // Hermit Purple names them `top-left` and so on.
  const hermitName = (quadrant: Quadrant) =>
    quadrant.replace(/[A-Z]/, (letter) => `-${letter.toLowerCase()}`);
  const copied = { ...NO_QUADRANT_APPS };
  for (const quadrant of QUADRANTS) {
    const id = quadrants[hermitName(quadrant)];
    copied[quadrant] = readQuadrantApp(
      apps.find((app) => isText(id) && app.id === id),
    );
  }
  return copied;
};

/** The change that adds a folder at the end of the project folders. */
export const addingProjectFolder = (folder: string): Change =>
  changingList('projectFolders', (entries) => [...entries, folder]);

/**
 * The change that takes a folder out of the project folders, however it's
 * written there; entries this version can't read stay.
 */
export const removingProjectFolder = (folder: string): Change =>
  changingList('projectFolders', (entries) =>
    entries.filter((entry) => !isText(entry) || !samePath(entry, folder)),
  );

// Whether `entries` (a list from the file) names `folder`, however written.
const names = (entries: unknown[], folder: string) =>
  entries.some((entry) => isText(entry) && samePath(entry, folder));

/**
 * The change that hides a folder from what the project finder offers; one
 * hidden already stays as it is.
 */
export const hidingFolder = (folder: string): Change =>
  changingList('hiddenFolders', (entries) =>
    names(entries, folder) ? entries : [...entries, folder],
  );

/**
 * The change that shows a hidden folder again, however it's written there;
 * entries this version can't read stay.
 */
export const showingFolder = (folder: string): Change =>
  changingList('hiddenFolders', (entries) =>
    entries.filter((entry) => !isText(entry) || !samePath(entry, folder)),
  );
