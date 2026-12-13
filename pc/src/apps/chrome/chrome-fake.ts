// The fake of Chrome's part of the Windows port (chrome-port.ts), for the
// tests: its fields in the fake PC, and the fake port that reads and records
// them. Only tests import it (through test-server.ts).
import type { SharedFakeState } from '../../fake-shared';
import type { ChromePort, OneTabOutcome } from './chrome-port';

/** Where Chrome is installed in the fake PC. */
export const CHROME_EXE =
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

/** What Chrome's fake was asked to do. */
export type ChromeInput =
  | { quitChrome: string }
  | { oneTab: true }
  | { chromeGpu: boolean };

export interface ChromeFakeState {
  // Chrome's graphics acceleration (undefined: no settings file), and
  // whether Chrome quits when asked (its processes then end).
  chromeGpu: boolean | undefined;
  chromeQuits: boolean;
  // How OneTab's button goes.
  oneTab: OneTabOutcome;
  // The Chrome installed, if any.
  installedChrome: string | undefined;
}

export const freshChromeFake = (): ChromeFakeState => ({
  chromeGpu: true,
  chromeQuits: true,
  oneTab: 'sent',
  installedChrome: CHROME_EXE,
});

export const fakeChromePort = (
  fake: ChromeFakeState & Pick<SharedFakeState, 'input' | 'processes'>,
): ChromePort => ({
  chromeGpu: () => fake.chromeGpu,
  setChromeGpu: (on) => {
    fake.input.push({ chromeGpu: on });
    fake.chromeGpu = on;
    return true;
  },
  sendTabsToOneTab: async () => {
    fake.input.push({ oneTab: true });
    return fake.oneTab;
  },
  quitChrome: async (exe) => {
    fake.input.push({ quitChrome: exe });
    if (fake.chromeQuits) {
      fake.processes = fake.processes.filter(
        ({ path: running }) => running?.toLowerCase() !== exe.toLowerCase(),
      );
    }
    return true;
  },
  installedChrome: () => fake.installedChrome,
});
