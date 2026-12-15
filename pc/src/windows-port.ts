// The Windows port: the one interface between Iris core (and the server) and
// the operating system, Tailscale and T3 Code. Tests use a fake; the real
// one is in real-windows-port.ts.
//
// It is made of parts, one for each concern, so a feature of one app touches
// only that app's part:
// - `WindowsCorePort`, here: Windows itself (processes, starting and closing
//   things, windows and where they sit, the mouse and keys, the LG, icons,
//   memory, CPU and GPU), Tailscale, and T3 Code and Claude Code (the real
//   ones: real-windows-port.ts, t3-code.ts, claude-check.ts);
// - one for each app menu, in its folder under apps/ (`DiscordPort` in
//   apps/discord/discord-port.ts, and likewise Chrome, Crunchyroll, File
//   Explorer, Proton VPN, qBittorrent and VLC), each with its real adapter;
// - media (the keys bar's play/pause, skip and volume): media-port.ts.
// Each part's fake, for the tests, sits beside it (`*-fake.ts`) and is put
// together in test-server.ts.
//
// `WindowsPort`, what callers use, is all of them together.
import type { OpenProgramInfo, Quadrant } from './contract';
import type { KeyPress } from './keys';
import type { ChromePort, OneTabOutcome } from './apps/chrome/chrome-port';
import type { CrunchyrollPort } from './apps/crunchyroll/crunchyroll-port';
import type { DiscordPort } from './apps/discord/discord-port';
import type { ExplorerPort } from './apps/explorer/explorer-port';
import type { ProtonVpnPort } from './apps/proton-vpn/proton-vpn-port';
import type {
  QbittorrentPort,
  Torrent,
} from './apps/qbittorrent/qbittorrent-port';
import type { VlcPort } from './apps/vlc/vlc-port';
import type { MediaPort, MediaSession } from './media-port';

// These moved to their parts; they stay importable from here.
export type { MediaSession, OneTabOutcome, Torrent };

/** A rectangle on the desktop, in real pixels (Windows' own, not scaled). */
export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A display's mode, as Windows' Display settings set it: its size in real
 * pixels as it shows (a portrait display is taller than wide), refresh rate,
 * place on the desktop, and orientation (Windows' DMDO_ values: 0
 * landscape, 1 portrait, 2 landscape flipped, 3 portrait flipped).
 */
export interface DisplayMode {
  width: number;
  height: number;
  refreshRate: number;
  x: number;
  y: number;
  orientation: number;
}

/** A program's window, by its handle, with its program's file and name. */
export interface ProgramWindow {
  hwnd: number;
  exe: string;
  /** Its file's name without `.exe` (e.g. `vlc`). */
  name: string;
}

/**
 * How moving a window onto another monitor, full screen, went (HP view):
 * - enteredFullScreen: it's there, full screen;
 * - noFullScreen: it's there, maximized, but its full-screen key (or a
 *   Discord stream's button) didn't make it full screen;
 * - or why it wasn't moved at all (a `WindowMove` but `moved`): `noLg`
 *   here means that monitor isn't on the desktop, and `noFocus` that
 *   Windows wouldn't bring it to the front for its keys.
 */
export type MoveToMonitor =
  | 'enteredFullScreen'
  | 'noFullScreen'
  | Exclude<WindowMove, 'moved'>;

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
 * The core part of the Windows port: Windows itself, Tailscale, and T3 Code
 * and Claude Code. (The apps' parts are in their own files; see the top.)
 */
export interface WindowsCorePort {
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
  /** Whether a file is there. */
  fileExists(file: string): boolean;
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
  /**
   * The HP (the PC's other monitor: the biggest that isn't the LG), by its
   * device name (e.g. `\\.\DISPLAY2`), with its mode now; undefined with no
   * other monitor, or if Windows won't say its mode.
   */
  hpDisplay(): { device: string; mode: DisplayMode } | undefined;
  /**
   * A monitor's place and size on the desktop now, by its device name;
   * undefined if it isn't on the desktop.
   */
  monitorBounds(device: string): PixelRect | undefined;
  /**
   * Sets a display's whole mode (size, refresh rate, place and orientation:
   * turning it), saved as Windows' Display settings do, and waits up to 5
   * seconds for it to show the new size. Resolves undefined once it has, or
   * why not, in words for the user.
   */
  setDisplayMode(
    device: string,
    mode: DisplayMode,
  ): Promise<string | undefined>;
  /** The front-most program window on the LG (not minimized); undefined with none. */
  lgFrontProgram(): ProgramWindow | undefined;
  /**
   * Moves a program's window onto the monitor `device`, full screen there,
   * in front with focus: out of full screen first with its own program's
   * keys, maximized on that monitor, then full screen the way Fill does it
   * (its full-screen key; a stream being watched in Discord, its button).
   */
  moveToMonitor(window: ProgramWindow, device: string): Promise<MoveToMonitor>;
  /**
   * Moves a program's window back onto the LG, in front with focus: out of
   * full screen with its own program's keys, then into `to`, a quadrant of
   * the LG or maximized (`whole`). The window by its handle while it's still
   * that program's; else the program's front-most window.
   */
  moveBackToLg(
    window: ProgramWindow,
    to: Quadrant | 'whole',
  ): Promise<WindowMove>;
}

/**
 * The whole Windows port: the core part and every app's part together.
 * Callers use this (or a `Pick` of it); each part is declared beside the
 * code that implements it.
 */
export type WindowsPort = WindowsCorePort &
  ChromePort &
  CrunchyrollPort &
  DiscordPort &
  ExplorerPort &
  MediaPort &
  ProtonVpnPort &
  QbittorrentPort &
  VlcPort;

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
