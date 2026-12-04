// Proton VPN on the PC (main process), for the Picture page's panel, from
// Hermit Purple's proton-vpn.ts: whether it's running, starting it, and
// quitting it.
//
// Started through its launcher, which the installer puts at a fixed place;
// the app itself (ProtonVPN.Client.exe) lives in a folder named after its
// version, which each update replaces.
//
// Quitting the way its tray menu's Exit does (Hermit Purple read Proton's
// win-app source, 2026-11-18; it has no command-line switch for it): Exit
// disconnects and stops "ProtonVPN Service", whose stopping disconnects
// too. Closing its window only hides it to the tray, and ending the app
// alone would leave the service, and the VPN, connected. So the app is
// ended outright, then the service is stopped. The installer lets ordinary
// users stop that service, so the PC app needn't run as admin. With
// Proton's advanced kill switch on, the internet would stay blocked after
// this (as after Exit); the user's is at the default, which only blocks
// while connected. The user found Proton VPN running has no effect on
// Tailscale and the phone's connection.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { windowOfProgramNamed } from './app-windows';
import { startDetached } from './vlc';
import { topLevelWindows } from './win32';
import { moveToOtherMonitor } from './window-mover';
import type { WindowsPort } from './windows-port';

const LAUNCHER = 'C:\\Program Files\\Proton\\VPN\\ProtonVPN.Launcher.exe';
const CLIENT = 'ProtonVPN.Client.exe';
const SERVICE = 'ProtonVPN Service';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs a Windows command, answering what it printed ('' if it failed).
const run = (command: string, args: string[]) =>
  new Promise<string>((resolve) => {
    execFile(command, args, { windowsHide: true }, (error, stdout) =>
      resolve(error ? '' : stdout),
    );
  });

// Whether the app is running, from Windows' `tasklist` (its window may only
// be in the tray). With no match, tasklist prints a line starting "INFO:".
const clientRunning = async () =>
  (
    await run('tasklist', [
      '/FI',
      `IMAGENAME eq ${CLIENT}`,
      '/FO',
      'CSV',
      '/NH',
    ])
  )
    .toLowerCase()
    .includes(CLIENT.toLowerCase());

// Whether the service is running (or starting, stopping or paused): `sc
// query` prints its state as a number and a word, e.g. "4  RUNNING"; 1 is
// STOPPED and 2 to 7 are the rest. A query that fails counts as not running.
const serviceRunning = async () =>
  /STATE\s*:\s*[2-7]\s/.test(await run('sc.exe', ['query', SERVICE]));

// Waits up to `ms` for `done`, looking every half second (each look runs a
// command).
const waitFor = async (done: () => Promise<boolean>, ms: number) => {
  for (let waited = 0; waited < ms; waited += 500) {
    if (await done()) {
      return;
    }
    await sleep(500);
  }
};

// Its window, or undefined while it has none (starting, or only in the tray).
const clientWindow = () =>
  windowOfProgramNamed(topLevelWindows(), CLIENT)?.hwnd;

/** The Windows port's part for Proton VPN. */
export const protonVpnPort: Pick<
  WindowsPort,
  'protonVpn' | 'startProtonVpn' | 'quitProtonVpn'
> = {
  protonVpn: async () => {
    const installed = fs.existsSync(LAUNCHER);
    return {
      installed,
      // The service left running counts: the VPN may still be connected.
      running:
        installed && ((await clientRunning()) || (await serviceRunning())),
    };
  },
  // Up to 20 s for its window; one that opens only in the tray is left there.
  startProtonVpn: async () => {
    if ((await clientRunning()) || !(await startDetached(LAUNCHER))) {
      return;
    }
    await waitFor(async () => clientWindow() !== undefined, 20_000);
    const hwnd = clientWindow();
    if (hwnd !== undefined) {
      await moveToOtherMonitor(hwnd);
    }
  },
  // The app first, or it would see its service stop and might start it again.
  quitProtonVpn: async () => {
    await run('taskkill', ['/IM', CLIENT, '/F', '/T']);
    await waitFor(async () => !(await clientRunning()), 3000);
    await run('sc.exe', ['stop', SERVICE]);
    await waitFor(async () => !(await serviceRunning()), 10_000);
  },
};
