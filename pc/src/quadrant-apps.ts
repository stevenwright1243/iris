// The Picture page's controls for the LG's apps (Hermit Purple's
// quadrant-apps.ts and its quadrant buttons' notices): a quadrant button
// brings its quadrant's app forward, starting it first if it has no window
// open; Place all does every quadrant in turn; the maximize button
// maximizes the program in focus; and the panel picks each quadrant's app
// from the programs open now. Each move waits its turn among the clicks
// and keys (picture-input.ts); waiting for a started app's window doesn't,
// so taps go on meanwhile. What the user should know comes back to the
// viewer as notices, in Hermit Purple's words.
import { randomUUID } from 'node:crypto';
import { nameOf, sameProgram } from './app-windows';
import { webAddress } from './web-address';
import {
  QUADRANTS,
  type PictureAppControl,
  type PictureFromPc,
  type Quadrant,
  type QuadrantChoices,
} from './contract';
import type { IrisCore } from './iris-core';
import type { PictureInputs } from './picture-input';
import type { WindowMove, WindowsPort } from './windows-port';

/** How bringing a quadrant's app forward went, with the app's name. */
type Brought =
  | { outcome: 'noApp' | 'alreadyStarting' }
  | {
      outcome: WindowMove | 'notStarted' | 'didntOpen' | 'failed';
      name: string;
    };

export interface AppControlsOptions {
  /** How long a started app has to open its window (tests make it short). */
  startMs?: number;
  /** How often to look for its window meanwhile. */
  lookMs?: number;
  /** How long after its window opens to look again, past a splash screen. */
  settleMs?: number;
}

/** Takes the viewer's app controls (`take`), answering on `toViewer`. */
export interface AppControls {
  take(message: PictureAppControl): void;
}

// How long a started app has to open its window, and how often to look for
// it (listing the windows takes about 2 ms).
const START_MS = 20_000;
const LOOK_MS = 250;
// A moment more after its window opens, in case that was a splash screen
// that gives way to the real one.
const SETTLE_MS = 500;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Said for a window left full screen: F11 didn't take it out, and only the
// app can leave full screen, from its own key.
const fullScreenNotice = (name: string) =>
  `${name} stayed full screen, so it wasn't moved: leave it with its own key`;

/** What to tell the user about a quadrant's app, or undefined for nothing. */
const noticeFor = (brought: Brought): string | undefined => {
  if (!('name' in brought)) {
    return undefined;
  }
  const { name } = brought;
  switch (brought.outcome) {
    case 'moved':
      return undefined;
    case 'noWindow':
      return `${name} closed`;
    case 'noLg':
      return "The LG isn't connected";
    case 'notStarted':
      return `${name} couldn't be started`;
    case 'didntOpen':
      return `${name} didn't open a window`;
    case 'admin':
      return `${name} runs as admin, so Windows won't let it be moved`;
    case 'fullScreen':
      return fullScreenNotice(name);
    case 'noFocus':
      return `Windows wouldn't bring ${name} to the front`;
    case 'failed':
      return `Bringing ${name} forward went wrong`;
  }
};

export const appControls = (
  {
    windows,
    inTurn,
    core,
    toViewer,
  }: {
    windows: WindowsPort;
    inTurn: PictureInputs['inTurn'];
    core: Pick<
      IrisCore,
      | 'quadrantApps'
      | 'setQuadrantApp'
      | 'webAddresses'
      | 'addWebAddress'
      | 'removeWebAddress'
      | 'watchHistory'
    >;
    toViewer: (message: PictureFromPc) => void;
  },
  {
    startMs = START_MS,
    lookMs = LOOK_MS,
    settleMs = SETTLE_MS,
  }: AppControlsOptions = {},
): AppControls => {
  const notify = (message: string) => toViewer({ type: 'notice', message });

  // The programs being started now, so a second tap meanwhile doesn't
  // start another copy.
  const starting = new Set<string>();

  // Starts an app and waits for its window (outside the queue); answers
  // whether it opened one, or why not.
  const startAndWait = async (exe: string) => {
    const key = exe.toLowerCase();
    starting.add(key);
    try {
      if (!(await windows.startProgram(exe))) {
        return 'notStarted';
      }
      for (let waited = 0; !windows.hasWindow(exe); waited += lookMs) {
        if (waited >= startMs) {
          return 'didntOpen';
        }
        await sleep(lookMs);
      }
      await sleep(settleMs);
      return windows.hasWindow(exe) ? 'opened' : 'didntOpen';
    } finally {
      starting.delete(key);
    }
  };

  // Brings a quadrant's app forward: started first if it has no window.
  const bring = async (quadrant: Quadrant): Promise<Brought> => {
    const app = core.quadrantApps()[quadrant];
    if (!app) {
      return { outcome: 'noApp' };
    }
    const { name, exe } = app;
    if (starting.has(exe.toLowerCase())) {
      return { outcome: 'alreadyStarting' };
    }
    if (!windows.hasWindow(exe)) {
      notify(`Starting ${name}…`);
      const started = await startAndWait(exe);
      if (started !== 'opened') {
        return { outcome: started, name };
      }
    }
    // `<...>`: what it gives, either the move or the fallback.
    const outcome = await inTurn<WindowMove | 'failed'>(
      `Bringing ${name} forward`,
      () => windows.placeApp(exe, quadrant),
      'failed',
    );
    return { outcome, name };
  };

  // Place all: each quadrant's app in turn, then how it went, in the
  // quadrant buttons' words (Windows not bringing one to the front still
  // counts as placed: it's in its quadrant).
  const placeAll = async () => {
    const results: Brought[] = [];
    for (const quadrant of QUADRANTS) {
      results.push(await bring(quadrant));
    }
    const placed = results.filter(
      ({ outcome }) => outcome === 'moved' || outcome === 'noFocus',
    ).length;
    const problems = results
      .filter(({ outcome }) => outcome !== 'noFocus')
      .map(noticeFor)
      .filter((notice) => notice !== undefined);
    if (results.every(({ outcome }) => outcome === 'noApp')) {
      notify('No quadrant has an app yet');
    } else if (problems.length > 0) {
      notify(problems.join('; '));
    } else {
      notify(
        placed === 1
          ? '1 app in its quadrant'
          : `${placed} apps in their quadrants`,
      );
    }
  };

  // The maximize button, in its turn, so a tap just before has landed.
  const maximize = async () => {
    const { outcome, name = 'The app' } = await inTurn<{
      outcome: WindowMove | 'failed';
      name?: string;
    }>('Maximizing the app in focus', () => windows.maximizeFocused(), {
      outcome: 'failed',
    });
    switch (outcome) {
      case 'moved':
      case 'noFocus':
        return;
      case 'noWindow':
        return notify('No app is in focus to maximize');
      case 'noLg':
        return notify("The LG isn't connected");
      case 'admin':
        return notify(
          `${name} runs as admin, so Windows won't let it be moved`,
        );
      case 'fullScreen':
        return notify(fullScreenNotice(name));
      case 'failed':
        return notify(`Maximizing ${name} went wrong`);
    }
  };

  // The panel's choices: each quadrant's app, with the open program's own
  // path while it's open, and the programs open now.
  const choices = (): QuadrantChoices => {
    const programs = windows.openPrograms();
    const apps = core.quadrantApps();
    const quadrants = {} as QuadrantChoices['quadrants'];
    for (const quadrant of QUADRANTS) {
      const app = apps[quadrant];
      const open = app && programs.find(({ exe }) => sameProgram(exe, app.exe));
      quadrants[quadrant] = app
        ? { name: app.name, exe: open?.exe ?? app.exe, open: Boolean(open) }
        : null;
    }
    return { type: 'quadrantChoices', quadrants, programs };
  };

  // Picks a quadrant's app: only a program open now, or the quadrant's own
  // app (picked again, say after an update), since it may be started later.
  const pick = (quadrant: Quadrant, exe: string | null) => {
    const current = core.quadrantApps()[quadrant];
    const known =
      exe === null ||
      (current && sameProgram(current.exe, exe)) ||
      windows.openPrograms().some((program) => sameProgram(program.exe, exe));
    if (!known) {
      notify("That program isn't open any more");
    } else {
      const answer = core.setQuadrantApp(
        quadrant,
        exe === null ? null : { name: nameOf(exe), exe },
      );
      if (!answer.ok) {
        toViewer(answer.error);
      }
    }
    toViewer(choices());
  };

  const sendWebAddresses = () =>
    toViewer({ type: 'webAddresses', addresses: core.webAddresses() });
  const sendWatchHistory = () =>
    toViewer({ type: 'watchHistory', videos: core.watchHistory() });
  const sendProtonVpn = async () =>
    toViewer({ type: 'protonVpn', ...(await windows.protonVpn()) });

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
    const chrome =
      Object.values(core.quadrantApps()).find(
        (app) => app && nameOf(app.exe).toLowerCase() === 'chrome',
      )?.exe ?? windows.installedChrome();
    if (!chrome) {
      notify("Chrome isn't installed");
    } else if (!(await windows.startProgram(chrome, [url]))) {
      notify("Chrome couldn't be started");
    }
  };

  // Plays a video from the watch history again: only one in it, so the
  // phone can't ask for just any file to be opened.
  const playWatched = async (file: string) => {
    const video = core
      .watchHistory()
      .find((each) => each.file.toLowerCase() === file.toLowerCase());
    if (!video) {
      return;
    }
    if (!windows.fileExists(video.file)) {
      notify(`${video.name} isn't there any more`);
    } else if (!(await windows.playInVlc(video.file))) {
      notify("VLC couldn't be started");
    }
  };

  // Logged rather than lost: nothing waits on these.
  const run = (what: string, action: () => Promise<void>) =>
    void action().catch((error: unknown) =>
      console.error(`${what} went wrong:`, error),
    );

  return {
    take: (message) => {
      switch (message.type) {
        case 'quadrantApp':
          return run('Bringing a quadrant app forward', async () => {
            const notice = noticeFor(await bring(message.quadrant));
            if (notice) {
              notify(notice);
            }
          });
        case 'placeAll':
          return run("Placing the quadrants' apps", placeAll);
        case 'maximize':
          return run('Maximizing the app in focus', maximize);
        case 'askQuadrantChoices':
          // The panel's contents; Proton VPN's once looked up (it runs two
          // commands).
          toViewer(choices());
          sendWebAddresses();
          sendWatchHistory();
          return run("Looking up Proton VPN's state", sendProtonVpn);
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
        case 'protonVpnDo':
          return run(`Proton VPN's ${message.do}`, async () => {
            await (message.do === 'start'
              ? windows.startProtonVpn()
              : windows.quitProtonVpn());
            await sendProtonVpn();
          });
        case 'playWatched':
          return run('Playing a watched video', () =>
            playWatched(message.file),
          );
        case 'setQuadrantApp':
          return pick(message.quadrant, message.exe);
      }
    },
  };
};
