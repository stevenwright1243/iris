// The Windows port: the one interface between Iris core (and the server) and
// the operating system and Tailscale. Tests use a fake; the real one is in
// real-windows-port.ts. The Tailscale parts, the process list and starting
// so far; later tickets add windows and stopping.

/** A device on the tailnet, as Tailscale names it. */
export interface TailnetDevice {
  /** Tailscale's stable device id (e.g. `nXXXXXXCNTRL`), which never changes. */
  id: string;
  /** The device's name on the tailnet (e.g. `stevens-s24`). */
  name: string;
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
  /** The PC's own Tailscale IPv4 address, or undefined while Tailscale is down. */
  tailscaleAddress(): Promise<string | undefined>;
  /** Which tailnet device owns an address, or undefined if none does. */
  whoIs(address: string): Promise<TailnetDevice | undefined>;
}
