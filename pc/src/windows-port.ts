// The Windows port: the one interface between Iris core (and the server) and
// the operating system and Tailscale. Tests use a fake; the real one is in
// real-windows-port.ts. Only the Tailscale parts so far; later tickets add
// processes and windows.

/** A device on the tailnet, as Tailscale names it. */
export interface TailnetDevice {
  /** Tailscale's stable device id (e.g. `nXXXXXXCNTRL`), which never changes. */
  id: string;
  /** The device's name on the tailnet (e.g. `stevens-s24`). */
  name: string;
}

export interface WindowsPort {
  /** The PC's own Tailscale IPv4 address, or undefined while Tailscale is down. */
  tailscaleAddress(): Promise<string | undefined>;
  /** Which tailnet device owns an address, or undefined if none does. */
  whoIs(address: string): Promise<TailnetDevice | undefined>;
}
