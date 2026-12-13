// The Tailscale half of the real Windows port (see real-windows-port.ts):
// the documented `tailscale` commands (about 30 ms each). The local API's
// named pipe would be quicker, but it refuses Node's connections (ticket
// 03). Iris only reads from Tailscale; it never changes a Tailscale setting.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type {
  TailnetDevice,
  TailnetPeer,
  WindowsCorePort,
} from './windows-port';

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

// The Tailscale half of the real port.
export const tailscalePort: Pick<
  WindowsCorePort,
  'tailscaleAddress' | 'whoIs' | 'tailnetDevices'
> = {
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

  tailnetDevices: async (): Promise<TailnetPeer[] | undefined> => {
    const output = await tailscale(['status', '--json']);
    if (!output) {
      return undefined;
    }
    try {
      // Only the fields used. `Peer` holds every device but this PC (which
      // is `Self`), by its key; `ID` is the same stable id whois gives.
      const { Peer } = JSON.parse(output) as {
        Peer?: Record<
          string,
          {
            ID?: string;
            HostName?: string;
            DNSName?: string;
            OS?: string;
            Online?: boolean;
          }
        >;
      };
      // `flatMap`: each device gives a list of none or one, joined into one
      // list, so one without an id is simply left out.
      return Object.values(Peer ?? {}).flatMap((peer) => {
        if (!peer.ID) {
          return [];
        }
        // The short name (`stevens-s24`), as whois gives it: the first part
        // of the device's MagicDNS name.
        const name = peer.DNSName?.split('.')[0] || peer.HostName || peer.ID;
        return [
          {
            id: peer.ID,
            name,
            hostName: peer.HostName ?? name,
            os: peer.OS ?? '',
            online: peer.Online === true,
          },
        ];
      });
    } catch {
      return undefined;
    }
  },
};
