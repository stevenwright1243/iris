// Chrome's menu on the Picture page: the saved web addresses (opened in
// Chrome as a new tab) and Chrome's graphics switch (chrome-gpu.ts).
import { randomUUID } from 'node:crypto';
import { nameOf } from '../../app-windows';
import type { PictureAppControl } from '../../contract';
import type { IrisCore } from '../../iris-core';
import {
  MAX_TEXT,
  sleep,
  type AppMenu,
  type AppMenuContext,
  type Readers,
} from '../app-menu';
import { webAddress } from './web-address';

export type ChromeMessage = Extract<
  PictureAppControl,
  {
    type:
      | 'openWebAddress'
      | 'removeWebAddress'
      | 'askChromeGpu'
      | 'setChromeGpu';
  }
>;

export const chromeReaders: Readers<ChromeMessage> = {
  openWebAddress: ({ address, save, name }) =>
    typeof address === 'string' &&
    address.length <= MAX_TEXT &&
    typeof save === 'boolean' &&
    typeof name === 'string' &&
    name.length <= MAX_TEXT
      ? { type: 'openWebAddress', address, save, name }
      : undefined,
  removeWebAddress: ({ id }) =>
    typeof id === 'string' ? { type: 'removeWebAddress', id } : undefined,
  askChromeGpu: () => ({ type: 'askChromeGpu' }),
  setChromeGpu: ({ on }) =>
    typeof on === 'boolean' ? { type: 'setChromeGpu', on } : undefined,
};

// How long Chrome has to quit (it saves its windows and tabs first).
const CHROME_QUIT_MS = 15_000;
const LOOK_MS = 250;

export interface ChromeMenuOptions {
  /** How long Chrome has to quit before its graphics switch (tests make it short). */
  quitMs?: number;
  /** How often to look meanwhile. */
  lookMs?: number;
}

export const chromeMenu = (
  { windows, inTurn, toViewer, notify, run }: AppMenuContext,
  {
    core,
  }: {
    core: Pick<
      IrisCore,
      'quadrantApps' | 'webAddresses' | 'addWebAddress' | 'removeWebAddress'
    >;
  },
  { quitMs = CHROME_QUIT_MS, lookMs = LOOK_MS }: ChromeMenuOptions = {},
): AppMenu<ChromeMessage> & {
  /** Sends the saved web addresses (the panel opens with them). */
  sendWebAddresses: () => void;
} => {
  const sendWebAddresses = () =>
    toViewer({ type: 'webAddresses', addresses: core.webAddresses() });

  // The Chrome that's a quadrant's app, or else the one installed.
  const chromeExe = () =>
    Object.values(core.quadrantApps()).find(
      (app) => app && nameOf(app.exe).toLowerCase() === 'chrome',
    )?.exe ?? windows.installedChrome();

  // Opens what was typed in Chrome as a new tab (saved first if asked): the
  // Chrome that's a quadrant's app, or else the one installed. Chrome given
  // an address on its command line opens it as a new tab in its open
  // window, or starts with it. The phone app then brings Chrome's quadrant
  // forward, if it has one.
  const openWebAddress = async (typed: string, save: boolean, name: string) => {
    // What reaches Chrome's command line is only ever a plain web address.
    const url = webAddress(typed);
    if (!url) {
      notify("That isn't a web address");
      return;
    }
    if (save) {
      const answer = core.addWebAddress({
        id: randomUUID(),
        name: name.trim() || url,
        url,
      });
      if (!answer.ok) {
        toViewer(answer.error);
      }
      sendWebAddresses();
    }
    const chrome = chromeExe();
    if (!chrome) {
      notify("Chrome isn't installed");
    } else if (!(await windows.startProgram(chrome, [url]))) {
      notify("Chrome couldn't be started");
    }
  };

  // Chrome's graphics acceleration (chrome-gpu.ts): Chrome must be closed
  // while it's changed, so a running Chrome quits as its Exit does (its
  // windows and tabs kept), the setting changes once its processes have
  // all gone, and it starts again with them. If it won't go (a background
  // app keeping it running), nothing is changed.
  const sendChromeGpu = () =>
    toViewer({ type: 'chromeGpu', on: windows.chromeGpu() ?? null });
  const chromeRunning = async (exe: string) =>
    (await windows.listProcesses()).some(
      ({ path: running }) => running?.toLowerCase() === exe.toLowerCase(),
    );
  const setChromeGpu = async (on: boolean) => {
    const chrome = chromeExe();
    const now = windows.chromeGpu();
    if (!chrome || now === undefined) {
      notify("Chrome's settings weren't found");
      return;
    }
    if (now === on) {
      sendChromeGpu();
      return;
    }
    const wasRunning = await chromeRunning(chrome);
    if (wasRunning) {
      notify('Restarting Chrome…');
      await inTurn('Quitting Chrome', () => windows.quitChrome(chrome), false);
      for (let waited = 0; await chromeRunning(chrome); waited += lookMs) {
        if (waited >= quitMs) {
          notify(
            "Chrome didn't quit (something may keep it running in the background), so nothing was changed",
          );
          return;
        }
        await sleep(lookMs);
      }
    }
    const saved = windows.setChromeGpu(on);
    if (
      wasRunning &&
      !(await windows.startProgram(chrome, ['--restore-last-session']))
    ) {
      notify("Chrome couldn't be started again");
    } else if (!saved) {
      notify("Chrome's setting couldn't be saved");
    } else {
      notify(`Chrome's graphics acceleration ${on ? 'on' : 'off'}`);
    }
    sendChromeGpu();
  };

  return {
    sendWebAddresses,
    take: (message) => {
      switch (message.type) {
        case 'openWebAddress':
          return run('Opening a web address', () =>
            openWebAddress(message.address, message.save, message.name),
          );
        case 'removeWebAddress': {
          const answer = core.removeWebAddress(message.id);
          if (!answer.ok) {
            toViewer(answer.error);
          }
          return sendWebAddresses();
        }
        case 'askChromeGpu':
          return sendChromeGpu();
        case 'setChromeGpu':
          return run("Switching Chrome's graphics acceleration", () =>
            setChromeGpu(message.on),
          );
      }
    },
  };
};
