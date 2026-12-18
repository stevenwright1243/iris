// What the PC app sends the phone app: the TypeScript side of the contract.
// The examples in the repo's `contract/` folder show each message; the
// server's tests check its answers against them, and the phone app's tests
// parse the same files.

/** Raise this when an older phone app could no longer understand the PC app. */
export const PROTOCOL_VERSION = 1;

/**
 * Whether a project is running on the PC, however it was started: running
 * or stopped; starting from the start command until it's seen running;
 * failed, when a start didn't work (with the reason); or stopping, from the
 * stop command until it's gone.
 */
export type ProjectState =
  | 'running'
  | 'stopped'
  | 'starting'
  | 'failed'
  | 'stopping';

/** A project as the phone app sees it. */
export interface ProjectInfo {
  id: string;
  name: string;
  folder: string;
  command: string;
  order: number;
  /** The page it serves (http or https), for the Open button; none if not given. */
  webAddress?: string;
  /**
   * A guest page (ADR 0005): shown on the phone as a row of its own, its
   * Open showing `webAddress` inside Iris. Only when true.
   */
  guestPage?: true;
  state: ProjectState;
  /** Why the last start didn't work, in words for the user; only when failed. */
  failure?: string;
}

/**
 * What a shortcut is: a switch (on and off), an app (opened and closed,
 * running however it was started) or an action (one command, no state).
 */
export type ShortcutKind = 'switch' | 'app' | 'action';

/**
 * A shortcut's state: on (a switch on, an app running), off (a switch off,
 * an app closed, an action waiting), busy (from a tap until it's done),
 * unknown (a switch whose check couldn't run), or starting (an app running
 * whose health check doesn't answer yet: an engine loading its model; a tap
 * closes it, as one running).
 */
export type ShortcutState = 'on' | 'off' | 'busy' | 'unknown' | 'starting';

/** A shortcut as the phone app sees it: one button in its grid. */
export interface ShortcutInfo {
  id: string;
  name: string;
  kind: ShortcutKind;
  state: ShortcutState;
  /**
   * Whether it has an icon (`GET /shortcuts/<id>/icon`, a PNG): a tag that
   * changes when the icon does, so the phone app knows to fetch it again.
   * None without one.
   */
  icon?: string;
  /**
   * What the last tap came to, when that's worth saying: why it didn't
   * work (`ok` false), or what an action said at the end. Kept until the
   * next tap; the phone app shows it when the shortcut stops being busy.
   */
  outcome?: { ok: boolean; text: string };
  /**
   * A switch that can warn while it's on (it has a `warning` file): the
   * phone app may keep watching it in the background while it's on. Only
   * when true.
   */
  canWarn?: true;
  /**
   * What needs the user, in words for them, while the switch is on and its
   * warning file says so; none otherwise.
   */
  warning?: string;
  /** The Android app that goes with it (a package name), if any. */
  phoneApp?: string;
  /** Shown on the phone's Picture page instead of in the grid. Only when true. */
  onPicturePage?: true;
  /**
   * What's at work that a tap would cut short, in words for the user (Stop
   * AI's "ComfyUI is rendering."): the phone asks first, offering to run it
   * now (`run`) or when idle (`runWhenIdle`). None when nothing is.
   */
  askFirst?: string;
}

/**
 * Why a thread is in the news: its run finished, it failed, or it's waiting
 * on the user (a question to answer, something to approve, for it or for a
 * helper it started).
 */
export type ThreadNewsKind = 'finished' | 'failed' | 'waiting';

/**
 * One piece of thread news: a T3 Code thread that waits on the user, or has
 * finished or failed since the thread watch was turned on. At most one per
 * thread; it goes when the thread works again.
 */
export interface ThreadNews {
  /** Tells this piece of news from any other, so a phone app says it once. */
  id: string;
  threadId: string;
  /** The thread's title in T3 Code. */
  title: string;
  /** The title of its project in T3 Code; `''` if T3 Code names none. */
  project: string;
  what: ThreadNewsKind;
  /** When it stopped, as T3 Code says it (an ISO time); `''` if it doesn't. */
  at: string;
  /**
   * Failed: why, in T3 Code's words (its first line). Waiting: the question
   * it ended its turn on, or which helper of its needs the user.
   */
  detail?: string;
  /** The thread's own page (https), which a phone app opens; none if unknown. */
  link?: string;
}

/**
 * A T3 Code thread that's working or waiting on the user now, for a phone
 * app to list and open.
 */
export interface ActiveThread {
  threadId: string;
  /** The thread's title in T3 Code. */
  title: string;
  /** The title of its project in T3 Code; `''` if T3 Code names none. */
  project: string;
  what: 'working' | 'waiting';
  /** The thread's own page (https), which a phone app opens; none if unknown. */
  link?: string;
}

/**
 * The thread watch: off, or on with how many threads are working and how
 * many wait on the user now, those threads (`active`), and the news. While T3 Code's threads can't be
 * read, `problem` says why, in words for the user, beside what was last read.
 * (`|`: one or the other.)
 */
export type ThreadWatchInfo =
  | { on: false }
  | {
      on: true;
      working: number;
      waiting: number;
      /** The threads waiting on the user, then those working; the first few. */
      active: ActiveThread[];
      /** Newest first; the latest few. */
      news: ThreadNews[];
      /**
       * The threads that stopped last (finished or failed), whenever that
       * was: not only since the watch was turned on, so a restarted PC app
       * still lists them. Newest first; the latest few; none that's in
       * `active`. Not news: a phone app lists them, and tells none.
       */
      recent: ThreadNews[];
      problem?: string;
    };

/**
 * The video playing on the PC, in a web browser or VLC (music apps left
 * out), or the last one that played: its `title`, the `app` it's in, and
 * whether it's `playing` now (false once paused, stopped or closed).
 */
export interface NowPlaying {
  title: string;
  /** The app's name for the user: "Chrome", "Edge", "Firefox", "VLC"... */
  app: string;
  playing: boolean;
}

/**
 * Discord on the PC, from its local API (or its window): whether it's `muted` and
 * `deafened` (null when that couldn't be told), and the voice channel it's
 * in, if any, and whether it's streaming there (`live`).
 */
export interface DiscordInfo {
  muted: boolean | null;
  deafened: boolean | null;
  /** `link`: the channel's web address (https://discord.com/channels/…), when it was read. */
  voice?: { channel: string; server: string; live: boolean; link?: string };
}

/** Everything the phone app shows, sent whole on every change. */
export interface FullState {
  type: 'fullState';
  protocolVersion: number;
  projects: ProjectInfo[];
  /** Where the project finder looks for projects (scan). */
  projectFolders: string[];
  /** The shortcuts, in the order of the settings file. */
  shortcuts: ShortcutInfo[];
  /** The PC app's watch on T3 Code's threads. */
  threadWatch: ThreadWatchInfo;
  /**
   * The LG, as its shortcut switch (the one with `lgModeBeforeOff`) says;
   * none without such a switch.
   */
  lg?: 'on' | 'off' | 'unknown';
  /**
   * The video playing, or the last one played while it's still open (paused);
   * read only while a phone app is connected.
   */
  nowPlaying?: NowPlaying;
  /** Discord on the PC, while it's open; read only while a phone app is connected. */
  discord?: DiscordInfo;
  /**
   * What the AI stack holds of the PC; read only while a phone app is
   * connected, and only with a stack file.
   */
  resources?: ResourcesInfo;
  /**
   * The user's own words for dictation to get right (names, jargon), a
   * line each: the word as they write it, alone or with what dictation
   * writes in its place after an equals sign, commas between ("Melo =
   * mellow, mello"). None while there are none.
   */
  dictationWords?: string[];
  /** How dictations are written; left out while it's formal. */
  dictationStyle?: DictationStyle;
}

/**
 * How dictations are written: formal (capitals and punctuation), casual
 * (capitals, less punctuation) or very casual (no capitals, and no
 * punctuation but question marks).
 */
export const DICTATION_STYLES = ['formal', 'casual', 'veryCasual'] as const;
export type DictationStyle = (typeof DICTATION_STYLES)[number];

/**
 * The end of what the user is dictating, after its speech, from the phone
 * app on `/dictate`.
 */
export interface DictationEnd {
  type: 'dictationEnd';
}

/**
 * What the PC app answers on `/dictate`: the text to put in the field (`''`
 * when it heard nothing) and whether the user said to press Enter after it;
 * or what went wrong, in words for the user.
 */
export type DictationFromPc =
  | { type: 'dictationText'; text: string; pressEnter: boolean }
  | { type: 'dictationFailed'; message: string };

/** Memory in use and in all, in MiB. */
export interface MemoryAmount {
  usedMiB: number;
  totalMiB: number;
}

/** One running engine of the AI stack, and what it holds. */
export interface EngineUse {
  id: string;
  name: string;
  /** Where it runs its models: the graphics card, or the processor and RAM. */
  device: 'gpu' | 'cpu';
  /** The RAM its processes hold now. */
  ramMiB: number;
  /** What it's working on now, in a word ("rendering", "answering"); none while idle. */
  doing?: string;
  /** On the GPU, what it holds there, in words ("qwen38-27b"); none if nothing. */
  holds?: string;
}

/** What the AI stack holds of the PC (the phone's AI row). */
export interface ResourcesInfo {
  activity?: {
    jobs: {
      engine: string;
      owner: string;
      project: string;
      workload: string;
      ramMiB: number;
      gpu?: string;
    }[];
    conflict?: string;
    reported?: string;
    unavailable?: boolean;
  };
  /** The graphics card's memory; none if nvidia-smi can't say. */
  gpu?: MemoryAmount;
  ram: MemoryAmount;
  /** The processor's use, 0 to 100; none until it has been read twice. */
  cpuPercent?: number;
  /** The engines running, in the stack file's order. */
  engines: EngineUse[];
  /**
   * The heaviest apps on the PC: every program holding more than 1 GB of
   * RAM or more than 500 MB of the graphics card's memory, its processes
   * added up, the heaviest first. Not parts of Windows, nor Iris.
   */
  apps: HeavyAppInfo[];
}

/** One heavy app, which `closeApp` closes. */
export interface HeavyAppInfo {
  /** What `closeApp` names it by (its program's path, in small letters). */
  id: string;
  /** Its program's name, or its engine's if it's one of the AI stack's. */
  name: string;
  ramMiB: number;
  /** The graphics card's memory it holds; none when none, or not known. */
  gpuMiB?: number;
  /** Chrome's line: the phone offers OneTab beside it (`oneTab`); only when true. */
  oneTab?: true;
}

/** A folder the project finder offers as a project. */
export interface Candidate {
  folder: string;
  /** What to call it unless the user says otherwise: the folder's name. */
  name: string;
  /** The commands found in it: its package.json's scripts, then launchers. */
  commands: string[];
  /** Whether it's a project already (one project per folder). */
  added: boolean;
  /** Whether the user hid it (hideFolder); shown apart, to show again. */
  hidden: boolean;
}

/** The answer to a scan: what the project finder found. */
export interface Candidates {
  type: 'candidates';
  candidates: Candidate[];
}

/** A folder in a folder listing: its name, and its full path to go into it. */
export interface FolderEntry {
  name: string;
  folder: string;
}

/**
 * The answer to listFolder: the folders in a folder on the PC, for the
 * phone app's folder browser. The drives (`C:\`, `D:\`) are the listing of
 * `''`, whose `parent` is null; a drive's parent is `''`.
 */
export interface FolderListing {
  type: 'folderListing';
  folder: string;
  parent: string | null;
  /** The folders in it, by name, leaving out hidden ones; never files. */
  folders: FolderEntry[];
  /** The commands found in it, as the project finder finds them. */
  commands: string[];
}

/**
 * List the folders in a folder (`''`: the drives). Answered with the
 * folder listing; only reads.
 */
export interface ListFolderCommand {
  type: 'listFolder';
  folder: string;
}

/** Start a project (`POST /commands`). Answered with the new full state. */
export interface StartCommand {
  type: 'start';
  projectId: string;
}

/**
 * Stop a project (`POST /commands`): its windows are asked to close, and
 * whatever's left after a few seconds is ended. Answered with the new full
 * state, the project stopping.
 */
export interface StopCommand {
  type: 'stop';
  projectId: string;
}

/**
 * Look in the project folders for projects to add (`POST /commands`).
 * Answered with the candidates, not a full state.
 */
export interface ScanCommand {
  type: 'scan';
}

/**
 * Add a project: a folder and the command that starts it, with a name (the
 * folder's name if none is given). Answered with the new full state.
 */
export interface AddProjectCommand {
  type: 'addProject';
  name?: string;
  folder: string;
  command: string;
}

/** Add a folder for the project finder to look in. */
export interface AddProjectFolderCommand {
  type: 'addProjectFolder';
  folder: string;
}

/** Stop looking in a project folder; nothing in it is touched. */
export interface RemoveProjectFolderCommand {
  type: 'removeProjectFolder';
  folder: string;
}

/**
 * Hide a folder from what the project finder offers, or show it again.
 * Hiding one hidden already, or showing one that isn't, changes nothing.
 * Answered with the new full state.
 */
export interface HideFolderCommand {
  type: 'hideFolder' | 'showFolder';
  folder: string;
}

/**
 * Rename a project and change its command; it keeps its id and folder, so
 * it stays the same project. A blank or missing name means the folder's.
 * A blank web address takes it away; a missing one (an older phone app)
 * leaves it as it is.
 */
export interface EditProjectCommand {
  type: 'editProject';
  projectId: string;
  name?: string;
  command: string;
  webAddress?: string;
}

/**
 * Set the list's order: these projects first, in this order, then any it
 * leaves out, in the order they had.
 */
export interface ReorderProjectsCommand {
  type: 'reorderProjects';
  projectIds: string[];
}

/**
 * Take a project off the list. Nothing is stopped or deleted: a running
 * project keeps running, and its folder and files stay.
 */
export interface RemoveProjectCommand {
  type: 'removeProject';
  projectId: string;
}

/**
 * What a tap on a shortcut asks for: a switch `on` or `off`, an app
 * `open`ed or `close`d, an action `run`; or Stop AI run gracefully
 * (`runWhenIdle`: each engine stopped once it's idle). Asking for what
 * already is (on when it's on) changes nothing. Answered with the new full
 * state, the shortcut busy until it's done.
 */
export type ShortcutDo =
  | 'on'
  | 'off'
  | 'open'
  | 'close'
  | 'run'
  | 'runWhenIdle';

/** Tap a shortcut (`POST /commands`). */
export interface ShortcutCommand {
  type: 'shortcut';
  shortcutId: string;
  do: ShortcutDo;
}

/**
 * Turn the thread watch on or off (`POST /commands`); saved in the PC app's
 * settings. Asking for what already is changes nothing. Answered with the
 * new full state.
 */
export interface SetThreadWatchCommand {
  type: 'setThreadWatch';
  on: boolean;
}

/**
 * Settle a thread in T3 Code (`POST /commands`), as T3 Code's own Settle
 * does. Answered with the full state once T3 Code has, or with a
 * `settleFailed` error saying why not (T3 Code refuses one still running
 * or waiting on the user).
 */
export interface SettleThreadCommand {
  type: 'settleThread';
  threadId: string;
}

/**
 * Close one of the heavy apps the resources list (`POST /commands`), named
 * by its `id` there: its windows are asked to close, as the user closing
 * them would; or, with `force`, its processes are ended at once, as Task
 * Manager's End task does. Answered with the full state, or with a
 * `badCommand` error saying why not (it has no window to ask; it isn't
 * running any more).
 */
export interface CloseAppCommand {
  type: 'closeApp';
  app: string;
  force?: boolean;
}

/**
 * Send the tabs of every Chrome window to OneTab, the Chrome extension
 * (`POST /commands`), by OneTab's "Send all tabs from all windows" shortcut
 * as set in Chrome: the button beside Chrome's line in the resources.
 * Answered with the full state once OneTab's page shows, or with a
 * `badCommand` error saying why not (no Chrome window; no shortcut set in
 * Chrome; OneTab didn't answer).
 */
export interface OneTabCommand {
  type: 'oneTab';
}

/**
 * Keep these as the words for dictation to get right, in place of the ones
 * before (`POST /commands`). Blank ones and repeats are dropped. Answered
 * with the new full state.
 */
export interface SetDictationWordsCommand {
  type: 'setDictationWords';
  words: string[];
}

/**
 * Add one word to the words for dictation to get right, the others kept
 * (`POST /commands`): written as `word`, and `heard`, if given, is what
 * dictation writes in its place ("mellow", for "Melo"), which it's swapped
 * for from now on. Answered with the new full state, where the word is a
 * line of `dictationWords` ("Melo = mellow"); or with a `badCommand` error
 * (no word; an equals sign, comma or line break in either).
 */
export interface AddDictationWordCommand {
  type: 'addDictationWord';
  word: string;
  heard?: string;
}

/**
 * Have dictations written in this style from now on, the phone's and the
 * PC's (`POST /commands`). Answered with the new full state.
 */
export interface SetDictationStyleCommand {
  type: 'setDictationStyle';
  style: DictationStyle;
}

/** Effective choices for future delegations. */
export type AgentProfile =
  | { inherit: true }
  | { provider: string; model: string; effort: string };

export interface LocalModel {
  engine: string;
  model: string;
}

export interface HostedModel {
  provider: string;
  model: string;
  efforts: string[];
}

export interface SkillInventory {
  revision: string;
  globalSkills: string[];
  projectSkills: string[];
  manual: string[];
  parked: string[];
  packs: { name: string; state: string; skills: string[] }[];
}
export interface AgentSettings {
  skills?: SkillInventory;
  projects: { id: string; name: string }[];
  projectId?: string;
  overrides: string[];
  hosted: HostedModel[];
  notices: string[];

  type: 'agentSettings';
  revision: string;
  reasoner: AgentProfile;
  worker: AgentProfile;
  tools: 'deterministic';
  local?: LocalModel;
  engines: {
    engine: string;
    device: string;
    status: string;
    models: { id: string; state?: string }[];
  }[];
  catalogUnavailable?: boolean;
}

export type AgentCommand = { projectId?: string } & (
  | { type: 'getAgentSettings'; skills?: boolean }
  | {
      type: 'setCollection';
      projectId: string;
      pack: string;
      enabled: boolean;
      revision: string;
    }
  | ({ type: 'setAgent'; revision: string } & (
      | { role: 'reasoner' | 'worker'; choice: 'inherit' }
      | {
          role: 'reasoner' | 'worker';
          choice: 'hosted';
          provider: string;
          model: string;
          effort: string;
        }
      | {
          role: 'reasoner' | 'worker' | 'local-ai';
          choice: 'clear';
          projectId: string;
        }
      | ({ role: 'local-ai'; choice: 'select' } & LocalModel)
      | { role: 'local-ai'; choice: 'unselect' }
    ))
);

/** What the phone app can ask the PC app to do. */
export type Command =
  | AgentCommand
  | SetDictationWordsCommand
  | AddDictationWordCommand
  | SetDictationStyleCommand
  | ShortcutCommand
  | SetThreadWatchCommand
  | SettleThreadCommand
  | CloseAppCommand
  | OneTabCommand
  | StartCommand
  | StopCommand
  | ScanCommand
  | ListFolderCommand
  | AddProjectCommand
  | AddProjectFolderCommand
  | RemoveProjectFolderCommand
  | HideFolderCommand
  | EditProjectCommand
  | ReorderProjectsCommand
  | RemoveProjectCommand;

/**
 * What the phone app sees, for the agent working on it (`POST /phone-log`,
 * while the phone's "Send diagnostics to the PC" is on): lines the PC app
 * adds to phone-log.txt in its data folder. [at] is when the phone saw it
 * (ISO 8601), [tag] what part of the app it's from.
 */
export interface PhoneLog {
  type: 'phoneLog';
  lines: { at: string; tag: string; text: string }[];
}

/** An error, with a code for the phone app and words for the user. */
export interface ErrorMessage {
  type: 'error';
  code:
    | 'refused'
    | 'notFound'
    | 'badRequest'
    | 'unknownProject'
    | 'alreadyRunning'
    | 'notRunning'
    | 'badCommand'
    | 'agentConflict'
    | 'agentUnavailable'
    | 'settingsBusy'
    | 'saveFailed'
    | 'unknownShortcut'
    | 'shortcutBusy'
    | 'pictureFailed'
    | 'lgResolutionFailed'
    | 'settleFailed';
  message: string;
}

// The picture: the `/picture` WebSocket, which carries WebRTC's set-up
// messages between the phone app and the PC app's picture sender, and the
// phone app's clicks and keys. The picture (the whole LG; the phone app
// zooms it) and sound themselves go by WebRTC, not over the WebSocket.

/** The PC app's offer: what it will send (WebRTC's session description). */
export interface PictureOffer {
  type: 'offer';
  sdp: string;
}

/** The phone app's answer to the offer: what it will take. */
export interface PictureAnswer {
  type: 'answer';
  sdp: string;
}

/**
 * An address one side can be reached at (WebRTC's ICE candidate), sent
 * either way. `sdpMid` and `sdpMLineIndex` say which media it's for.
 */
export interface PictureCandidate {
  type: 'candidate';
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
}

/**
 * A click on the LG, from a tap (`left`) or a long press (`right`) on the
 * picture: `x` and `y` are where, as fractions (0 to 1) of the whole LG,
 * from its top left. The phone app works them out from the view it shows.
 */
export interface PictureClick {
  type: 'click';
  x: number;
  y: number;
  button: 'left' | 'right';
}

/**
 * Hover mode's tap: the cursor moved to `x`, `y` on the LG (fractions), no
 * click, so a page's hover effects show.
 */
export interface PictureHover {
  type: 'hover';
  x: number;
  y: number;
}

/** Hover mode turned off: the cursor parked in the middle of the PC's other monitor (the HP). */
export interface PictureParkCursor {
  type: 'parkCursor';
}

/** Text typed on the phone, for the program with keyboard focus on the PC. */
export interface PictureText {
  type: 'text';
  text: string;
}

/** The keys the phone app can press on the PC, beside typed text. */
export const EXTENDED_KEYS = [
  'esc',
  'tab',
  'delete',
  'left',
  'up',
  'right',
  'down',
  'home',
  'end',
  'pageUp',
  'pageDown',
  'insert',
  'printScreen',
  'pause',
  'f1',
  'f2',
  'f3',
  'f4',
  'f5',
  'f6',
  'f7',
  'f8',
  'f9',
  'f10',
  'f11',
  'f12',
  // The PC's own volume (Windows' volume keys, whatever has focus).
  'volumeUp',
  'volumeDown',
  'volumeMute',
] as const;
/** The keys bar's extended keys, the F keys and the PC's volume keys. */
export type ExtendedKeyName = (typeof EXTENDED_KEYS)[number];
export const PICTURE_KEYS = ['enter', 'backspace', ...EXTENDED_KEYS] as const;
export type PictureKeyName = (typeof PICTURE_KEYS)[number];

/** The keys bar's sticky modifiers, in the order they're pressed. */
export const MODIFIERS = ['shift', 'ctrl', 'alt', 'win'] as const;
export type ModifierName = (typeof MODIFIERS)[number];

/**
 * A tap on a sticky modifier: on for the next key, shortcut, click, drag or
 * scroll ("once"); a second tap within 400 ms locks it (held down on the PC
 * until tapped off); a tap on one that's on turns it off.
 */
export interface PictureModifier {
  type: 'modifier';
  modifier: ModifierName;
}

/**
 * The zoom pad's click-mode button: a modifier held down on the PC
 * (`held`) or let go, whatever its state was (Shift held, Ctrl held).
 */
export interface PictureHoldModifier {
  type: 'holdModifier';
  modifier: ModifierName;
  held: boolean;
}

/** Each sticky modifier's state, to the viewer whenever one changes. */
export interface PictureModifiers {
  type: 'modifiers';
  shift: ModifierStateName;
  ctrl: ModifierStateName;
  alt: ModifierStateName;
  win: ModifierStateName;
}
export type ModifierStateName = 'off' | 'once' | 'locked';

/**
 * The keys bar's shortcuts (Copy, Paste and the shortcuts menu), each a
 * combination of keys, but `showLgDesktop` (the LG's windows minimized, or
 * brought back) and `closeExplorer` (every File Explorer window asked to
 * close), which the PC app does itself.
 */
export const SHORTCUTS = [
  'copy',
  'cut',
  'paste',
  'undo',
  'redo',
  'selectAll',
  'save',
  'find',
  'refresh',
  'fullScreen',
  'newTab',
  'closeTab',
  'reopenTab',
  'switchWindow',
  'closeWindow',
  'showLgDesktop',
  'fileExplorer',
  'closeExplorer',
  'taskManager',
  'screenshot',
  // The keys bar's play/pause: Windows' media command, to the app in focus.
  'playPause',
  // The keys bar's skip buttons, for the app in focus: 5 seconds back or
  // forward (tapped), back to the start or on to the next video (held).
  'back5',
  'forward5',
  'restart',
  'nextMedia',
  // Play/pause held: past the intro, by Crunchyroll's own skip button, or
  // VLC's next chapter.
  'skipIntro',
] as const;
export type ShortcutName = (typeof SHORTCUTS)[number];

/** The skip buttons among the shortcuts. */
export type SkipName = Extract<
  ShortcutName,
  'back5' | 'forward5' | 'restart' | 'nextMedia' | 'skipIntro'
>;

/** A shortcut, with the sticky modifiers that are on. */
export interface PictureShortcut {
  type: 'shortcut';
  shortcut: ShortcutName;
}

/** A key pressed `times` times (1 to 200) on the PC. */
export interface PictureKey {
  type: 'key';
  key: PictureKeyName;
  times: number;
}

/**
 * The zoom pad's scroll buttons: the mouse wheel turned `notches` notches
 * (1 to 10 either way; positive is up) at `x`, `y` on the LG (fractions).
 */
export interface PictureScroll {
  type: 'scroll';
  x: number;
  y: number;
  notches: number;
}

/**
 * A drag on the LG (drag mode): the left button goes down at the `start`,
 * the cursor follows each `move`, and the button comes up at the `end`.
 * `x` and `y` are fractions of the LG.
 */
export interface PictureDrag {
  type: 'drag';
  stage: 'start' | 'move' | 'end';
  x: number;
  y: number;
}

/**
 * The zoom pad's resolution buttons: the LG to 4K (3840 x 2160) or 5K2K
 * (5120 x 2160, its own), both at 165 Hz.
 */
export interface PictureLgResolution {
  type: 'lgResolution';
  mode: LgMode;
}

/**
 * The zoom pad's mic button: the phone's mic on (the phone sends it on the
 * picture's connection, and Windows' default mic becomes the virtual mic
 * the helper plays it into) or off (Windows' devices from before come
 * back). The helper's `senderStats` says when it's arriving (`mic`).
 */
export interface PictureMic {
  type: 'mic';
  on: boolean;
}

/**
 * The monitor the picture shows, taps land on and the window buttons
 * (quadrants, Place all, Fill) act on: the LG, or the HP (GLOSSARY.md).
 */
export const ACTIVE_MONITORS = ['lg', 'hp'] as const;
export type ActiveMonitor = (typeof ACTIVE_MONITORS)[number];

/**
 * The quadrant row's monitor switch: makes `monitor` the active monitor
 * (named outright, not "the other", so a repeat changes nothing). The HP:
 * turned to landscape if it's portrait, the LG kept at 5K2K. The LG: the HP
 * as it was. No window moves. Answered with `activeMonitor`, after a notice
 * if it went wrong.
 */
export interface PictureSetActiveMonitor {
  type: 'setActiveMonitor';
  monitor: ActiveMonitor;
}

/**
 * The active monitor now, after each `setActiveMonitor` (also one that
 * failed), and as a viewer joins while it's the HP (a viewer starts with
 * the LG).
 */
export interface PictureActiveMonitor {
  type: 'activeMonitor';
  monitor: ActiveMonitor;
}

// Routes for programs on this PC (contract/README.md), on the PC-local
// listener (127.0.0.1) only. Plain objects, untagged: each route has one
// shape each way.

/**
 * `GET /pc/active-monitor`'s answer (`pc/active-monitor.json`), and
 * `POST /pc/active-monitor`'s body (`pc/set-active-monitor.json`): the
 * active monitor now, or the one asked for.
 */
export interface PcActiveMonitor {
  monitor: ActiveMonitor;
}

/**
 * `POST /pc/active-monitor`'s answer: the active monitor after the switch,
 * the same switch as the picture's and the home grid's
 * (`pc/active-monitor-changed.json`). When it couldn't switch, `problem` is
 * the notice the user was shown (`pc/active-monitor-failed.json`); asking
 * for the one active already changes nothing and has none.
 */
export type PcActiveMonitorSwitched =
  | { monitor: ActiveMonitor; changed: true }
  | { monitor: ActiveMonitor; changed: false; problem?: string };

/** The LG's two resolutions, by name, with their sizes. */
export const LG_MODES = {
  '4k': { width: 3840, height: 2160, refreshRate: 165 },
  '5k2k': { width: 5120, height: 2160, refreshRate: 165 },
} as const;
/** One of `LG_MODES`' names. (`keyof typeof`: its keys, as a type.) */
export type LgMode = keyof typeof LG_MODES;

/**
 * The LG's size now in real pixels, to the viewer: when it joins and after
 * its resolution changes, so the zoom pad lights the button it's at.
 */
export interface PictureLg {
  type: 'lg';
  width: number;
  height: number;
}

/** The LG's four quarters, each of which can have an app. */
export const QUADRANTS = [
  'topLeft',
  'topRight',
  'bottomLeft',
  'bottomRight',
] as const;
export type Quadrant = (typeof QUADRANTS)[number];

/**
 * A quadrant button: the quadrant's app brought forward to fill its quarter
 * of the LG, in front with keyboard focus (started first if it has no
 * window open). The phone app shows that quadrant itself. One full screen
 * on the LG is left so, answered with `quadrantFullScreen`.
 */
export interface PictureQuadrantApp {
  type: 'quadrantApp';
  quadrant: Quadrant;
}

/**
 * The quadrant's app just asked for is full screen on the LG, and was only
 * brought to the front: the phone app shows the whole LG.
 */
export interface PictureQuadrantFullScreen {
  type: 'quadrantFullScreen';
  quadrant: Quadrant;
}

/**
 * The whole-LG button: the front-most program window on the LG gets
 * keyboard focus (the phone app shows the whole LG itself), so the media
 * buttons act on it.
 */
export interface PictureFocusLgFront {
  type: 'focusLgFront';
}

/** The zoom pad's middle button: where is the window in focus? (`focusedWindow`) */
export interface PictureAskFocusedWindow {
  type: 'askFocusedWindow';
}

/**
 * The middle of the window in focus, as fractions of the LG (null when no
 * window has focus, or its middle isn't on the LG), for the phone app to
 * centre its view on.
 */
export interface PictureFocusedWindow {
  type: 'focusedWindow';
  middle: { x: number; y: number } | null;
}

/**
 * Asked as Hermit Purple opens on the phone: is the front-most program on
 * the LG full screen? (`lgFullScreen`)
 */
export interface PictureAskLgFullScreen {
  type: 'askLgFullScreen';
}

/**
 * Whether the front-most program on the LG is full screen there: the phone
 * app then shows the whole LG. Said at once if it is; if not, after a
 * moment, in case the LG's resolution has only just changed.
 */
export interface PictureLgFullScreen {
  type: 'lgFullScreen';
  fullScreen: boolean;
}

/**
 * The Fill button, for the program window in focus, a step a tap: maximized
 * on the LG; then, once it is, full screen by its full-screen key (F11, or
 * F in Chrome and VLC); then, once it's full screen, out of it again. A
 * stream being watched in Discord goes full screen at the first tap.
 */
export interface PictureFill {
  type: 'fill';
}

/** Place all: every quadrant's app brought forward in turn, as its button does. */
export interface PicturePlaceAll {
  type: 'placeAll';
}

/**
 * Asks for the Quadrants' apps panel's contents: answered with
 * `quadrantChoices`, `webAddresses`, `watchHistory` and, once looked up,
 * `protonVpn`.
 */
export interface PictureAskQuadrantChoices {
  type: 'askQuadrantChoices';
}

/**
 * Picks a quadrant's app: the `exe` of a program open now (or the
 * quadrant's own app), or null for none. Answered with `quadrantChoices`.
 */
export interface PictureSetQuadrantApp {
  type: 'setQuadrantApp';
  quadrant: Quadrant;
  exe: string | null;
}

/** A program with a window open on the PC, to pick a quadrant's app from. */
export interface OpenProgramInfo {
  exe: string;
  /** The file name without `.exe`: "Discord", "chrome". */
  name: string;
  /** Its front-most window's title, to tell it by. */
  title: string;
}

/**
 * A quadrant's app: its name, its program's `exe` (the open program's own
 * path while it's `open`, so it matches one of the programs listed), and
 * whether it has a window open.
 */
export interface QuadrantAppInfo {
  name: string;
  exe: string;
  open: boolean;
}

/** The quadrants' apps (null: none) and the programs open now, front first. */
export interface QuadrantChoices {
  type: 'quadrantChoices';
  quadrants: Record<Quadrant, QuadrantAppInfo | null>;
  programs: OpenProgramInfo[];
}

/** Something to tell the user over the picture ("Starting Discord…"). */
export interface PictureNotice {
  type: 'notice';
  message: string;
}

/** A saved web address: its `id`, `name`, and `url` (always plain http or https). */
export interface WebAddressInfo {
  id: string;
  name: string;
  url: string;
}

/** The saved web addresses, in order, whenever asked or changed. */
export interface PictureWebAddresses {
  type: 'webAddresses';
  addresses: WebAddressInfo[];
}

/**
 * Opens what was typed (`address`, tidied by the PC app) in Chrome as a new
 * tab; saved first with `name` if `save` (a blank name becomes the address).
 */
export interface PictureOpenWebAddress {
  type: 'openWebAddress';
  address: string;
  save: boolean;
  name: string;
}

/** Removes a saved web address. */
export interface PictureRemoveWebAddress {
  type: 'removeWebAddress';
  id: string;
}

/** Whether Proton VPN is installed and running (its app or its service). */
export interface PictureProtonVpn {
  type: 'protonVpn';
  installed: boolean;
  running: boolean;
}

/** Proton VPN's row: `start` (its window then goes to the middle of the HP) or `quit` (disconnecting it). */
export interface PictureProtonVpnDo {
  type: 'protonVpnDo';
  do: 'start' | 'quit';
}

/** A video played in VLC: its `file`, VLC's `name` for it, and when (ISO). */
export interface WatchedVideo {
  file: string;
  name: string;
  watchedAt: string;
}

/** The last videos played in VLC (at most 20), newest first. */
export interface PictureWatchHistory {
  type: 'watchHistory';
  videos: WatchedVideo[];
}

/** Plays a video from the watch history again in VLC (only one in it). */
export interface PicturePlayWatched {
  type: 'playWatched';
  file: string;
}

/** One of VLC's audio or subtitle tracks: VLC's id (-1 is Disable), its menu name, and whether it's playing. */
export interface VlcTrack {
  id: number;
  name: string;
  playing: boolean;
}

/**
 * What the VLC panel shows: VLC not answering (`noVlc`: not running, or
 * its rc interface off), nothing open in it, or the open video's file
 * name, tracks and volume (percent; absent if VLC didn't say).
 */
export interface PictureVlc {
  type: 'vlc';
  state: 'noVlc' | 'nothingOpen' | 'open';
  file?: string;
  audio?: VlcTrack[];
  subtitles?: VlcTrack[];
  volume?: number;
}

/** VLC's volume after a volume button (percent). */
export interface PictureVlcVolume {
  type: 'vlcVolume';
  volume: number;
}

/** The VLC panel's buttons. */
export const VLC_BUTTONS = [
  'back5',
  'playPause',
  'forward5',
  'volumeDown',
  'volumeUp',
  'openFile',
  'openFiles',
  'enqueue',
  'close',
  'previousVideo',
  'previousChapter',
  'nextChapter',
  'nextVideo',
] as const;
export type VlcButtonName = (typeof VLC_BUTTONS)[number];

/** Asks for VLC's state (`vlc`). */
export interface PictureAskVlc {
  type: 'askVlc';
}

/** A VLC panel button; answered with `vlc`, `vlcVolume`, or nothing (play/pause, the jumps, chapters). */
export interface PictureVlcButton {
  type: 'vlcButton';
  button: VlcButtonName;
}

/** Picks an audio or subtitle track by VLC's id; answered with `vlc`. */
export interface PictureVlcTrack {
  type: 'vlcTrack';
  kind: 'audio' | 'subtitles';
  id: number;
}

/** A title in the video library: a folder with videos in it, or a video (a film). */
export interface LibraryTitle {
  path: string;
  /** Its tidied name. */
  name: string;
  /** How many videos it has. */
  videos: number;
  /** When it was made (downloaded), ISO. */
  addedAt: string;
}

/** The video after the last one watched, in its folder. */
export interface UpNext {
  file: string;
  name: string;
  title: string;
}

/** Asks for the video library (`videoLibrary`). */
export interface PictureAskLibrary {
  type: 'askLibrary';
}

/** The video library: its titles (or `found` false with no videos folder) and what's up next. */
export interface PictureVideoLibrary {
  type: 'videoLibrary';
  folder: string;
  found: boolean;
  titles: LibraryTitle[];
  upNext?: UpNext;
}

/** Asks for a title's videos (`titleVideos`). */
export interface PictureAskTitle {
  type: 'askTitle';
  path: string;
}

/** A video in a title, in order: tidied name, its subfolder's heading (`''` for none), watched or not. */
export interface LibraryVideo {
  file: string;
  name: string;
  group: string;
  watched: boolean;
}

/** A title's videos, in order. */
export interface PictureTitleVideos {
  type: 'titleVideos';
  path: string;
  videos: LibraryVideo[];
}

/** Plays a video from the library in VLC, with the videos after it in its folder queued. */
export interface PicturePlayFromLibrary {
  type: 'playFromLibrary';
  file: string;
}

/**
 * The app in focus on the PC, to the viewer whenever it changes (and when
 * the viewer joins): its program's `name` (no `.exe`), its `exe`, and its
 * icon as a PNG in base64 (null if it couldn't be read); `null` fields all
 * round with no app in focus. The phone's app button follows it. While
 * Chrome shows Crunchyroll, `site` says so (left out otherwise), so the
 * phone app can offer its dubs and subtitles.
 */
export interface PictureFocusedApp {
  type: 'focusedApp';
  name: string | null;
  exe: string | null;
  icon: string | null;
  site?: 'crunchyroll';
}

/** The apps whose logos the phone shows on their menus' buttons. */
export const LOGO_APPS = [
  'chrome',
  'discord',
  'explorer',
  'vlc',
  'qbittorrent',
] as const;
export type LogoApp = (typeof LOGO_APPS)[number];

/**
 * The logos of the apps with menus, each its program's icon as a PNG in
 * base64 (null if it isn't installed or has none), once the viewer asks
 * for the app in focus, for their menus' buttons.
 */
export interface PictureAppIcons {
  type: 'appIcons';
  icons: Record<LogoApp, string | null>;
}

/**
 * Asks the PC app to tell the viewer the app in focus now (`focusedApp`),
 * and from then on whenever it changes, while it's the viewer; the apps'
 * logos (`appIcons`) come once, after the first.
 */
export interface PictureWatchFocusedApp {
  type: 'watchFocusedApp';
}

/**
 * File Explorer's menu, whenever asked or changed: the folder shortcuts
 * (`folders`), and the folders of the videos last watched in VLC
 * (`recent`: at most 5, newest first, each once, only ones still there).
 */
export interface PictureExplorerFolders {
  type: 'explorerFolders';
  folders: string[];
  recent: string[];
}

/** Asks for the folder shortcuts (`explorerFolders`). */
export interface PictureAskExplorerFolders {
  type: 'askExplorerFolders';
}

/**
 * Adds a folder shortcut: `folder` (a full path that exists), or, without
 * one, the folder the File Explorer window in focus shows.
 */
export interface PictureAddExplorerFolder {
  type: 'addExplorerFolder';
  folder?: string;
}

/** Removes a folder shortcut. */
export interface PictureRemoveExplorerFolder {
  type: 'removeExplorerFolder';
  folder: string;
}

/**
 * Opens a folder shortcut: in the File Explorer window in focus, or a new
 * one when none is (only a saved one).
 */
export interface PictureOpenExplorerFolder {
  type: 'openExplorerFolder';
  folder: string;
}

/**
 * Plays the files selected in the File Explorer window in focus in VLC, in
 * watch order (by name, numbers by value): the first now, the rest queued.
 */
export interface PicturePlayExplorerSelection {
  type: 'playExplorerSelection';
}

/** Discord's menu's actions. */
export const DISCORD_ACTIONS = [
  'mute',
  'deafen',
  'online',
  'idle',
  'doNotDisturb',
  'invisible',
  'goLiveChrome',
  'goLiveVlc',
  'reconnect',
  'disconnect',
] as const;
export type DiscordAction = (typeof DISCORD_ACTIONS)[number];

/** Asks whether Discord is muted and deafened (`discordVoice`). */
export interface PictureAskDiscord {
  type: 'askDiscord';
}

/**
 * Discord's menu: Mute or Deafen (toggled, answered with `discordVoice`),
 * a status, Go Live with Chrome's or VLC's window, Reconnect (joins the
 * voice channel Discord was last seen in) or Disconnect (leaves the one
 * it's in); answered with a notice when there's something to say.
 */
export interface PictureDiscord {
  type: 'discord';
  do: DiscordAction;
}

/** Whether Discord is `found`, `muted` and `deafened` (null: couldn't tell). */
export interface PictureDiscordVoice {
  type: 'discordVoice';
  found: boolean;
  muted: boolean | null;
  deafened: boolean | null;
}

/**
 * Asks for the people in Discord's call (`discordCall`), through Discord's
 * local API; with `approve`, Discord first asks the user (in its window)
 * to let Iris's Discord app in, if it hasn't yet.
 */
export interface PictureAskDiscordCall {
  type: 'askDiscordCall';
  approve?: boolean;
}

/**
 * Sets one person's `volume` (Discord's percent, 0 to 200) or mute
 * (`muted`), as this PC hears them; answered with `discordCall`.
 */
export interface PictureSetDiscordPerson {
  type: 'setDiscordPerson';
  id: string;
  volume?: number;
  muted?: boolean;
}

/** One person in Discord's call: Discord's id, their name, and how this PC hears them. */
export interface DiscordCallPerson {
  id: string;
  name: string;
  /** Discord's percent, 0 to 200 (100 as they are). */
  volume: number;
  muted: boolean;
}

/**
 * Discord's call: `inCall` (with its channel's name and the people in it,
 * the user left out), `notInVoice`, `noDiscord` (Discord isn't running),
 * `notSetUp` (no Discord app's id and secret in `discord-api.json`),
 * `needsApproval` (Discord hasn't let the app in yet), `approving` (Discord
 * is asking the user now), or `failed`.
 */
export interface DiscordCall {
  state:
    | 'inCall'
    | 'notInVoice'
    | 'noDiscord'
    | 'notSetUp'
    | 'needsApproval'
    | 'approving'
    | 'failed';
  channel: string | null;
  people: DiscordCallPerson[];
}

export interface PictureDiscordCall extends DiscordCall {
  type: 'discordCall';
}

/**
 * Asks for the streams in Discord's call (`discordStreams`). With `show`
 * (the menu's Streams just opened), Discord opens the call's page first if
 * it shows another, and the volumes are read afresh.
 */
export interface PictureAskDiscordStreams {
  type: 'askDiscordStreams';
  show?: boolean;
}

/** What can be done with Discord's streams. */
export const DISCORD_STREAMS_ACTIONS = ['watch', 'close'] as const;
export type DiscordStreamsAction = (typeof DISCORD_STREAMS_ACTIONS)[number];

/**
 * Watches just `streams` (by their `id`): one fills the LG, several show
 * together on the call's page; or closes them, back to the call's page.
 * Answered with `discordStreams`, after a notice if it went wrong.
 */
export interface PictureDiscordStreamsDo {
  type: 'discordStreamsDo';
  do: DiscordStreamsAction;
  streams: string[];
}

/** Sets a watched stream's `volume` (Discord's percent, 0 to 200); answered with `discordStreams`. */
export interface PictureSetDiscordStream {
  type: 'setDiscordStream';
  id: string;
  volume: number;
}

/** A stream in Discord's call. */
export interface DiscordStream {
  /** The streamer's username, which names it in Discord's window. */
  id: string;
  /** Their name as Discord shows it. */
  name: string;
  watching: boolean;
  /** Discord's percent, 0 to 200 (0 muted); null while it isn't watched, or couldn't be read. */
  volume: number | null;
}

/**
 * The streams in Discord's call, by name, the user's own left out:
 * `inCall`, `notInVoice`, `noDiscord` (Discord isn't running),
 * `notShown` (its window shows something other than the call) or
 * `failed`.
 */
export interface DiscordStreams {
  state: 'inCall' | 'notInVoice' | 'noDiscord' | 'notShown' | 'failed';
  streams: DiscordStream[];
}

export interface PictureDiscordStreams extends DiscordStreams {
  type: 'discordStreams';
}

/**
 * Asks for the voice channels of the servers the user joined most recently
 * (`discordServers`).
 */
export interface PictureAskDiscordServers {
  type: 'askDiscordServers';
}

/**
 * Joins one of those voice channels, as Reconnect does; `link` must be one
 * `discordServers` listed (any other gets a notice). Answered with
 * `discordServers` again.
 */
export interface PictureDiscordJoin {
  type: 'discordJoin';
  link: string;
}

/** A server's voice channel the user joined: its name, the server's and its web address. */
export interface DiscordServerChannel {
  channel: string;
  server: string;
  link: string;
}

/**
 * The voice channels of the last 5 servers joined, one per server, newest
 * first (empty before any; calls aren't kept).
 */
export interface PictureDiscordServers {
  type: 'discordServers';
  servers: DiscordServerChannel[];
}

/** Asks whether Chrome's graphics acceleration is on (`chromeGpu`). */
export interface PictureAskChromeGpu {
  type: 'askChromeGpu';
}

/**
 * Turns Chrome's graphics acceleration on or off: Chrome quits as its
 * Exit does, the setting changes, and Chrome starts again with its tabs;
 * answered with notices and `chromeGpu`.
 */
export interface PictureSetChromeGpu {
  type: 'setChromeGpu';
  on: boolean;
}

/** Whether Chrome's graphics acceleration is on; null without Chrome's settings. */
export interface PictureChromeGpu {
  type: 'chromeGpu';
  on: boolean | null;
}

/** One of Crunchyroll's dubs or subtitles, by its language's name there, and whether it's the one playing. */
export interface CrunchyrollTrack {
  name: string;
  playing: boolean;
}

/**
 * Crunchyroll's dubs (`audio`) and subtitles, for the episode open in
 * Chrome; `noPlayer` (and none of either) if there's none.
 */
export interface PictureCrunchyroll {
  type: 'crunchyroll';
  state: 'noPlayer' | 'open';
  audio: CrunchyrollTrack[];
  subtitles: CrunchyrollTrack[];
}

/** Asks for Crunchyroll's dubs and subtitles (`crunchyroll`); its player's menu opens for a moment. */
export interface PictureAskCrunchyroll {
  type: 'askCrunchyroll';
}

/** Picks a dub or subtitles in Crunchyroll's player by name; answered with `crunchyroll`. */
export interface PictureCrunchyrollTrack {
  type: 'crunchyrollTrack';
  kind: 'audio' | 'subtitles';
  name: string;
}

/** qBittorrent's menu's actions. */
export const QBITTORRENT_ACTIONS = [
  'show',
  'backToChrome',
  'stop',
  'pause',
  'resume',
  'openLatest',
  'quit',
] as const;
export type QbittorrentAction = (typeof QBITTORRENT_ACTIONS)[number];

/**
 * Asks for qBittorrent's state (`qbittorrent`) and Proton VPN's
 * (`protonVpn`); with `torrentsOnly` (the menu's refresh every few
 * seconds), qBittorrent's alone.
 */
export interface PictureAskQbittorrent {
  type: 'askQbittorrent';
  torrentsOnly?: boolean;
}

/** A torrent downloading: its name, how much is done (0 to 1), and its speed in bytes a second. */
export interface DownloadingTorrent {
  name: string;
  progress: number;
  speed: number;
}

/**
 * qBittorrent's menu: `show` (qBittorrent in Chrome's quadrant, started if
 * need be), `backToChrome` (Chrome's quadrant's app brought back), `stop`
 * (every torrent not stopped, stopped), `pause` (the same, the PC app
 * noting which and when), `resume` (those it paused in the last 24 hours
 * started again), `openLatest` (the folder of the torrent that finished
 * downloading last, in File Explorer) or `quit` (qBittorrent quits, not
 * to the tray); answered with notices and `qbittorrent`.
 */
export interface PictureQbittorrentDo {
  type: 'qbittorrentDo';
  do: QbittorrentAction;
}

/**
 * How qBittorrent stands: not installed, not running, running without its
 * Web UI answering (so Iris can't see its torrents), or running; then how
 * many torrents aren't stopped (`active`), how many Pause stopped in the
 * last 24 hours that are still stopped (`resumable`), and the name of the
 * one that finished downloading last (`latest`, null for none); and the
 * torrents downloading now (not stopped and not finished), in
 * qBittorrent's order.
 */
export interface PictureQbittorrent {
  type: 'qbittorrent';
  state: 'notInstalled' | 'notRunning' | 'noWebUi' | 'running';
  active: number;
  resumable: number;
  latest: string | null;
  downloading: DownloadingTorrent[];
}

/** The Picture page's controls for the LG's apps, which answer with notices. */
export type PictureAppControl =
  | PictureQuadrantApp
  | PictureFocusLgFront
  | PictureAskFocusedWindow
  | PictureAskLgFullScreen
  | PictureFill
  | PicturePlaceAll
  | PictureAskQuadrantChoices
  | PictureSetQuadrantApp
  | PictureOpenWebAddress
  | PictureRemoveWebAddress
  | PictureProtonVpnDo
  | PicturePlayWatched
  | PictureAskVlc
  | PictureVlcButton
  | PictureVlcTrack
  | PictureAskLibrary
  | PictureAskTitle
  | PicturePlayFromLibrary
  | PictureAskExplorerFolders
  | PictureAddExplorerFolder
  | PictureRemoveExplorerFolder
  | PictureOpenExplorerFolder
  | PicturePlayExplorerSelection
  | PictureAskDiscord
  | PictureDiscord
  | PictureAskDiscordCall
  | PictureSetDiscordPerson
  | PictureAskDiscordStreams
  | PictureDiscordStreamsDo
  | PictureSetDiscordStream
  | PictureAskDiscordServers
  | PictureDiscordJoin
  | PictureAskChromeGpu
  | PictureSetChromeGpu
  | PictureAskCrunchyroll
  | PictureCrunchyrollTrack
  | PictureAskQbittorrent
  | PictureQbittorrentDo;

/** What the phone app does on the PC through the picture: clicks and keys. */
export type PictureInput =
  | PictureClick
  | PictureHover
  | PictureParkCursor
  | PictureText
  | PictureKey
  | PictureShortcut
  | PictureModifier
  | PictureHoldModifier
  | PictureScroll
  | PictureDrag
  | PictureLgResolution;

/**
 * What the PC app's encoder is doing, once a second while connected, for
 * the phone app's readout: the encoder's name, the size and rate sent, the
 * time to encode a frame, what's holding it back (WebRTC's
 * `qualityLimitationReason`: none, bandwidth, cpu or other), whether
 * the sound goes in stereo (`none` without sound), and whether the phone's
 * mic is arriving and playing into the virtual mic (`mic`; only the
 * picture helper says, so it's left out when Chromium sends).
 */
export interface SenderStats {
  type: 'senderStats';
  encoder: string;
  width: number;
  height: number;
  fps: number;
  mbps: number;
  encodeMs: number;
  limitedBy: string;
  sound: 'stereo' | 'mono' | 'none';
  mic?: boolean;
}

/** What the phone app sends on `/picture` for the picture sender. */
export type PictureToSender = PictureAnswer | PictureCandidate;

/** What the phone app sends on `/picture`. */
export type PictureFromPhone =
  | PictureToSender
  | PictureInput
  | PictureMic
  | PictureSetActiveMonitor
  | PictureAppControl
  | PictureWatchFocusedApp;

/** What the PC app sends on `/picture`. */
export type PictureFromPc =
  | PictureOffer
  | PictureCandidate
  | SenderStats
  | PictureLg
  | PictureActiveMonitor
  | QuadrantChoices
  | PictureQuadrantFullScreen
  | PictureLgFullScreen
  | PictureFocusedWindow
  | PictureFocusedApp
  | PictureAppIcons
  | PictureExplorerFolders
  | PictureDiscordVoice
  | PictureDiscordCall
  | PictureDiscordStreams
  | PictureDiscordServers
  | PictureChromeGpu
  | PictureCrunchyroll
  | PictureQbittorrent
  | PictureWebAddresses
  | PictureProtonVpn
  | PictureWatchHistory
  | PictureVlc
  | PictureVlcVolume
  | PictureVideoLibrary
  | PictureTitleVideos
  | PictureNotice
  | PictureModifiers
  | ErrorMessage;

/** Why the picture can't be sent, in words for the user. */
export const pictureFailed = (reason: string): ErrorMessage => ({
  type: 'error',
  code: 'pictureFailed',
  message: `The PC app couldn't send the picture: ${reason}`,
});

/** Why the LG's resolution wasn't changed, in words for the user. */
export const lgResolutionFailed = (reason: string): ErrorMessage => ({
  type: 'error',
  code: 'lgResolutionFailed',
  message: `The LG's resolution wasn't changed: ${reason}`,
});

export const UNKNOWN_SHORTCUT: ErrorMessage = {
  type: 'error',
  code: 'unknownShortcut',
  message: "The PC app doesn't have that shortcut any more.",
};

export const SHORTCUT_BUSY: ErrorMessage = {
  type: 'error',
  code: 'shortcutBusy',
  message:
    'That shortcut is still busy with the last tap. Try again once it has finished.',
};

export const WRONG_FOR_SHORTCUT: ErrorMessage = {
  type: 'error',
  code: 'badCommand',
  message:
    "That shortcut can't do that: a switch turns on and off, an app opens and closes, an action runs.",
};

// A `badCommand` error with these words: a project or project folder that
// can't be added or removed as asked.
const badCommand = (message: string): ErrorMessage => ({
  type: 'error',
  code: 'badCommand',
  message,
});

/** Close app, for an app that has gone (or was never one to close). */
export const APP_NOT_RUNNING = badCommand("That app isn't running any more.");

/** A word for dictation that can't be a line of the user's list. */
export const NOT_A_WORD = badCommand(
  "That can't be added: type a word, without an equals sign or a comma in it.",
);

/** Close app, for an app with no window: only Force close can end it. */
export const noWindowToClose = (name: string) =>
  badCommand(
    `${name} has no window to ask to close. Press Force close to end it.`,
  );

/** OneTab's button, when it didn't send the tabs: why not, by its outcome. */
export const ONETAB_PROBLEMS = {
  noChrome: badCommand('Chrome has no window open.'),
  noShortcut: badCommand(
    'Chrome has no shortcut for OneTab\'s "Send all tabs from all windows". Set one at chrome://extensions/shortcuts.',
  ),
  unpressable: badCommand(
    "Chrome's shortcut for OneTab's \"Send all tabs from all windows\" uses a key Iris can't press. Set one like Alt+Shift+2 at chrome://extensions/shortcuts.",
  ),
  noFocus: badCommand("Chrome's window wouldn't come to the front."),
  noAnswer: badCommand("OneTab didn't answer its shortcut in Chrome."),
};

export const NO_COMMAND = badCommand(
  'A project needs a command that starts it.',
);

export const NOT_A_WEB_ADDRESS = badCommand(
  'A web address starts with http:// or https:// and has no spaces (e.g. http://100.112.64.125:8000/).',
);

export const NOT_A_FULL_PATH = badCommand(
  "Give the folder's full path on the PC, starting with its drive (e.g. C:\\AI\\mobile-novels).",
);

export const NO_SUCH_FOLDER = badCommand(
  "That folder doesn't exist on the PC.",
);

export const CANT_OPEN_FOLDER = badCommand(
  "Windows won't let the PC app look inside that folder.",
);

export const FOLDER_TAKEN = badCommand(
  'That folder is already a project in Iris, which keeps one project per folder.',
);

export const FOLDER_LISTED = badCommand(
  'That folder is already one of the project folders.',
);

export const FOLDER_NOT_LISTED = badCommand(
  "That folder isn't one of the project folders.",
);

export const SETTINGS_BUSY: ErrorMessage = {
  type: 'error',
  code: 'settingsBusy',
  message:
    "The PC app's settings.json can't be read just now: it may be open in an editor on the PC. Finish editing it, then try again.",
};

export const SAVE_FAILED: ErrorMessage = {
  type: 'error',
  code: 'saveFailed',
  message:
    "The PC app couldn't save its settings (settings.json in its data folder), so nothing changed. Is the file read-only, or the disk full?",
};

/**
 * A `saveFailed` error for a settings file whose list at `key` isn't a list
 * (edited by hand): the PC app leaves it for the user to fix rather than
 * writing over it.
 */
export const notAList = (key: string): ErrorMessage => ({
  type: 'error',
  code: 'saveFailed',
  message: `In the PC app's settings.json, "${key}" isn't a list, so the PC app won't change it. Fix it on the PC (in the app's data folder), then try again.`,
});

export const REFUSED: ErrorMessage = {
  type: 'error',
  code: 'refused',
  message:
    "This device isn't allowed to use Iris. Only the phone picked in the PC app's settings is let in.",
};

export const BAD_REQUEST: ErrorMessage = {
  type: 'error',
  code: 'badRequest',
  message: "The PC app couldn't read that command.",
};

export const UNKNOWN_PROJECT: ErrorMessage = {
  type: 'error',
  code: 'unknownProject',
  message: "The PC app doesn't have that project any more.",
};

export const ALREADY_RUNNING: ErrorMessage = {
  type: 'error',
  code: 'alreadyRunning',
  message: 'That project is already running or starting.',
};

export const NOT_RUNNING: ErrorMessage = {
  type: 'error',
  code: 'notRunning',
  message: "That project isn't running, so there's nothing to stop.",
};
