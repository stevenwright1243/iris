// The real Windows port (see windows-port.ts). The Tailscale parts run the
// documented `tailscale` commands (about 30 ms each). The local API's named
// pipe would be quicker, but it refuses Node's connections (ticket 03).
// Iris only reads from Tailscale; it never changes a Tailscale setting.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TailnetDevice, WindowsPort } from './windows-port';

// Where Tailscale's installer puts its command, or else whatever `tailscale`
// is on the PATH.
const TAILSCALE = (() => {
  const installed = path.join(
    process.env.ProgramFiles ?? 'C:\\Program Files',
    'Tailscale',
    'tailscale.exe',
  );
  return fs.existsSync(installed) ? installed : 'tailscale';
})();

// Runs `tailscale <args>`; resolves with its output, or undefined if it
// failed (Tailscale stopped, an address it doesn't know).
const tailscale = (args: string[]) =>
  new Promise<string | undefined>((resolve) => {
    execFile(
      TAILSCALE,
      args,
      { windowsHide: true, timeout: 5000 },
      (error, stdout) => resolve(error ? undefined : stdout),
    );
  });

export const realWindowsPort = (): WindowsPort => ({
  tailscaleAddress: async () => {
    const output = await tailscale(['ip', '-4']);
    const address = output?.trim().split(/\s+/)[0];
    return address && /^\d+\.\d+\.\d+\.\d+$/.test(address)
      ? address
      : undefined;
  },

  whoIs: async (address): Promise<TailnetDevice | undefined> => {
    const output = await tailscale(['whois', '--json', address]);
    if (!output) {
      return undefined;
    }
    try {
      // Only the fields used; whois answers with much more.
      const { Node } = JSON.parse(output) as {
        Node?: { StableID?: string; ComputedName?: string; Name?: string };
      };
      if (!Node?.StableID) {
        return undefined;
      }
      return {
        id: Node.StableID,
        // ComputedName is the short name (`stevens-s24`); Name the full one.
        name: Node.ComputedName ?? Node.Name ?? '',
      };
    } catch {
      return undefined;
    }
  },
});
