// Iris core: the PC app's one deep module. It owns the settings and the
// project list, starts projects, works out each one's state (from the
// Windows port's process list, by the running rules, and from the starts it
// made: launches.ts), gives the full state, and tells its listeners whenever
// the full state changes. It's the only code that saves the settings, one
// change at a time (settings.ts). The server and the settings window only
// call it; neither holds logic of its own.
import fs from 'node:fs';
import { agentRouting } from './agent-routing';
import path from 'node:path';
import {
  ALREADY_RUNNING,
  FOLDER_LISTED,
  FOLDER_NOT_LISTED,
  APP_NOT_RUNNING,
  NOT_A_WORD,
  FOLDER_TAKEN,
  NO_COMMAND,
  NO_SUCH_FOLDER,
  noWindowToClose,
  ONETAB_PROBLEMS,
  NOT_A_FULL_PATH,
  NOT_A_WEB_ADDRESS,
  NOT_RUNNING,
  PROTOCOL_VERSION,
  UNKNOWN_PROJECT,
  UNKNOWN_SHORTCUT,
  type AgentCommand,
  type Candidates,
  type DictationStyle,
  type ErrorMessage,
  type FullState,
  type Quadrant,
  type ShortcutDo,
  type WatchedVideo,
  type WebAddressInfo,
  type ShortcutInfo,
  type ThreadWatchInfo,
} from './contract';
import { createAiStack } from './ai-stack';
import { withWordAdded, type HowToWrite } from './dictation-text';
import { runningApps } from './heavy-apps';
import { createProcessList } from './process-list';
import type { StopAiTimings } from './stop-ai';
import { createShortcuts, type BuiltInSwitchPart } from './shortcuts';
import {
  sameVoiceChannel,
  withRecentVoice,
  type VoiceChannelSeen,
} from './discord';
import { createPcStatus } from './pc-status';
import { createThreadWatch } from './thread-watch';
import { listFolder, type ListingAnswer } from './folder-browser';
import { createLaunches, type Status } from './launches';
import { findCandidates } from './project-finder';
import {
  addingProject,
  addingProjectFolder,
  editingProject,
  hidingFolder,
  isWebAddress,
  readSettings,
  removingProject,
  removingProjectFolder,
  reorderingProjects,
  rereadSettings,
  samePath,
  saveOneChange,
  hermitPurplePicks,
  settingAllowedPhone,
  settingDictationStyle,
  settingActiveHp,
  settingDictationWords,
  settingPcDictation,
  settingPick,
  settingQuadrantApp,
  settingLastVoice,
  settingRecentVoice,
  settingQbittorrentPaused,
  settingThreadWatch,
  showingFolder,
  unusableEntries,
  type AllowedPhone,
  type Change,
  type ActiveHp,
  type Picks,
  type Project,
  type QuadrantApp,
  type PausedTorrent,
  type QuadrantApps,
  type Settings,
} from './settings';
import type { WindowsPort } from './windows-port';

export interface IrisCore {
  agents(command: AgentCommand): ReturnType<typeof agentRouting>;
  /** The settings as last read. */
  settings(): Settings;
  /** Everything the phone app shows. */
  fullState(): FullState;
  /** Calls `listener` with each new full state; returns a way to stop. */
  onChange(listener: (state: FullState) => void): () => void;
  /**
   * A phone app is connected: the PC's status (what's playing, Discord) is
   * read and kept in the full state until the returned function is called.
   */
  watchPc(): () => void;
  /**
   * Starts a project. Answers with the new full state, which every listener
   * has had by then, or with why not.
   */
  start(projectId: string): Promise<Answer>;
  /**
   * Stops a running project: answers at once with it stopping (or with why
   * not), then asks its windows to close, and ends what's left after a few
   * seconds. It shows stopped once it's gone.
   */
  stop(projectId: string): Promise<Answer>;
  /** What the project finder offers from the project folders. */
  scan(): Candidates;
  /**
   * The folders in a folder on the PC, a full path (`''`: the drives), for
   * the phone app's folder browser; or why they can't be listed.
   */
  listFolder(folder: string): ListingAnswer;
  /**
   * Adds a project (one per folder), saving it before it's shown; named
   * after its folder if `name` is blank.
   */
  addProject(project: {
    name?: string;
    folder: string;
    command: string;
  }): Answer;
  /** Adds a folder for the project finder to look in. */
  addProjectFolder(folder: string): Answer;
  /** Stops looking in a project folder; nothing in it is touched. */
  removeProjectFolder(folder: string): Answer;
  /**
   * Hides a folder from what the project finder offers (`hidden`), or shows
   * it again. Hiding one hidden already, or showing one that isn't, changes
   * nothing.
   */
  setFolderHidden(folder: string, hidden: boolean): Answer;
  /**
   * Renames a project and changes its command (named after its folder if
   * `name` is blank), and its web address if one is given (blank takes it
   * away); it keeps its id and folder.
   */
  editProject(edit: {
    projectId: string;
    name?: string;
    command: string;
    webAddress?: string;
  }): Answer;
  /** Puts these projects first, in this order, then the rest as they were. */
  reorderProjects(projectIds: readonly string[]): Answer;
  /** Takes a project off the list; nothing on the PC is stopped or deleted. */
  removeProject(projectId: string): Answer;
  /**
   * Makes `phone` the one device let in. Only the settings window calls
   * this: the server has no command for it.
   */
  setAllowedPhone(phone: AllowedPhone): Answer;
  /**
   * Calls `listener` with the allowed phone whenever it changes (picked in
   * the settings window, or the file edited by hand); returns a way to stop.
   */
  onPhoneChange(listener: (phone: AllowedPhone | null) => void): () => void;
  /**
   * The saved projects and shortcuts this version can't use, each a line
   * saying which one and why ("project 2 ("typo") can't be used: no
   * folder"). They stay in the settings file and aren't shown on the phone.
   */
  unusableEntries(): string[];
  /** Calls `listener` with those lines whenever they change; returns a way to stop. */
  onUnusableChange(listener: (entries: string[]) => void): () => void;
  /**
   * Carries out a tap on a shortcut: answers at once with the new full
   * state (the shortcut busy until it's done), or with why not.
   */
  shortcut(shortcutId: string, what: ShortcutDo): Answer;
  /**
   * A shortcut's icon as a PNG (the one with `tag`, if it has two);
   * undefined for a shortcut it doesn't have, or one with no icon (or one
   * that can't be read).
   */
  shortcutIcon(shortcutId: string, tag?: string): Promise<Buffer | undefined>;
  /**
   * Has the monitor switch's shortcut turn it through `turn` (the server's,
   * which tells the viewer too); undefined while there's none.
   */
  useMonitorSwitch(turn: BuiltInSwitchPart['turn'] | undefined): void;
  /**
   * Turns the thread watch on or off, saving it before it's shown; T3
   * Code's threads are then read straight away, and show once they have
   * been.
   */
  setThreadWatch(on: boolean): Answer;
  /**
   * Settles a thread in T3 Code (the user's Settle on the phone), then
   * reads T3 Code's threads again. Answers with the full state once T3 Code
   * has settled it, or with why not (T3 Code's own words when it refused).
   */
  settleThread(threadId: string): Promise<Answer>;
  /**
   * Closes one of the apps the resources list (the phone's Close app), by
   * the id it has there: its windows are asked to close, or (`force`: the
   * phone's Force close) its processes are ended. Never a part of Windows
   * or Iris itself. Answers with the full state, or with why not.
   */
  closeApp(appId: string, force: boolean): Promise<Answer>;
  /**
   * Sends every Chrome window's tabs to OneTab (the phone's OneTab, beside
   * Chrome in the resources). Answers with the full state, or with why not.
   */
  oneTab(): Promise<Answer>;
  /**
   * Each quadrant's app. The first time, with none saved, they're copied
   * from Hermit Purple's settings (only read) and saved, so it's once.
   */
  quadrantApps(): QuadrantApps;
  /** Sets one quadrant's app (null: none), saving it; or answers why not. */
  setQuadrantApp(quadrant: Quadrant, app: QuadrantApp | null): Answer;
  /** The saved web addresses, in order (copied once from Hermit Purple, as above). */
  webAddresses(): WebAddressInfo[];
  /** Saves a web address at the end of the list; or answers why not. */
  addWebAddress(entry: WebAddressInfo): Answer;
  /** Removes a saved web address; or answers why not. */
  removeWebAddress(id: string): Answer;
  /** The last videos played in VLC, newest first (copied once from Hermit Purple). */
  watchHistory(): WatchedVideo[];
  /** Puts a video at the top of the watch history, once, keeping the last 20. */
  recordWatched(video: WatchedVideo): Answer;
  /** The voice channel Discord was last seen in, which Reconnect joins; undefined before any. */
  lastVoiceChannel(): VoiceChannelSeen | undefined;
  /** The voice channels of the last 5 servers Discord was seen in, newest first (calls left out). */
  recentVoiceChannels(): VoiceChannelSeen[];
  /** Keeps `channel` as the voice channel Discord was last seen in. */
  rememberVoiceChannel(channel: VoiceChannelSeen): void;
  /** File Explorer's menu's folder shortcuts, in order. */
  explorerFolders(): string[];
  /** Saves the folder shortcuts (the whole list, as the menu changes it). */
  setExplorerFolders(folders: string[]): Answer;
  /**
   * Keeps the user's own words for dictation to get right, in place of the
   * ones before (blanks and repeats dropped); or answers why not.
   */
  setDictationWords(words: readonly string[]): Answer;
  /**
   * Adds one word to them, written as `word`; `heard`, if any, is what
   * dictation writes in its place, swapped for it from now on. Or answers
   * why not (it can't be a line of the list).
   */
  addDictationWord(word: string, heard?: string): Answer;
  /** Has dictations written in this style from now on, saving it. */
  setDictationStyle(style: DictationStyle): Answer;
  /** How the user wants dictations written: their words, and their style. */
  howToWrite(): HowToWrite;
  /** Turns dictating on the PC itself (holding Ctrl+Win) on or off, saving it. */
  setPcDictation(on: boolean): Answer;
  /** The torrents qBittorrent's menu's Pause stopped, with when. */
  qbittorrentPaused(): PausedTorrent[];
  /** Keeps the torrents Pause stopped (the whole list); or answers why not. */
  setQbittorrentPaused(paused: PausedTorrent[]): Answer;
  /** The HP, while it's the active monitor: what's needed to undo it. */
  activeHp(): ActiveHp | undefined;
  /** Saves the HP as the active monitor, with what's needed to undo it, or the LG (null); or answers why not. */
  setActiveHp(activeHp: ActiveHp | null): Answer;
  /** Stops watching the settings file, the process list and the threads. */
  close(): void;
}

/** What a command answers: the new full state, or the error saying why not. */
export type Answer =
  | { ok: true; state: FullState }
  | { ok: false; error: ErrorMessage };

export interface IrisCoreOptions {
  /** How long between looks at the process list (tests make it short). */
  pollMs?: number;
  /** How long a start may take to be seen running (tests make it short). */
  startWindowMs?: number;
  /** How long a stop waits for windows to close (tests make it short). */
  stopWaitMs?: number;
  /** How long an app shortcut may take to be seen running after Open. */
  openWindowMs?: number;
  /** How often shortcuts' check commands run (tests make it short). */
  checkMs?: number;
  /** How often the thread watch reads T3 Code's threads (tests make it short). */
  threadsMs?: number;
  /** How often the PC's status (what's playing, Discord) is read while a phone app is connected. */
  pcStatusMs?: number;
  /**
   * Hermit Purple's data folder, whose quadrants' apps are copied once;
   * `Hermit Purple` beside the data folder unless given (so a run on a
   * scratch data folder finds none).
   */
  hermitPurpleFolder?: string;
  /**
   * File Explorer's menu's folder shortcuts until the user changes them
   * (none unless given; the real app gives the Desktop, the videos folder
   * and C:\AI, the user's ask, 2026-12-04).
   */
  startingFolders?: string[];
  /**
   * The AI stack file (`C:\AI\ai-stack\stack.json` in the real app), whose
   * engines and apps become shortcuts; none unless given.
   */
  stackFile?: string;
  /** Stop AI's waits (tests make them short). */
  stopAi?: StopAiTimings;
}

// Stop AI's waits: a moment for the memory to come back before it's
// measured again; gracefully, how often to ask the engines still working,
// and how long to wait for one (a render can take most of an hour), and
// for the threads asked to pause (they finish the step they're on first).
const STOP_AI: StopAiTimings = {
  settleMs: 2000,
  lookMs: 3000,
  idleLimitMs: 60 * 60_000,
  threadWaitMs: 10 * 60_000,
};

// How long to wait after the settings file changes before reading it, so
// an editor's several writes count as one change.
const SETTLE_MS = 100;

// How often to look at the process list: a project started or stopped on
// the PC shows on the phone within about this long. Each look costs about
// 135 ms of a PowerShell's time.
const POLL_MS = 2000;

// How long a start may take to be seen running, and how soon its command
// ending counts as the start failing.
const START_WINDOW_MS = 15_000;

// How long a stop waits for a project's windows to close before ending
// what's left by force, and after that for the ended processes to leave the
// process list.
const STOP_WAIT_MS = 5000;

// How long an app shortcut may take to be seen running after Open: Basalt
// loading its model, say, has its process up within seconds, but a launcher
// may wait on something first.
const OPEN_WINDOW_MS = 60_000;

// How often the shortcuts' check commands run (the LG monitor's: a Python
// script of about a fifth of a second), and how long one may take.
const CHECK_MS = 10_000;
const CHECK_TIMEOUT_MS = 10_000;

// How often the thread watch reads T3 Code's threads while it's on: one
// request to T3 Code on this PC, answered in about 20 ms. A thread is news
// once two looks agree, so the phone hears within about twice this.
const THREADS_MS = 5000;
const PC_STATUS_MS = 5000;

// How many videos the watch history keeps (Hermit Purple's number, the user's).
const WATCH_HISTORY_KEPT = 20;

// Where a project's output goes, in the data folder: `logs\<id>.log`, the
// latest run only. The id is the user's to edit, so anything but letters,
// digits, `-`, `_` and `.` becomes `_`, keeping the file in that folder; and
// a name Windows keeps for a device (`CON`, `NUL`, `COM1`...), which would
// write to the device instead, gets a `_` in front.
const logName = (projectId: string) => {
  const safe = projectId.replace(/[^\w.-]/g, '_');
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safe);
  return `logs\\${reserved ? `_${safe}` : safe}.log`;
};

// Where a shortcut's commands' output goes: `logs\shortcut-<id>.log`, the
// latest tap only, its id made safe as a project's is.
const shortcutLogName = (shortcutId: string) =>
  `logs\\shortcut-${shortcutId.replace(/[^\w.-]/g, '_')}.log`;

// The full state, worked out afresh.
const stateOf = (
  settings: Settings,
  statuses: ReadonlyMap<string, Status>,
  shortcuts: ShortcutInfo[],
  threadWatch: ThreadWatchInfo,
): FullState => ({
  type: 'fullState',
  protocolVersion: PROTOCOL_VERSION,
  projects: settings.projects
    .toSorted((a, b) => a.order - b.order)
    .map(({ id, name, folder, command, order, webAddress, guestPage }) => ({
      id,
      name,
      folder,
      command,
      order,
      ...(webAddress !== undefined && { webAddress }),
      ...(guestPage && { guestPage }),
      ...(statuses.get(id) ?? { state: 'stopped' }),
    })),
  projectFolders: settings.projectFolders,
  shortcuts,
  threadWatch,
});

// The LG's state for the full state, from its shortcut switch (the one with
// `lgModeBeforeOff`); nothing without one.
const lgOf = (
  settings: Settings,
  infos: readonly ShortcutInfo[],
): Pick<FullState, 'lg'> => {
  const shortcut = settings.shortcuts.find(
    (each) =>
      each.kind === 'switch' &&
      'lgModeBeforeOff' in each &&
      each.lgModeBeforeOff !== undefined,
  );
  if (!shortcut) {
    return {};
  }
  const state = infos.find((info) => info.id === shortcut.id)?.state;
  return { lg: state === 'on' || state === 'off' ? state : 'unknown' };
};

// Whether `folder` is a folder on the PC (`?.`: a missing one gives
// undefined, which isn't true). A path Windows can't take at all isn't one.
const isFolder = (folder: string) => {
  try {
    return (
      fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory() === true
    );
  } catch {
    return false;
  }
};

// What's wrong with a folder the phone sent, if anything: it must be a full
// path (a drive, or `\\server\share`), since a relative one would mean
// somewhere else whenever the PC app's own folder changed; and it must exist.
const folderProblem = (folder: string) => {
  if (!/^([a-z]:[\\/]|\\\\)/i.test(folder)) {
    return NOT_A_FULL_PATH;
  }
  return isFolder(folder) ? undefined : NO_SUCH_FOLDER;
};

// Whether `folders` has `folder`, however either is written.
const hasFolder = (folders: readonly string[], folder: string) =>
  folders.some((each) => samePath(each, folder));

// The refusal of a change to projects that aren't all in the settings file
// as it is at the save (one removed meanwhile, say).
const unknownIn = (projectIds: readonly string[]) => (now: Settings) =>
  projectIds.every((projectId) =>
    now.projects.some(({ id }) => id === projectId),
  )
    ? undefined
    : UNKNOWN_PROJECT;

// A project's name as given, or its folder's when blank or missing (`?.`
// stops at a missing name; `||` then takes the folder's).
const nameOr = (name: string | undefined, folder: string) =>
  name?.trim() || path.win32.basename(path.win32.resolve(folder));

// A change refused with `refusal`'s error when it gives one, judged on the
// settings file as it is at the save (`now`); otherwise made as usual.
const unless =
  (
    refusal: (now: Settings) => ErrorMessage | undefined,
    change: Change,
  ): Change =>
  (saved, now) => {
    const error = refusal(now);
    return error ? { error } : change(saved, now);
  };

/**
 * Iris core over the data folder `folder` (already prepared), reading the
 * PC's processes through `windows`.
 */
export const createIrisCore = (
  folder: string,
  windows: WindowsPort,
  {
    pollMs = POLL_MS,
    startWindowMs = START_WINDOW_MS,
    stopWaitMs = STOP_WAIT_MS,
    openWindowMs = OPEN_WINDOW_MS,
    checkMs = CHECK_MS,
    threadsMs = THREADS_MS,
    pcStatusMs = PC_STATUS_MS,
    hermitPurpleFolder = path.join(path.dirname(folder), 'Hermit Purple'),
    startingFolders = [],
    stackFile,
    stopAi: stopAiTimings = STOP_AI,
  }: IrisCoreOptions = {},
): IrisCore => {
  let settings = readSettings(folder);
  // How the monitor switch's shortcut turns it: the server's, once it has
  // started (`useMonitorSwitch`).
  let turnMonitorSwitch: BuiltInSwitchPart['turn'] | undefined;
  // Every shortcut: the hand-written ones, with the AI stack's.
  const allShortcuts = () =>
    aiStack.shortcutsWith(settings.shortcuts, settings.stackShortcuts);
  // What's running on the PC, read every `pollMs`; each read shows in the
  // full state. (Here and below, the helpers are arrows, as what they call
  // is set up further down.)
  const processList = createProcessList(windows, { pollMs, stopWaitMs }, () =>
    publish(),
  );
  // Set once Iris core is closed: what's still under way shows nothing more.
  let closed = false;
  const launches = createLaunches(startWindowMs, logName);
  // The projects being stopped: shown as stopping until the stop is over.
  const stops = new Set<string>();
  const statuses = () => {
    const all = launches.statuses(
      settings.projects,
      processList.latest(),
      Date.now(),
    );
    for (const id of stops) {
      all.set(id, { state: 'stopping' });
    }
    return all;
  };
  // The AI stack: the stack file's engines and apps, what they hold, and
  // Stop AI.
  const aiStack = createAiStack(
    stackFile,
    {
      windows,
      t3Folder: () => settings.t3Folder,
      processList,
      closeApp: (shortcut) => shortcuts.closeApp(shortcut),
      publish: () => publish(),
      stackChanged: () => logUnusableEntries(),
    },
    { lookMs: pcStatusMs, settleMs: SETTLE_MS, stopAi: stopAiTimings },
  );
  // The shortcuts' states and taps.
  const shortcuts = createShortcuts(
    {
      windows,
      publish: () => publish(),
      processList,
      logFile: (shortcutId) => path.join(folder, shortcutLogName(shortcutId)),
      logName: shortcutLogName,
      builtIns: { stopAi: aiStack.stopAi },
      // The monitor switch: on while the HP is the active monitor.
      builtInSwitches: {
        monitorSwitch: {
          isOn: () => settings.activeMonitor !== undefined,
          turn: (on) =>
            turnMonitorSwitch
              ? turnMonitorSwitch(on)
              : Promise.resolve({
                  ok: false,
                  text: "The monitor switch isn't ready yet.",
                }),
        },
      },
    },
    // A starting app's health is asked as often as the process list is read.
    {
      openWindowMs,
      checkMs,
      checkTimeoutMs: CHECK_TIMEOUT_MS,
      healthMs: pollMs,
    },
  );
  // The thread watch: what it has read of T3 Code's threads.
  const threadWatch = createThreadWatch(
    {
      windows,
      settings: () => ({
        on: settings.threadWatch,
        t3Folder: settings.t3Folder,
      }),
      publish: () => publish(),
    },
    threadsMs,
  );
  // What's playing and Discord's voice panel, while a phone app is connected.
  const pcStatus = createPcStatus(
    {
      windows,
      publish: () => publish(),
      seenInVoice: (channel) => rememberVoiceChannel(channel),
    },
    pcStatusMs,
  );
  // The server channels for "Join a server", newest first: the saved list,
  // or while there is none yet, the last voice channel if it's a server's.
  const recentVoiceChannels = (): VoiceChannelSeen[] => {
    const last = settings.discordLastVoice;
    return (
      settings.discordRecentVoice ?? (last ? withRecentVoice([], last) : [])
    );
  };
  // Keeps the voice channel Discord was seen in, for Reconnect, and in the
  // list of server channels, each saved only when it changes.
  const rememberVoiceChannel = (channel: VoiceChannelSeen) => {
    // Read before the saves below, which change what it starts from.
    const recent = recentVoiceChannels();
    const recentNow = withRecentVoice(recent, channel);
    const listChanged =
      recentNow.length !== recent.length ||
      recentNow.some((each, at) => !sameVoiceChannel(each, recent[at]));
    const changes = [
      ...(sameVoiceChannel(settings.discordLastVoice, channel)
        ? []
        : [settingLastVoice(channel)]),
      // Also saved while the list is only derived from the last channel,
      // which this call is about to replace.
      ...(listChanged ||
      (settings.discordRecentVoice === undefined && recent.length > 0)
        ? [settingRecentVoice(recentNow)]
        : []),
    ];
    for (const change of changes) {
      const answer = save(change);
      if (!answer.ok) {
        console.error(
          `Discord's voice channel wasn't kept: ${answer.error.message}`,
        );
      }
    }
  };
  const fullStateNow = () => {
    const infos = shortcuts.infos(allShortcuts());
    return {
      ...stateOf(settings, statuses(), infos, threadWatch.info()),
      ...lgOf(settings, infos),
      ...pcStatus.info(),
      ...(aiStack.resources() && { resources: aiStack.resources() }),
      // `?.length`: only when there's a list with something in it.
      ...(settings.dictationWords?.length && {
        dictationWords: settings.dictationWords,
      }),
      ...(settings.dictationStyle !== 'formal' && {
        dictationStyle: settings.dictationStyle,
      }),
    };
  };
  let state = fullStateNow();
  const listeners = new Set<(state: FullState) => void>();
  const phoneListeners = new Set<(phone: AllowedPhone | null) => void>();

  // Takes `next` as the settings, telling the phone's listeners if the
  // allowed phone is now another device or has another name.
  const adopt = (next: Settings) => {
    const before = JSON.stringify(settings.allowedPhone);
    settings = next;
    if (JSON.stringify(next.allowedPhone) !== before) {
      for (const listener of phoneListeners) {
        listener(next.allowedPhone);
      }
    }
  };

  // The one place that decides whether the full state is new: it is
  // worked out again from the settings, the processes and the starts made,
  // and the listeners hear of it only if it differs from the last. No
  // change, no push.
  const publish = () => {
    const next = fullStateNow();
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      state = next;
      for (const listener of listeners) {
        listener(state);
      }
    }
  };

  // Says in the PC app's log, and to the settings window's listeners, which
  // saved projects and shortcuts can't be used and why (they stay in the
  // file, and aren't shown), once each time that changes.
  let unusable: string[] = [];
  const unusableListeners = new Set<(entries: string[]) => void>();
  const logUnusableEntries = () => {
    // With the places the shortcut list gives to stack entries that the
    // stack file hasn't.
    const latest = [
      ...unusableEntries(folder),
      ...aiStack.missing(settings.stackShortcuts),
    ];
    if (latest.join('\n') !== unusable.join('\n')) {
      unusable = latest;
      for (const line of unusable) {
        console.warn(`settings.json: ${line}`);
      }
      for (const listener of unusableListeners) {
        listener(unusable);
      }
    }
  };
  logUnusableEntries();

  // Re-reads the settings (e.g. after the user edits the file by hand). A
  // file caught mid-edit changes nothing: the last good settings stay until
  // it's whole.
  const reread = () => {
    const latest = rereadSettings(folder);
    if (!latest) {
      return;
    }
    adopt(latest);
    logUnusableEntries();
    publish();
  };

  // One of the Picture page's picks. The first time, with none saved, it's
  // copied from Hermit Purple's settings (only read) and saved, unless the
  // file has some by now; if it can't be saved just now, it's copied again
  // next time. (File Explorer's folders, which Hermit Purple hadn't, start
  // as `startingFolders`.)
  const pick = <K extends keyof Picks>(key: K): Picks[K] => {
    const saved = settings[key];
    if (saved) {
      return saved as Picks[K];
    }
    const first: Picks = {
      ...hermitPurplePicks(hermitPurpleFolder),
      explorerFolders: startingFolders,
    };
    const copied = first[key];
    save((file, now) =>
      now[key] ? { saved: file } : settingPick(key, copied)(file, now),
    );
    return (settings[key] as Picks[K] | undefined) ?? copied;
  };

  // Saves one change to the settings file, and only then shows it; a save
  // that can't be made changes nothing and answers why. The save is seen
  // by the file watch below too, which then finds nothing new to show.
  const save = (change: Change): Answer => {
    const outcome = saveOneChange(folder, change);
    if (!outcome.ok) {
      return outcome;
    }
    adopt(outcome.settings);
    logUnusableEntries();
    publish();
    return { ok: true, state };
  };

  // Watches the folder rather than the file: saves replace the file (a
  // rename), which a watch on the file itself would lose track of.
  // If the folder can't be watched (it couldn't be made), edits are read
  // at the next start instead.
  let settle: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;
  try {
    watcher = fs.watch(folder, (_event, name) => {
      if (name === 'settings.json') {
        clearTimeout(settle);
        settle = setTimeout(reread, SETTLE_MS);
      }
    });
  } catch (error) {
    console.error(`Iris can't watch ${folder} for changes:`, error);
  }

  // A project's stop (the process list's stop sequence): shows stopped once
  // gone, or running again if something couldn't be ended.
  const runStop = async (project: Project) => {
    await processList.closeProcesses(project.name, (list) =>
      launches.processesOf(project, list, Date.now()),
    );
    stops.delete(project.id);
    if (!closed) {
      publish();
    }
  };

  shortcuts.watch(allShortcuts);
  threadWatch.watch();

  return {
    settings: () => settings,
    fullState: () => state,
    watchPc: () => {
      const stopPc = pcStatus.want();
      const stopAiWatch = aiStack.want();
      return () => {
        stopPc();
        stopAiWatch();
      };
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: async (projectId) => {
      const project = settings.projects.find(({ id }) => id === projectId);
      if (!project) {
        return { ok: false, error: UNKNOWN_PROJECT };
      }
      const now = state.projects.find(({ id }) => id === projectId)?.state;
      if (now === 'running' || now === 'starting' || now === 'stopping') {
        return { ok: false, error: ALREADY_RUNNING };
      }
      // Starting from this moment, before anything else can ask, so a second
      // Start meanwhile is refused.
      launches.begin(projectId, Date.now());
      publish();
      try {
        const started = await windows.startCommand(
          project.command,
          project.folder,
          path.join(folder, logName(projectId)),
        );
        launches.rooted(projectId, started.id);
        // Judged at the next look at the process list. `void`: not waited
        // for here (it may be hours); `then` notes the end when it comes.
        void started.exited.then((code) =>
          launches.exited(projectId, started.id, code, Date.now()),
        );
      } catch (error) {
        launches.couldNotStart(
          projectId,
          error instanceof Error ? error.message : String(error),
        );
        publish();
      }
      return { ok: true, state };
    },
    stop: async (projectId) => {
      const project = settings.projects.find(({ id }) => id === projectId);
      if (!project) {
        return { ok: false, error: UNKNOWN_PROJECT };
      }
      const now = state.projects.find(({ id }) => id === projectId)?.state;
      if (now !== 'running') {
        return { ok: false, error: NOT_RUNNING };
      }
      // Stopping from this moment, so a second Stop (or a Start) meanwhile
      // is refused; the sequence runs on after the answer.
      stops.add(projectId);
      launches.stopping(projectId);
      publish();
      void runStop(project);
      return { ok: true, state };
    },
    agents: (command) => agentRouting(command, windows, settings.t3Folder),
    scan: () => ({
      type: 'candidates',
      candidates: findCandidates(
        settings.projectFolders,
        (folder) =>
          hasFolder(
            settings.projects.map((project) => project.folder),
            folder,
          ),
        (folder) => hasFolder(settings.hiddenFolders, folder),
      ),
    }),
    listFolder: (typed) => {
      const folder = typed.trim();
      if (folder !== '' && folderProblem(folder) === NOT_A_FULL_PATH) {
        return { ok: false, error: NOT_A_FULL_PATH };
      }
      return listFolder(folder);
    },
    addProject: ({ name, folder: typed, command }) => {
      const folder = typed.trim();
      const problem = !command.trim() ? NO_COMMAND : folderProblem(folder);
      if (problem) {
        return { ok: false, error: problem };
      }
      // One project per folder: the running rules go by folder, so two
      // would always show the same state. Checked against the file as it is
      // at the save (`now`).
      const taken = (now: Settings) =>
        hasFolder(
          now.projects.map((each) => each.folder),
          folder,
        )
          ? FOLDER_TAKEN
          : undefined;
      return save(
        unless(
          taken,
          addingProject({
            name: nameOr(name, folder),
            folder,
            command: command.trim(),
          }),
        ),
      );
    },
    addProjectFolder: (typed) => {
      const projectFolder = typed.trim();
      const listed = (now: Settings) =>
        hasFolder(now.projectFolders, projectFolder)
          ? FOLDER_LISTED
          : undefined;
      // `??`: the first that isn't undefined. Already listed is the more
      // useful thing to say, so it comes first.
      const problem = listed(settings) ?? folderProblem(projectFolder);
      if (problem) {
        return { ok: false, error: problem };
      }
      return save(unless(listed, addingProjectFolder(projectFolder)));
    },
    removeProjectFolder: (typed) => {
      const projectFolder = typed.trim();
      const notListed = (now: Settings) =>
        hasFolder(now.projectFolders, projectFolder)
          ? undefined
          : FOLDER_NOT_LISTED;
      return save(unless(notListed, removingProjectFolder(projectFolder)));
    },
    setFolderHidden: (typed, hidden) => {
      const folder = typed.trim();
      // A full path, but it needn't exist: a folder gone from the PC can
      // still be shown again.
      if (folderProblem(folder) === NOT_A_FULL_PATH) {
        return { ok: false, error: NOT_A_FULL_PATH };
      }
      return save(hidden ? hidingFolder(folder) : showingFolder(folder));
    },
    editProject: ({ projectId, name, command, webAddress: typed }) => {
      if (!command.trim()) {
        return { ok: false, error: NO_COMMAND };
      }
      // `?.`: undefined (left as it is) when none was given.
      const webAddress = typed?.trim();
      if (webAddress && !isWebAddress(webAddress)) {
        return { ok: false, error: NOT_A_WEB_ADDRESS };
      }
      // The name falls back to the folder's as the file has it at the save.
      // (`!`: the project is surely there, as `unknownIn` below refuses the
      // change before this runs otherwise.)
      const editing: Change = (saved, now) => {
        const { folder } = now.projects.find(({ id }) => id === projectId)!;
        return editingProject(projectId, {
          name: nameOr(name, folder),
          command: command.trim(),
          webAddress,
        })(saved, now);
      };
      return save(unless(unknownIn([projectId]), editing));
    },
    reorderProjects: (projectIds) =>
      save(unless(unknownIn(projectIds), reorderingProjects(projectIds))),
    removeProject: (projectId) =>
      save(unless(unknownIn([projectId]), removingProject(projectId))),
    setAllowedPhone: (phone) => save(settingAllowedPhone(phone)),
    unusableEntries: () => unusable,
    onUnusableChange: (listener) => {
      unusableListeners.add(listener);
      return () => unusableListeners.delete(listener);
    },
    onPhoneChange: (listener) => {
      phoneListeners.add(listener);
      return () => phoneListeners.delete(listener);
    },
    shortcutIcon: (shortcutId, tag) => {
      const shortcut = allShortcuts().find(({ id }) => id === shortcutId);
      return shortcut
        ? shortcuts.icon(shortcut, tag)
        : Promise.resolve(undefined);
    },
    useMonitorSwitch: (turn) => {
      turnMonitorSwitch = turn;
    },
    shortcut: (shortcutId, what) => {
      const shortcut = allShortcuts().find(({ id }) => id === shortcutId);
      if (!shortcut) {
        return { ok: false, error: UNKNOWN_SHORTCUT };
      }
      const error = shortcuts.tap(shortcut, what);
      return error ? { ok: false, error } : { ok: true, state };
    },
    setThreadWatch: (on) => {
      const answer = save(settingThreadWatch(on));
      if (answer.ok) {
        // `void`: not waited for; what it reads shows when it has.
        void threadWatch.lookNow();
      }
      return answer;
    },
    settleThread: async (threadId) => {
      const settled = await windows.settleThread(settings.t3Folder, threadId);
      if (!settled.ok) {
        return {
          ok: false,
          error: {
            type: 'error',
            code: 'settleFailed',
            message: settled.problem,
          },
        };
      }
      void threadWatch.lookNow();
      return { ok: true, state };
    },
    closeApp: async (appId, force) => {
      // The app's processes, from a fresh list: only a program the user
      // may close has any (`runningApps` leaves Windows and Iris out).
      let name = '';
      const done = await processList.closeOnce((list) => {
        const app = runningApps(list).find(({ id }) => id === appId);
        name = app?.name ?? '';
        return app?.processes ?? [];
      }, force);
      if (done.picked === 0) {
        return { ok: false, error: APP_NOT_RUNNING };
      }
      if (!force && done.asked === 0) {
        return { ok: false, error: noWindowToClose(name) };
      }
      publish();
      return { ok: true, state };
    },
    oneTab: async () => {
      const outcome = await windows.sendTabsToOneTab();
      return outcome === 'sent'
        ? { ok: true, state }
        : { ok: false, error: ONETAB_PROBLEMS[outcome] };
    },
    quadrantApps: () => pick('quadrantApps'),
    setQuadrantApp: (quadrant, app) => {
      pick('quadrantApps');
      return save(settingQuadrantApp(quadrant, app));
    },
    webAddresses: () => pick('webAddresses'),
    addWebAddress: (entry) => {
      const list = pick('webAddresses');
      return save(settingPick('webAddresses', [...list, entry]));
    },
    removeWebAddress: (id) => {
      const list = pick('webAddresses');
      return save(
        settingPick(
          'webAddresses',
          list.filter((each) => each.id !== id),
        ),
      );
    },
    watchHistory: () => pick('watchHistory'),
    explorerFolders: () => pick('explorerFolders'),
    setExplorerFolders: (folders) =>
      save(settingPick('explorerFolders', folders)),
    lastVoiceChannel: () => settings.discordLastVoice,
    recentVoiceChannels,
    rememberVoiceChannel,
    setDictationWords: (words) => {
      const whole = words.map((word) => word.trim()).filter((word) => word);
      // A `Set` holds each once, in the order first put in.
      return save(settingDictationWords([...new Set(whole)]));
    },
    addDictationWord: (word, heard) => {
      const added = withWordAdded(settings.dictationWords ?? [], word, heard);
      return added
        ? save(settingDictationWords(added))
        : { ok: false, error: NOT_A_WORD };
    },
    setDictationStyle: (style) => save(settingDictationStyle(style)),
    howToWrite: () => ({
      words: settings.dictationWords ?? [],
      style: settings.dictationStyle,
    }),
    setPcDictation: (on) => save(settingPcDictation(on)),
    qbittorrentPaused: () => settings.qbittorrentPaused ?? [],
    setQbittorrentPaused: (paused) => save(settingQbittorrentPaused(paused)),
    activeHp: () => settings.activeMonitor,
    setActiveHp: (activeHp) => save(settingActiveHp(activeHp)),
    recordWatched: (video) => {
      // Once (an earlier entry for the same file goes), newest first, the
      // last 20.
      const list = pick('watchHistory');
      const history = [
        video,
        ...list.filter(
          (each) => each.file.toLowerCase() !== video.file.toLowerCase(),
        ),
      ].slice(0, WATCH_HISTORY_KEPT);
      return save(settingPick('watchHistory', history));
    },
    close: () => {
      closed = true;
      shortcuts.close();
      threadWatch.close();
      pcStatus.close();
      aiStack.close();
      clearTimeout(settle);
      processList.close();
      watcher?.close();
    },
  };
};
