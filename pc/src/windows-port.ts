// The Windows port: the one interface between Iris core (and the server) and
// the operating system and Tailscale. Tests use a fake; the real one is in
// real-windows-port.ts.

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
}

/** A command the PC app has started. */
export interface StartedCommand {
  /** The process id of the `cmd.exe` running it: the root of its tree. */
  id: number;
  /** Resolves with its exit code when that `cmd.exe` ends (null if killed). */
  exited: Promise<number | null>;
}

export interface WindowsPort {
  /** Every process on the PC. Rejects if the list can't be read now. */
  listProcesses(): Promise<ProcessInfo[]>;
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
}
