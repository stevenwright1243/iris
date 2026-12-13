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
// alone would leave the service, and the VPN, connected. But quitting it
// while still connected can break the PC's internet badly (the user's
// warning, 2026-12-12), so it's disconnected first, by its window's own
// Disconnect button (through UI Automation), and only once it is are the
// app ended and the service stopped. With no button to press, or still
// connected after 15 s, nothing is quit. The installer lets ordinary users
// stop that service, so the PC app needn't run as admin. With Proton's
// advanced kill switch on, the internet would stay blocked after this (as
// after Exit); the user's is at the default, which only blocks while
// connected. Proton VPN running leaves the phone's connection to the PC
// app alone, but its kill switch blocks the PC's own connections to the
// phone, Taildrop's included (2026-12-12).
//
// This is the Windows port's part for Proton VPN (see windows-port.ts); its
// fake, for the tests, is proton-vpn-fake.ts.
import fs from 'node:fs';
import { networkInterfaces } from 'node:os';
import { windowOfProgramNamed } from '../../app-windows';
import { runCommand as run, startDetached } from '../../vlc';
import { topLevelWindows } from '../../win32';
import { moveToOtherMonitor } from '../../window-mover';

export interface ProtonVpnPort {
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
}

const LAUNCHER = 'C:\\Program Files\\Proton\\VPN\\ProtonVPN.Launcher.exe';
const CLIENT = 'ProtonVPN.Client.exe';
const SERVICE = 'ProtonVPN Service';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

// Whether it's connected: Windows lists its "ProtonVPN" adapter only then
// (Node lists only adapters that are up).
const connected = () =>
  Object.keys(networkInterfaces()).some((name) => /proton/i.test(name));

// Presses Disconnect in its window, through UI Automation (its WinUI
// window names the button), printing "pressed" or "no button".
const PRESS_DISCONNECT = [
  'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes',
  '$auto = [System.Windows.Automation.AutomationElement]',
  '$scope = [System.Windows.Automation.TreeScope]',
  '$byId = New-Object System.Windows.Automation.PropertyCondition($auto::AutomationIdProperty, "ConnectionCardDisconnectButton")',
  'foreach ($p in Get-Process ProtonVPN.Client -ErrorAction SilentlyContinue) {',
  '$byProcess = New-Object System.Windows.Automation.PropertyCondition($auto::ProcessIdProperty, $p.Id)',
  'foreach ($w in $auto::RootElement.FindAll($scope::Children, $byProcess)) {',
  '$b = $w.FindFirst($scope::Descendants, $byId)',
  'if ($b) { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); "pressed"; exit } } }',
  '"no button"',
].join('\n');

// Its window, or undefined while it has none (starting, or only in the tray).
const clientWindow = () =>
  windowOfProgramNamed(topLevelWindows(), CLIENT)?.hwnd;

/** The real Proton VPN part. */
export const realProtonVpnPort = (): ProtonVpnPort => ({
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
  // Disconnected first; then the app, or it would see its service stop and
  // might start it again.
  quitProtonVpn: async () => {
    if (connected()) {
      await run('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        PRESS_DISCONNECT,
      ]);
      await waitFor(async () => !connected(), 15_000);
      if (connected()) {
        return false;
      }
      // A moment for its service to finish tidying up after it.
      await sleep(2000);
    }
    await run('taskkill', ['/IM', CLIENT, '/F', '/T']);
    await waitFor(async () => !(await clientRunning()), 3000);
    await run('sc.exe', ['stop', SERVICE]);
    await waitFor(async () => !(await serviceRunning()), 10_000);
    return true;
  },
});
