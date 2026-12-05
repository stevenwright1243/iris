// Iris core: the PC app's one deep module. It owns the settings and the
// project list, starts projects, works out each one's state (from the
// Windows port's process list, by the running rules, and from the starts it
// made: launches.ts), gives the full state, and tells its listeners whenever
// the full state changes. It's the only code that saves the settings, one
// change at a time (settings.ts). The server and the settings window only
// call it; neither holds logic of its own.
import fs from 'node:fs';
import path from 'node:path';
import {
  ALREADY_RUNNING,
  FOLDER_LISTED,
  FOLDER_NOT_LISTED,
  FOLDER_TAKEN,
  NO_COMMAND,
  NO_SUCH_FOLDER,
  NOT_A_FULL_PATH,
  NOT_A_WEB_ADDRESS,
  NOT_RUNNING,
  PROTOCOL_VERSION,
  UNKNOWN_PROJECT,
  UNKNOWN_SHORTCUT,
  type Candidates,
  type ErrorMessage,
  type FullState,
  type Quadrant,
  type ShortcutDo,
  type WatchedVideo,
  type WebAddressInfo,
  type ShortcutInfo,
  type ThreadWatchInfo,
} from './contract';
import { NO_STACK, readStack, withStack, type StackEngine } from './ai-stack';
import { askBeforeStopping, createAiWatch } from './ai-watch';
import { processesUnder } from './running-rules';
import { stopAi, type StopAiTimings } from './stop-ai';
import { createShortcuts } from './shortcuts';
import type { VoiceChannelSeen } from './discord';
import { createPcStatus } from './pc-status';
import { createThreadWatch } from './thread-watch';
import { readHandOff } from './artemis-hand-off';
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
  settingPick,
  settingQuadrantApp,
  settingLastVoice,
  settingThreadWatch,
  showingFolder,
  unusableEntries,
  type AllowedPhone,
  type Change,
  type Picks,
  type Project,
  type QuadrantApp,
  type QuadrantApps,
  type Settings,
} from './settings';
import type { ProcessInfo, WindowsPort } from './windows-port';

export interface IrisCore {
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
   * A shortcut's icon as a PNG; undefined for a shortcut it doesn't have,
   * or one with no icon (or one that can't be read).
   */
  shortcutIcon(shortcutId: string): Promise<Buffer | undefined>;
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
  /** Keeps `channel` as the voice channel Discord was last seen in. */
  rememberVoiceChannel(channel: VoiceChannelSeen): void;
  /** File Explorer's menu's folder shortcuts, in order. */
  explorerFolders(): string[];
  /** Saves the folder shortcuts (the whole list, as the menu changes it). */
  setExplorerFolders(folders: string[]): Answer;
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
// and how long to wait for one (a render can take most of an hour).
const STOP_AI: StopAiTimings = {
  settleMs: 2000,
  lookMs: 3000,
  idleLimitMs: 60 * 60_000,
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

// While a stop waits, how often it looks whether everything has gone.
const STOP_LOOK_MS = 200;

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// How many videos the watch history keeps (Hermit Purple's number, the user's).
const WATCH_HISTORY_KEPT = 20;

// The PC app's own process and those above it (whatever started it), by id:
// never closed or ended by a stop, even if a project's folder names them
// (Iris itself added as a project, say). Each parent began before its child;
// one that didn't has an earlier owner's id, and the line ends there.
const ownLine = (processes: readonly ProcessInfo[]) => {
  const byId = new Map(processes.map((each) => [each.id, each]));
  const line = new Set<number>([process.pid]);
  let current = byId.get(process.pid);
  while (current) {
    const parent = byId.get(current.parentId);
    if (!parent || line.has(parent.id) || parent.created > current.created) {
      break;
    }
    line.add(parent.id);
    current = parent;
  }
  return line;
};

// Whether `process` (with its creation time) is still in `processes`: a
// process id Windows has since given to another program doesn't count.
// (`{ id, created }` pulls those two fields out of each listed process.)
const isAlive = (process: ProcessInfo, processes: readonly ProcessInfo[]) =>
  processes.some(
    ({ id, created }) => id === process.id && created === process.created,
  );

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

// The full state, worked out afresh. What Open Artemis needs is read from the
// host's files each time (two small files, at most every couple of seconds),
// so installing or setting up the host shows without restarting Iris.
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
    .map(({ id, name, folder, command, order, webAddress }) => ({
      id,
      name,
      folder,
      command,
      order,
      ...(webAddress !== undefined && { webAddress }),
      ...(statuses.get(id) ?? { state: 'stopped' }),
    })),
  projectFolders: settings.projectFolders,
  artemis: readHandOff(settings.hostConfigFolder),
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
    (each) => each.kind === 'switch' && each.lgModeBeforeOff !== undefined,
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
  // The stack file's engines and apps, as last read whole.
  let stack = (stackFile && readStack(stackFile)) || NO_STACK;
  // Every shortcut: the hand-written ones, with the stack's.
  const allShortcuts = () => withStack(settings.shortcuts, stack);
  // Until the first look, nothing counts as running.
  let processes: readonly ProcessInfo[] = [];
  const launches = createLaunches(startWindowMs, logName);
  // The projects being stopped: shown as stopping until the stop is over.
  const stops = new Set<string>();
  const statuses = () => {
    const all = launches.statuses(settings.projects, processes, Date.now());
    for (const id of stops) {
      all.set(id, { state: 'stopping' });
    }
    return all;
  };
  // The shortcuts' states and taps. (The helpers are arrows, as what they
  // call is set up further down.)
  const shortcuts = createShortcuts(
    {
      windows,
      publish: () => publish(),
      lookNow: () => readProcesses(),
      processes: () => processes,
      closeProcesses: (name, processesOf) => closeProcesses(name, processesOf),
      logFile: (shortcutId) => path.join(folder, shortcutLogName(shortcutId)),
      logName: shortcutLogName,
      stopAi: (gently) =>
        stopAi(
          {
            engines: () => stack.engines,
            isRunning: engineRunning,
            closeApp: (shortcut) => shortcuts.closeApp(shortcut),
            lookNow: () => readProcesses(),
            memoryUse: () => windows.memoryUse(),
          },
          gently,
          stopAiTimings,
        ),
      askBeforeStopAi: () => askBeforeStopping(aiWatch.working()),
    },
    // A starting app's health is asked as often as the process list is read.
    {
      openWindowMs,
      checkMs,
      checkTimeoutMs: CHECK_TIMEOUT_MS,
      healthMs: pollMs,
    },
  );
  // An engine of the stack's processes, and whether it's running, by the
  // latest process list.
  const engineProcesses = (engine: StackEngine) =>
    processesUnder(engine.shortcut.processes, processes);
  const engineRunning = (engine: StackEngine) =>
    engineProcesses(engine).length > 0;
  // The AI at work and what it holds, read while a phone app is connected.
  const aiWatch = createAiWatch(
    {
      windows,
      engines: () => stack.engines,
      processesOf: engineProcesses,
      stopAiId: () =>
        settings.shortcuts.find(
          (each) => 'builtIn' in each && each.builtIn === 'stopAi',
        )?.id,
      publish: () => publish(),
    },
    pcStatusMs,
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
  // Keeps the voice channel Discord was seen in, for Reconnect: saved only
  // when it's another than the one kept.
  const rememberVoiceChannel = (channel: VoiceChannelSeen) => {
    const kept = settings.discordLastVoice;
    if (
      kept?.link === channel.link &&
      kept.channel === channel.channel &&
      kept.server === channel.server
    ) {
      return;
    }
    const answer = save(settingLastVoice(channel));
    if (!answer.ok) {
      console.error(
        `Discord's voice channel wasn't kept: ${answer.error.message}`,
      );
    }
  };
  const fullStateNow = () => {
    const infos = shortcuts.infos(allShortcuts());
    return {
      ...stateOf(settings, statuses(), infos, threadWatch.info()),
      ...lgOf(settings, infos),
      ...pcStatus.info(),
      ...(aiWatch.resources() && { resources: aiWatch.resources() }),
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
    const latest = unusableEntries(folder);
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

  // Watches the stack file's folder the same way (git and editors replace
  // the file), reading it again once it settles; one caught mid-write keeps
  // the last read. Without a stack folder, none is read.
  let stackSettle: NodeJS.Timeout | undefined;
  let stackWatcher: fs.FSWatcher | undefined;
  const logStackProblems = (before: readonly string[]) => {
    if (stack.unusable.join('\n') !== before.join('\n')) {
      for (const line of stack.unusable) {
        console.warn(`${stackFile}: ${line}`);
      }
    }
  };
  logStackProblems([]);
  const rereadStack = () => {
    const latest = stackFile && readStack(stackFile);
    if (latest) {
      const before = stack.unusable;
      stack = latest;
      logStackProblems(before);
      publish();
    }
  };
  if (stackFile) {
    try {
      stackWatcher = fs.watch(path.dirname(stackFile), (_event, name) => {
        if (name === path.basename(stackFile)) {
          clearTimeout(stackSettle);
          stackSettle = setTimeout(rereadStack, SETTLE_MS);
        }
      });
    } catch (error) {
      console.error(`Iris can't watch ${stackFile} for changes:`, error);
    }
  }

  // Looks at the process list now, then again `pollMs` after each look
  // ends (never two at once). A list that can't be read keeps the last
  // one; the failure is logged once until a look works again.
  let closed = false;
  let poll: NodeJS.Timeout | undefined;
  let failing = false;

  // Reads the process list and keeps it as the latest, unless a list asked
  // for later has already come back: the regular look and a stop sequence
  // both read it, and an older list must never replace a newer one.
  let listsAskedFor = 0;
  let latestKept = 0;
  const readProcesses = async () => {
    const number = ++listsAskedFor;
    const list = await windows.listProcesses();
    if (number > latestKept && !closed) {
      latestKept = number;
      processes = list;
    }
    return list;
  };

  const look = async () => {
    try {
      await readProcesses();
      if (closed) {
        return;
      }
      failing = false;
      publish();
    } catch (error) {
      if (!failing) {
        failing = true;
        console.error("Iris can't read the PC's process list:", error);
      }
    }
    if (!closed) {
      poll = setTimeout(look, pollMs);
    }
  };
  void look();

  // The stop sequence, for a project once it shows stopping (and an app
  // shortcut closed): list its processes (picked from a list by `pick`),
  // before anything ends, as a parent ending loses the links to its
  // children; ask their windows to close, wait for them, then end what's
  // left by force: the tops of its trees first, then anything that survived
  // or appeared meanwhile. A process is only ever ended if it's still the
  // one listed (same id and creation time), and never the PC app itself or
  // what started it. It ends early if Iris core is closed.
  const closeProcesses = async (
    name: string,
    pick: (list: readonly ProcessInfo[]) => ProcessInfo[],
  ) => {
    const processesOf = (list: readonly ProcessInfo[]) => {
      const own = ownLine(list);
      return pick(list).filter(({ id }) => !own.has(id));
    };
    try {
      let latest = await readProcesses();
      const listed = processesOf(latest);
      const asked = listed.length
        ? await windows.closeWindowsOf(listed.map(({ id }) => id))
        : 0;
      // No windows (a dev server): straight to force.
      const deadline = Date.now() + (asked > 0 ? stopWaitMs : 0);
      while (
        !closed &&
        Date.now() < deadline &&
        listed.some((process) => isAlive(process, latest))
      ) {
        await sleep(STOP_LOOK_MS);
        latest = await readProcesses();
      }
      const left = listed.filter((process) => isAlive(process, latest));
      if (!closed && left.length > 0) {
        // The tops: those whose parent isn't left too.
        const tops = left.filter(
          (process) => !left.some(({ id }) => id === process.parentId),
        );
        await windows.forceKill(tops);
        latest = await readProcesses();
        // What's below them, which may have outlived them; and anything of
        // the project that started meanwhile (a watcher restarting it).
        const survivors = new Map(
          [
            ...listed.filter((process) => isAlive(process, latest)),
            ...processesOf(latest),
          ].map((process) => [process.id, process]),
        );
        if (survivors.size > 0) {
          await windows.forceKill([...survivors.values()]);
        }
        // Ended processes take a moment to leave the list. `for (;;)`:
        // looks until one of the `break`s.
        const settled = Date.now() + stopWaitMs;
        for (;;) {
          latest = await readProcesses();
          if (
            closed ||
            processesOf(latest).length === 0 ||
            Date.now() >= settled
          ) {
            break;
          }
          await sleep(STOP_LOOK_MS);
        }
      }
    } catch (error) {
      console.error(`Iris couldn't stop ${name}:`, error);
    }
  };

  // A project's stop: shows stopped once gone, or running again if
  // something couldn't be ended.
  const runStop = async (project: Project) => {
    await closeProcesses(project.name, (list) =>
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
      const stopAiWatch = aiWatch.want();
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
    shortcutIcon: (shortcutId) => {
      const shortcut = allShortcuts().find(({ id }) => id === shortcutId);
      return shortcut ? shortcuts.icon(shortcut) : Promise.resolve(undefined);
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
    rememberVoiceChannel,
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
      aiWatch.close();
      clearTimeout(settle);
      clearTimeout(stackSettle);
      clearTimeout(poll);
      watcher?.close();
      stackWatcher?.close();
    },
  };
};
