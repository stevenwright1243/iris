// The Windows port: the one interface between Iris core (and the server) and
// the operating system and Tailscale. Tests use a fake; the real one is in
// real-windows-port.ts. The Tailscale parts and the process list so far;
// later tickets add starting, windows and stopping.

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

export interface WindowsPort {
  /** Every process on the PC. Rejects if the list can't be read now. */
  listProcesses(): Promise<ProcessInfo[]>;
  /** The PC's own Tailscale IPv4 address, or undefined while Tailscale is down. */
  tailscaleAddress(): Promise<string | undefined>;
  /** Which tailnet device owns an address, or undefined if none does. */
  whoIs(address: string): Promise<TailnetDevice | undefined>;
}
