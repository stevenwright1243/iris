// The Windows port: the one interface between Iris core (and the server) and
// the operating system, Tailscale and T3 Code. Tests use a fake; the real
// one is in real-windows-port.ts (its T3 Code part in t3-code.ts).
import type {
  DiscordAction,
  DiscordCall,
  DiscordInfo,
  DiscordStreams,
  DiscordStreamsAction,
  OpenProgramInfo,
  Quadrant,
  SkipName,
  VlcButtonName,
} from './contract';
import type { CrunchyrollTracks } from './apps/crunchyroll/crunchyroll';
import type { DiscordVoice, VoiceChannelSeen } from './discord';
import type { KeyPress } from './keys';
import type { VlcState } from './vlc';

/** A rectangle on the desktop, in real pixels (Windows' own, not scaled). */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A torrent in qBittorrent, as its Web UI lists it. */
export interface Torrent {
  hash: string;
  name: string;
  /** qBittorrent's word for where it is: `downloading`, `stalledUP`, `stoppedDL`... */
  state: string;
  /** What it downloaded: its own folder, or for a single file, that file. */
  contentPath: string;
  /** When it finished downloading, in seconds since 1970; -1 until it has. */
  completedOn: number;
  /** How much of it is downloaded, 0 to 1. */
  progress: number;
  /** How fast it's downloading now, in bytes a second. */
  downloadSpeed: number;
}

/** A device on the tailnet, as Tailscale names it. */
export interface TailnetDevice {
  /** Tailscale's stable device id (e.g. `nXXXXXXCNTRL`), which never changes. */
  id: string;
  /** The device's name on the tailnet (e.g. `stevens-s24`). */
  name: string;
}

/** A device on the tailnet as Tailscale's device list gives it. */
export interface TailnetPeer extends TailnetDevice {
  /** The name the device gives itself (e.g. `Steven's S24+`). */
  hostName: string;
  /** Its operating system as Tailscale says it (`android`, `windows`...). */
  os: string;
  /** Whether Tailscale sees it connected just now. */
  online: boolean;
}

/** A process running on the PC, as Windows' process list gives it. */
export interface ProcessInfo {
  /** The process id (Windows reuses them once a process has gone). */
  id: number;
  /** The id of the process that started it (which may have gone since). */
  parentId: number;
  /** The program's full path; missing when Windows won't say (elevated). */
  path?: string;
  /** The command line it was started with, when Windows gives one. */
  commandLine?: string;
  /** When it started, in milliseconds since 1970 (with the id, unique). */
  created: number;
  /** How much RAM it holds now (its working set), in MiB, when Windows says. */
  memoryMiB?: number;
}

/** Memory in use, in MiB (see `memoryUse`). */
export interface MemoryUse {
  ramUsedMiB: number;
  ramTotalMiB: number;
  /** The graphics card's; none when nvidia-smi can't say. */
  gpuUsedMiB?: number;
  gpuTotalMiB?: number;
}

/** A command the PC app has started. */
export interface StartedCommand {
  /** The process id of the `cmd.exe` running it: the root of its tree. */
  id: number;
  /** Resolves with its exit code when that `cmd.exe` ends (null if killed). */
  exited: Promise<number | null>;
}

/**
 * A thread in T3 Code (one conversation with a coding agent), reduced to
 * what Iris core judges it by.
 */
/** One of Windows' media sessions, as `mediaSessions` reads it. */
export interface MediaSession {
  /** The app's id in Windows: "Chrome", "MSEdge", "SpotifyAB.SpotifyMusic_…!Spotify"... */
  app: string;
  title: string;
  artist: string;
  /** Windows' word for it: "Playing", "Paused", "Stopped", "Opened", "Changing", "Closed". */
  status: string;
}

export interface T3Thread {
  id: string;
  title: string;
  /** Its project's title in T3 Code; `''` if T3 Code names none. */
  project: string;
  /** T3 Code's own word for where it is: `running`, `completed`, `failed`... */
  status: string;
  /** Its latest run's id, once it has had one. */
  runId?: string;
  /** When its latest run ended (an ISO time), if it has. */
  endedAt?: string;
  /** Its last error, in T3 Code's words, if it has one. */
  error?: string;
  /**
   * What it's waiting on the user for (a question, an approval), if
   * anything. A helper's question isn't one: the thread that started it
   * answers that.
   */
  request?: { id: string; at: string };
  /**
   * Whether it will go on by itself: it has background tasks still going,
   * or waits on another thread.
   */
  moreToCome: boolean;
  /** Whether another thread started it as its helper. */
  subagent: boolean;
  /** The id of the thread that started it, for a helper. */
  startedBy?: string;
  /** Whether the user has settled it (put it away); left out if not. */
  settled?: true;
  /** Its own page in T3 Code's web app (https), when that can be worked out. */
  link?: string;
}

/**
 * T3 Code's threads as just read, or why they couldn't be, in words for the
 * user. (`|`: one or the other.)
 */
export type ThreadsRead =
  | { ok: true; threads: T3Thread[] }
  | { ok: false; problem: string };

/** Whether T3 Code settled a thread, or why not, in words for the user. */
export type ThreadSettled = { ok: true } | { ok: false; problem: string };

/** One message of a thread: who wrote it (`user`, `assistant`...) and what. */
export interface ThreadMessage {
  role: string;
  text: string;
}

/**
 * How OneTab's button went: `sent`; or no Chrome window open (`noChrome`),
 * no shortcut set in Chrome for it (`noShortcut`), one with a key the PC
 * app can't press (`unpressable`), the window wouldn't come forward
 * (`noFocus`), or OneTab's page never showed (`noAnswer`).
 */
export type OneTabOutcome =
  | 'sent'
  | 'noChrome'
  | 'noShortcut'
  | 'unpressable'
  | 'noFocus'
  | 'noAnswer';

export interface WindowsPort {
  /**
   * A thread's latest messages (at most `count`, oldest first), read with
   * T3 Code's own command; undefined if they can't be read. Never rejects.
   */
  threadMessages(
    t3Folder: string,
    threadId: string,
    count: number,
  ): Promise<ThreadMessage[] | undefined>;
  /**
   * Puts a message into a working thread's turn under way (T3 Code's
   * "steer", as a message the user types into a busy thread arrives),
   * asking T3 Code for a pass that can, used once and short-lived. The one
   * thing Iris ever writes into a thread: the request to pause before a
   * graceful Stop AI (the user's choice, 2026-12-05). `thread.runId` is the
   * run it's on. Why not comes back in words for the user. Never rejects.
   */
  messageThread(
    t3Folder: string,
    thread: { id: string; runId: string },
    text: string,
  ): Promise<ThreadSettled>;
  /**
   * Asks Claude one question, through Claude Code on this PC, signed in as
   * the user (their subscription), its small model, with no tools: the
   * answer's text, or undefined if it can't be had (Claude Code isn't
   * there, isn't signed in, or took too long). Never rejects.
   */
  askClaude(prompt: string): Promise<string | undefined>;
  /**
   * T3 Code's threads, across all its projects, read from the T3 Code
   * running on this PC, whose own folder is `t3Folder`. Only reads: T3
   * Code is asked for a read-only pass, and nothing in it is changed. Never
   * rejects.
   */
  readThreads(t3Folder: string): Promise<ThreadsRead>;
  /**
   * Settles a thread in the T3 Code running on this PC (puts it away, as
   * T3 Code's own Settle does), asking T3 Code for a pass that can, used
   * once and short-lived. T3 Code refuses one still running or waiting on
   * the user; why not comes back in words for the user. Never rejects.
   */
  settleThread(t3Folder: string, threadId: string): Promise<ThreadSettled>;
  /** Every process on the PC. Rejects if the list can't be read now. */
  listProcesses(): Promise<ProcessInfo[]>;
  /**
   * How much of the graphics cards' own memory each process holds, in MiB,
   * by process id, as Task Manager shows it (nvidia-smi can't say on
   * Windows). Empty when Windows can't say. A reading can be nonsense (the
   * window manager's, at times, more than the card has): whoever uses it
   * checks it against the card's size. Never rejects.
   */
  gpuMemoryByProcess(): Promise<ReadonlyMap<number, number>>;
  /**
   * Runs `command` in `folder` through `cmd.exe`, hidden (no console
   * window). What it starts keeps running if the PC app quits; only the
   * `cmd.exe` itself ends with the PC app.
   * What it prints goes to `logFile` (replaced each run). Rejects, with a
   * reason in words for the user, if it can't be started at all (e.g. the
   * folder is missing).
   */
  startCommand(
    command: string,
    folder: string,
    logFile: string,
  ): Promise<StartedCommand>;
  /**
   * Runs a shortcut's check command in `folder` through `cmd.exe`, hidden,
   * and resolves with its exit code; null if it's still running after
   * `timeoutMs` (its `cmd.exe` is then ended) or couldn't be started at all.
   */
  runCheck(
    command: string,
    folder: string,
    timeoutMs: number,
  ): Promise<number | null>;
  /**
   * One icon from a file, as a PNG `size` pixels square: an .ico file, or
   * the icon numbered `index` in an .exe or .dll (a negative `index` is a
   * resource id). Undefined if there's no such icon or it can't be read.
   */
  iconPng(
    file: string,
    index: number,
    size: number,
  ): Promise<Buffer | undefined>;
  /**
   * Asks every shown top-level window of the given processes to close (as
   * its close button would), without waiting; resolves with how many it
   * asked. A program may save first, ask the user, or ignore it.
   */
  closeWindowsOf(processIds: readonly number[]): Promise<number>;
  /**
   * Ends the given processes at once, with no chance to save; only those
   * (not what's below them), and each only if it's still the process listed
   * (same id and creation time), checked at the moment it's ended, so a
   * process id Windows has given to another program is never ended. Those
   * gone already, or that can't be ended (an elevated program), are skipped.
   */
  forceKill(processes: readonly ProcessInfo[]): Promise<void>;
  /** The PC's own Tailscale IPv4 address, or undefined while Tailscale is down. */
  tailscaleAddress(): Promise<string | undefined>;
  /** Which tailnet device owns an address, or undefined if none does. */
  whoIs(address: string): Promise<TailnetDevice | undefined>;
  /**
   * The tailnet's other devices (not this PC), or undefined while Tailscale
   * is down.
   */
  tailnetDevices(): Promise<TailnetPeer[] | undefined>;
  /**
   * The LG's place and size on the desktop: the monitor with the most
   * pixels (as the picture sender picks it). Undefined if Windows lists no
   * monitor. Read afresh each time, so a new resolution is seen at once.
   */
  lgBounds(): PixelRect | undefined;
  /**
   * How much RAM and graphics card memory is in use now, in MiB: RAM as
   * Windows counts it (all of it less what's available), the card's as
   * nvidia-smi says (none if it can't). Never rejects.
   */
  memoryUse(): Promise<MemoryUse>;
  /**
   * How busy the processor has been since the last time this was asked
   * (all cores, 0 to 100), or undefined the first time.
   */
  cpuPercent(): number | undefined;
  /**
   * Clicks at a point on the desktop (real pixels) as the real mouse would:
   * the cursor moves there, waits a moment so the program sees it hover,
   * then the button goes down and up. Being real input, it brings the
   * program there to the front with keyboard focus. Resolves once done.
   */
  click(x: number, y: number, button: 'left' | 'right'): Promise<void>;
  /** Types text into the program with keyboard focus. */
  typeText(text: string): void;
  /** Presses a key `times` times, for the program with keyboard focus. */
  pressKey(key: KeyName, times: number): void;
  /**
   * Sends key presses (keys.ts) as real input, in one go so nothing comes
   * between them, for the program with keyboard focus.
   */
  sendKeys(presses: KeyPress[]): void;
  /** Whether a key (Windows' virtual-key code) is down now, whatever has focus. */
  isKeyDown(code: number): boolean;
  /**
   * The shortcuts menu's Show desktop, for the LG only: minimizes the
   * programs' windows on the LG; the next time, brings back those it
   * minimized that are still minimized.
   */
  showLgDesktop(): void;
  /** Asks every File Explorer window to close; answers how many there were. */
  closeExplorerWindows(): number;
  /**
   * Play/pause for the app in focus, never anything else (media-session.ts):
   * VLC through its remote control (`pause`); another app through its
   * own Windows media session; Chrome with none by YouTube's own key, K.
   * Resolves with what to tell the user when there's nothing to play or
   * pause there, or undefined once done.
   */
  playPause(): Promise<string | undefined>;
  /**
   * A skip button for the app in focus: 5 seconds back or forward, back to
   * the start, or on to the next video. VLC through its remote control (its
   * 5 s jump hotkeys, `seek 0`, `next`); any other app by YouTube's keys
   * (Left, Right, Home, Shift+N), but back to the start by its media
   * session if it can, and on to the next by Crunchyroll's own button, or
   * outside a web browser by its media session. Resolves with what to tell
   * the user when it couldn't be done, or undefined once done.
   */
  skip(skip: SkipName): Promise<string | undefined>;
  /**
   * The app in focus's own volume, in Windows' volume mixer (never the
   * PC's master volume): a step up or down, or its mute toggled. Resolves
   * with what to tell the user: its level, muted, or that it isn't playing
   * any sound (app-volume.ts).
   */
  appVolume(what: 'up' | 'down' | 'mute'): Promise<string>;
  /**
   * Gives keyboard focus to the front-most program window on the LG (the
   * whole-LG button); resolves whether there was one and it got focus.
   */
  focusLgFront(): Promise<boolean>;
  /** Whether the front-most program window on the LG is full screen there. */
  lgFrontIsFullScreen(): boolean;
  /**
   * The middle of the window with keyboard focus (its root: a dialog's
   * owner), in real pixels; undefined with none.
   */
  focusedWindowMiddle(): { x: number; y: number } | undefined;
  /**
   * Turns the mouse wheel at a point on the desktop (real pixels) by
   * `notches` (positive is up); the cursor is left there.
   */
  scroll(x: number, y: number, notches: number): void;
  /**
   * Moves the cursor to a point (real pixels), waits a moment, and presses
   * the left button there, holding it: a drag's start. Resolves once down.
   */
  pressLeft(x: number, y: number): Promise<void>;
  /** Moves the cursor to a point (real pixels): a drag's move, or hover mode's tap. */
  moveCursor(x: number, y: number): void;
  /**
   * Moves the cursor to the middle of the PC's other monitor (the biggest
   * that isn't the LG: the HP), out of the LG's way; to the LG's corner
   * with no other monitor.
   */
  parkCursor(): void;
  /** Moves the cursor to a point (real pixels) and lets go of the left button: a drag's end. */
  releaseLeft(x: number, y: number): void;
  /**
   * The name of the program with keyboard focus, as its file is called
   * without `.exe` (e.g. `chrome`); undefined if none, or Windows won't say.
   */
  programInFront(): string | undefined;
  /**
   * The program with keyboard focus (its window's root: a dialog's owner),
   * its `name` (its file's, without `.exe`) and `exe`; undefined with none,
   * when Windows won't say, or for the taskbar and the desktop. While it's
   * Chrome showing Crunchyroll, `site` says so.
   */
  focusedProgram():
    | { name: string; exe: string; site?: 'crunchyroll' }
    | undefined;
  /**
   * The folder the File Explorer window in focus shows (its tab in front),
   * as a full path; undefined when no File Explorer window has focus, or it
   * shows something that isn't a folder on disk (This PC, say).
   */
  explorerFolder(): Promise<string | undefined>;
  /**
   * Opens a folder in the File Explorer window in focus (in its tab in
   * front), or in a new File Explorer window when none has focus; resolves
   * whether it went.
   */
  openInExplorer(folder: string): Promise<boolean>;
  /**
   * Opens a file's folder the same way, with the file selected and in view
   * (a new window shows it selected too); resolves whether the folder
   * opened.
   */
  showInExplorer(file: string): Promise<boolean>;
  /** Whether a folder is there. */
  folderExists(folder: string): boolean;
  /**
   * The files selected in the File Explorer window in focus (its tab in
   * front), full paths in the Shell's order (the focused one first, not
   * the order shown), folders left out;
   * undefined when no File Explorer window has focus.
   */
  explorerSelection(): Promise<string[] | undefined>;
  /**
   * Before typing: when a File Explorer window has focus and its keyboard
   * focus isn't in a text box (its search box, address bar, or a name being
   * renamed), puts it in its search box (Ctrl+E), so what's typed searches
   * the folder it shows. Resolves once it's there (or gave up waiting).
   */
  toExplorerSearch(): Promise<void>;
  /** Whether Discord is muted and deafened. */
  discordVoice(): Promise<DiscordVoice>;
  /**
   * Mutes the user in Discord if they're in a voice call and can be heard
   * there (through its local API only); whether it did.
   */
  hushDiscord(): Promise<boolean>;
  /** Unmutes the user in Discord, if they're muted. */
  unhushDiscord(): Promise<void>;
  /**
   * Discord's voice: muted, deafened and the voice channel it's in;
   * undefined without Discord. Never rejects.
   */
  discordPanel(): Promise<DiscordInfo | undefined>;
  /**
   * Windows' media sessions (what the media keys and the volume flyout
   * show): each one's app id, title, artist and playback status. None if
   * they can't be read. Never rejects.
   */
  mediaSessions(): Promise<MediaSession[]>;
  /**
   * One of Discord's menu's actions, through Discord's local API
   * (discord-api.ts) or, for what it can't do, by pressing Discord's own
   * buttons (discord.ts): what to tell the user, if anything, and the voice
   * state after Mute or Deafen. Reconnect joins `channel`.
   */
  discord(
    action: DiscordAction,
    channel?: VoiceChannelSeen,
  ): Promise<{ notice?: string; voice?: DiscordVoice }>;
  /**
   * The people in Discord's call, through Discord's local API
   * (discord-api.ts); with `approve`, Discord asks the user to let Iris's
   * Discord app in first, if it hasn't. Never rejects.
   */
  discordCall(approve?: boolean): Promise<DiscordCall>;
  /** Sets one person's volume (Discord's percent) or mute, for this PC; answers the call after. Never rejects. */
  setDiscordPerson(
    id: string,
    change: { volume?: number; muted?: boolean },
  ): Promise<DiscordCall>;
  /**
   * The streams in Discord's call, from Discord's window
   * (discord-streams.ts); with `show`, its window opens the call's page
   * first, if it shows another. Never rejects.
   */
  discordStreams(show?: boolean): Promise<DiscordStreams>;
  /**
   * Watches just the streams `ids` (one full screen, several together), or
   * closes them, back to the call's page; what to tell the user, if
   * anything.
   */
  discordStreamsDo(
    action: DiscordStreamsAction,
    ids: string[],
  ): Promise<string | undefined>;
  /** Sets a watched stream's volume (Discord's percent, 0 to 200). */
  setDiscordStream(id: string, volume: number): Promise<void>;
  /**
   * Whether Chrome's graphics acceleration is on (chrome-gpu.ts), or
   * undefined when Chrome's settings file isn't there.
   */
  chromeGpu(): boolean | undefined;
  /** Switches it in Chrome's settings file, Chrome not running; answers whether it saved. */
  setChromeGpu(on: boolean): boolean;
  /**
   * The dubs and subtitles of the episode Crunchyroll's player has open in
   * Chrome (crunchyroll.ts), having first picked `pick` if given;
   * undefined without one. Never rejects.
   */
  crunchyroll(pick?: {
    kind: 'audio' | 'subtitles';
    name: string;
  }): Promise<CrunchyrollTracks | undefined>;
  /**
   * Quits Chrome as its menu's Exit does (its window given focus, then
   * Alt+F, X), so every window and tab is kept for its next start;
   * answers whether it had a window to ask.
   */
  quitChrome(exe: string): Promise<boolean>;
  /**
   * Sends the tabs of every Chrome window to OneTab (one-tab.ts): a Chrome
   * window given focus, then the shortcut Chrome's settings have for
   * OneTab's "Send all tabs from all windows". Answers `sent` once a Chrome
   * window shows OneTab's page (within a few seconds), or why not.
   */
  sendTabsToOneTab(): Promise<OneTabOutcome>;
  /**
   * Sets the LG's resolution and refresh rate (saved, as Windows' Display
   * settings do), and waits up to a few seconds for the LG to take it.
   * Resolves undefined once it has, or why not, in words for the user.
   */
  setLgResolution(
    width: number,
    height: number,
    refreshRate: number,
  ): Promise<string | undefined>;
  /**
   * Each program with a window open now, once, front first: not Store apps
   * (their windows all share one program), nor the PC app's own.
   */
  openPrograms(): OpenProgramInfo[];
  /**
   * Whether the program at `exe` has a window open that can be brought
   * forward (the same program updated into another version's folder counts).
   */
  hasWindow(exe: string): boolean;
  /**
   * Starts a program from its `.exe` in its own folder, on its own so it
   * outlives the PC app (its newest version's copy, if it has updated into
   * a new folder since). Resolves whether it started.
   */
  startProgram(exe: string, args?: string[]): Promise<boolean>;
  /** The Chrome installed (for every user, or for this one), or undefined. */
  installedChrome(): string | undefined;
  /** qBittorrent's program, where it installs, or undefined if it isn't there. */
  installedQbittorrent(): string | undefined;
  /**
   * qBittorrent's torrents, through its Web UI on this PC (qbittorrent.ts);
   * undefined when it doesn't answer (qBittorrent not running, or its Web
   * UI off). Never rejects.
   */
  qbittorrentTorrents(): Promise<Torrent[] | undefined>;
  /** Stops or starts the torrents with these hashes; answers whether qBittorrent took it. */
  qbittorrentDo(what: 'stop' | 'start', hashes: string[]): Promise<boolean>;
  /**
   * Asks qBittorrent to quit (its Web UI's shutdown, as its File menu's
   * Exit: no tray, no confirmation); answers whether it was asked.
   */
  quitQbittorrent(): Promise<boolean>;
  /** Whether Proton VPN is installed, and running (its app, or its service still). */
  protonVpn(): Promise<{ installed: boolean; running: boolean }>;
  /**
   * Starts Proton VPN if it isn't running, and once its window opens, moves
   * it to the middle of the PC's other monitor (it belongs on the PC's own
   * screen), held there a few seconds against it moving itself back.
   */
  startProtonVpn(): Promise<void>;
  /**
   * Quits Proton VPN: disconnected normally first, then the app ended and its
   * service stopped. Answers false, quitting nothing, when it wouldn't
   * disconnect (quitting it while connected can break the PC's internet).
   */
  quitProtonVpn(): Promise<boolean>;
  /** VLC's window title ("<video> - VLC media player"), or undefined with none open. */
  vlcTitle(): string | undefined;
  /**
   * What VLC is playing: its file and how far in (whole seconds); 'paused'
   * while it's paused or stopped; undefined with no VLC or nothing open (vlc.ts).
   */
  vlcPlayback(): Promise<
    { file: string; seconds: number } | 'paused' | undefined
  >;
  /** Closes VLC (forced if it won't quit) and opens `file` in a new one at `seconds`; answers whether it started. */
  reopenVlcAt(file: string, seconds: number): Promise<boolean>;
  /**
   * The file VLC has open, asked over its rc interface: undefined when VLC
   * isn't answering or has no file open (a stream), `paused` while paused
   * (it won't say then, and isn't unpaused for this).
   */
  vlcOpenFile(): Promise<string | 'paused' | undefined>;
  /** Plays a file in VLC (added to its playlist), or starts VLC with it; resolves whether it went. */
  playInVlc(file: string): Promise<boolean>;
  /** Whether a file is there. */
  fileExists(file: string): boolean;
  /** VLC's state for its panel: the open video's tracks and the volume (vlc.ts). */
  vlcState(): Promise<VlcState>;
  /** Picks an audio or subtitle track by VLC's id, answering the new state. */
  vlcTrack(kind: 'audio' | 'subtitles', id: number): Promise<VlcState>;
  /**
   * One of the VLC panel's buttons VLC's rc interface does (all but the
   * Open ones): answers the state after a change of video or Close, the
   * volume after a volume button, or undefined.
   */
  vlcButton(
    button: VlcButtonName,
  ): Promise<VlcState | { volume: number } | undefined>;
  /**
   * Brings VLC's window to the front with focus, for its Open shortcuts,
   * starting VLC first if it isn't running; resolves whether it's in front.
   */
  bringVlcForward(): Promise<boolean>;
  /** Plays videos in VLC, the first now and the rest queued in its playlist's place. */
  playVideosInVlc(files: string[]): Promise<boolean>;
  /**
   * Brings the front-most window of the program at `exe` forward to fill
   * `quadrant` of the LG's work area (less the taskbar), in front with
   * keyboard focus: restored from minimized or maximized first, and taken
   * out of full screen by F11 (left as it is if it stays full screen). With
   * `keepFullScreen`, one that's full screen on the LG stays that way, only
   * brought to the front (`keptFullScreen`).
   */
  placeApp(
    exe: string,
    quadrant: Quadrant,
    keepFullScreen: boolean,
  ): Promise<WindowMove | 'keptFullScreen'>;
  /**
   * The Fill button's step for the program window in focus, which keeps its
   * focus: full screen on the LG, it leaves full screen (a Discord stream
   * by its own button; else F11, then F in Chrome and VLC if F11 didn't do
   * it); Discord on the LG with someone's stream being watched, the stream
   * goes full screen; maximized on the LG, its full-screen key (keys.ts'
   * `fullScreenKeyOf`) is pressed; otherwise it's maximized on the LG
   * (moved onto it first, and out of full screen elsewhere). `noWindow`
   * when no program window has focus. With the program's name, when found.
   */
  fillFocused(): Promise<{ outcome: Fill; name?: string }>;
}

/**
 * What the Fill button did:
 * - maximized: maximized on the LG;
 * - enteredFullScreen: it was maximized on the LG (or Discord showing a
 *   stream there), and is full screen now;
 * - noFullScreen: the same, but its full-screen key (or the stream's
 *   button) didn't make it full screen;
 * - leftFullScreen: it was full screen on the LG, and isn't now;
 * - or why it couldn't be maximized (a `WindowMove` but `moved`):
 *   `fullScreen` here also says it stayed full screen on the LG.
 */
export type Fill =
  | 'maximized'
  | 'enteredFullScreen'
  | 'noFullScreen'
  | 'leftFullScreen'
  | Exclude<WindowMove, 'moved'>;

/**
 * How moving an app's window went:
 * - moved: in place (and in front with focus, if asked);
 * - noWindow: there was no window to move (closed, or none found);
 * - noLg: the LG isn't connected;
 * - admin: its program runs as administrator and the PC app doesn't, so
 *   Windows won't let the PC app move it;
 * - fullScreen: it's full screen, which only its program can leave, and
 *   F11 didn't take it out, so it wasn't moved (it's left in front);
 * - noFocus: in place, but Windows wouldn't bring it to the front.
 */
export type WindowMove =
  | 'moved'
  | 'noWindow'
  | 'noLg'
  | 'admin'
  | 'fullScreen'
  | 'noFocus';

/** The keys the Windows port can press. */
export type KeyName = 'enter' | 'backspace';
