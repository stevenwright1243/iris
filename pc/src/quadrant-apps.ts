// The Picture page's controls for the LG's apps (Hermit Purple's
// quadrant-apps.ts and its quadrant buttons' notices): a quadrant button
// brings its quadrant's app forward, starting it first if it has no window
// open; Place all does every quadrant in turn; the Fill button maximizes
// the program in focus, then makes it full screen; and the panel picks each quadrant's app
// from the programs open now. Each move waits its turn among the clicks
// and keys (picture-input.ts); waiting for a started app's window doesn't,
// so taps go on meanwhile. What the user should know comes back to the
// viewer as notices, in Hermit Purple's words.
//
// This file also makes the app menus (apps/) and hands each its messages.
import { nameOf, sameProgram } from './app-windows';
import {
  sleep,
  type AppMenu,
  type AppMenuContext,
  type Brought,
  type Readers,
} from './apps/app-menu';
import { chromeMenu, chromeReaders } from './apps/chrome/chrome-menu';
import {
  crunchyrollMenu,
  crunchyrollReaders,
} from './apps/crunchyroll/crunchyroll-menu';
import { discordMenu, discordReaders } from './apps/discord/discord-menu';
import { explorerMenu, explorerReaders } from './apps/explorer/explorer-menu';
import {
  protonVpnMenu,
  protonVpnReaders,
} from './apps/proton-vpn/proton-vpn-menu';
import {
  qbittorrentMenu,
  qbittorrentReaders,
} from './apps/qbittorrent/qbittorrent-menu';
import type { VideoLibrary } from './apps/vlc/video-library';
import { vlcMenu, vlcReaders } from './apps/vlc/vlc-menu';
import {
  QUADRANTS,
  type PictureAppControl,
  type PictureFromPc,
  type Quadrant,
  type QuadrantChoices,
} from './contract';
import type { IrisCore } from './iris-core';
import type { PictureInputs } from './picture-input';
import type { QuadrantApp } from './settings';
import type { Fill, PixelRect, WindowMove, WindowsPort } from './windows-port';

export interface AppControlsOptions {
  /** How long a started app has to open its window (tests make it short). */
  startMs?: number;
  /** How often to look for its window meanwhile. */
  lookMs?: number;
  /** How long after its window opens to look again, past a splash screen. */
  settleMs?: number;
  /** How long a full-screen app is looked for as the phone app opens. */
  fullScreenMs?: number;
  /** How long Chrome has to quit before its graphics switch (tests make it short). */
  chromeQuitMs?: number;
  /** How long qBittorrent has to quit (tests make it short). */
  qbittorrentQuitMs?: number;
}

/** Takes the viewer's app controls (`take`), answering on `toViewer`. */
export interface AppControls {
  take(message: PictureAppControl): void;
}

// The quadrant buttons' own messages: the quadrants and the panel that picks
// their apps. Each app's messages are in its own menu (apps/).
export type QuadrantMessage = Extract<
  PictureAppControl,
  {
    type:
      | 'quadrantApp'
      | 'focusLgFront'
      | 'askFocusedWindow'
      | 'askLgFullScreen'
      | 'fill'
      | 'placeAll'
      | 'askQuadrantChoices'
      | 'setQuadrantApp';
  }
>;

const isQuadrant = (value: unknown): value is Quadrant =>
  QUADRANTS.includes(value as Quadrant);

export const quadrantReaders: Readers<QuadrantMessage> = {
  quadrantApp: ({ quadrant }) =>
    isQuadrant(quadrant) ? { type: 'quadrantApp', quadrant } : undefined,
  focusLgFront: () => ({ type: 'focusLgFront' }),
  askFocusedWindow: () => ({ type: 'askFocusedWindow' }),
  askLgFullScreen: () => ({ type: 'askLgFullScreen' }),
  fill: () => ({ type: 'fill' }),
  placeAll: () => ({ type: 'placeAll' }),
  askQuadrantChoices: () => ({ type: 'askQuadrantChoices' }),
  setQuadrantApp: ({ quadrant, exe }) =>
    isQuadrant(quadrant) &&
    (exe === null || (typeof exe === 'string' && exe !== ''))
      ? { type: 'setQuadrantApp', quadrant, exe }
      : undefined,
};

// How long a started app has to open its window, and how often to look for
// it (listing the windows takes about 2 ms).
const START_MS = 20_000;
const LOOK_MS = 250;
// A moment more after its window opens, in case that was a splash screen
// that gives way to the real one.
const SETTLE_MS = 500;

// How long a full-screen app is looked for as the phone app opens.
const FULL_SCREEN_MS = 2000;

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
    case 'keptFullScreen':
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

// The quadrant buttons' menu: what it does with its messages, and what the
// quadrant panel shows besides the choices (the other menus' contents).
const quadrantMenu = (
  { windows, inTurn, toViewer, notify, run, bringApp }: AppMenuContext,
  {
    core,
    panel,
    lookMs,
    fullScreenMs,
    leaveHpView,
    shownBounds,
  }: {
    core: Pick<IrisCore, 'quadrantApps' | 'setQuadrantApp'>;
    /** Ends HP view, if it's on, before a quadrant button or Place all. */
    leaveHpView: () => Promise<void>;
    /** Where the picture is on the desktop now (the LG, or HP view's HP). */
    shownBounds: () => PixelRect | undefined;
    /** What the panel opens with besides the choices. */
    panel: {
      sendWebAddresses: () => void;
      sendWatchHistory: () => void;
      sendProtonVpn: () => Promise<void>;
    };
    lookMs: number;
    fullScreenMs: number;
  },
): AppMenu<QuadrantMessage> => {
  // Brings a quadrant's app forward.
  const bring = async (
    quadrant: Quadrant,
    keepFullScreen: boolean,
  ): Promise<Brought> => {
    const app = core.quadrantApps()[quadrant];
    return app ? bringApp(app, quadrant, keepFullScreen) : { outcome: 'noApp' };
  };

  // A quadrant button: its app brought forward. One that's full screen on
  // the LG stays so, and the phone app is told, to show the whole LG (the
  // user's ask, 2026-12-09). In HP view, HP view ends first (the user's
  // choice, 2026-12-15), as it does for Place all.
  const quadrantButton = async (quadrant: Quadrant) => {
    await leaveHpView();
    const brought = await bring(quadrant, true);
    // In the PC app's log, so a press that went wrong can be looked into.
    console.log(`Quadrant button ${quadrant}: ${brought.outcome}`);
    if (brought.outcome === 'keptFullScreen') {
      toViewer({ type: 'quadrantFullScreen', quadrant });
    }
    const notice = noticeFor(brought);
    if (notice) {
      notify(notice);
    }
  };

  // Whether the front app on the LG is full screen, for the phone app as
  // it opens. It's asked just as the LG goes to 4K for the viewer, and a
  // full-screen app takes the new size a moment after: so once that change
  // has been made, it's looked for until found, for a while.
  const sendLgFullScreen = async () => {
    await inTurn('Waiting for the LG', async () => {}, undefined);
    for (
      let waited = 0;
      !windows.lgFrontIsFullScreen() && waited < fullScreenMs;
      waited += lookMs
    ) {
      await sleep(lookMs);
    }
    toViewer({
      type: 'lgFullScreen',
      fullScreen: windows.lgFrontIsFullScreen(),
    });
  };

  // Place all: each quadrant's app in turn, out of full screen too, then
  // how it went, in the quadrant buttons' words (Windows not bringing one
  // to the front still counts as placed: it's in its quadrant).
  const placeAll = async () => {
    await leaveHpView();
    const results: Brought[] = [];
    for (const quadrant of QUADRANTS) {
      results.push(await bring(quadrant, false));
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

  // The Fill button, in its turn, so a tap just before has landed.
  const fill = async () => {
    const { outcome, name = 'The app' } = await inTurn<{
      outcome: Fill | 'failed';
      name?: string;
    }>('Filling the LG with the app in focus', () => windows.fillFocused(), {
      outcome: 'failed',
    });
    switch (outcome) {
      case 'maximized':
      case 'enteredFullScreen':
      case 'leftFullScreen':
      case 'noFocus':
        return;
      case 'noFullScreen':
        return notify(`${name} didn't go full screen`);
      case 'noWindow':
        return notify('No app is in focus to fill the LG');
      case 'noLg':
        return notify("The LG isn't connected");
      case 'admin':
        return notify(
          `${name} runs as admin, so Windows won't let it be moved`,
        );
      case 'fullScreen':
        return notify(`${name} stayed full screen: leave it with its own key`);
      case 'failed':
        return notify(`Filling the LG with ${name} went wrong`);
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

  return {
    take: (message) => {
      switch (message.type) {
        case 'quadrantApp':
          return run('Bringing a quadrant app forward', () =>
            quadrantButton(message.quadrant),
          );
        case 'askFocusedWindow':
          // In its turn, so a tap just before (focusing a window) has landed.
          return run('Finding the window in focus', async () => {
            const middle = await inTurn(
              'Finding the window in focus',
              async () => {
                const at = windows.focusedWindowMiddle();
                const shown = shownBounds();
                if (!at || !shown) {
                  return null;
                }
                const x = (at.x - shown.x) / shown.width;
                const y = (at.y - shown.y) / shown.height;
                return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
              },
              null,
            );
            toViewer({ type: 'focusedWindow', middle });
          });
        case 'askLgFullScreen':
          return run('Looking for a full-screen app', sendLgFullScreen);
        case 'focusLgFront':
          // In its turn, after any tap before it.
          return run('Focusing the front app on the LG', async () => {
            await inTurn(
              'Focusing the front app on the LG',
              () => windows.focusLgFront(),
              false,
            );
          });
        case 'placeAll':
          return run("Placing the quadrants' apps", placeAll);
        case 'fill':
          return run('Filling the LG with the app in focus', fill);
        case 'askQuadrantChoices':
          // The panel's contents; Proton VPN's once looked up (it runs two
          // commands).
          toViewer(choices());
          panel.sendWebAddresses();
          panel.sendWatchHistory();
          return run("Looking up Proton VPN's state", panel.sendProtonVpn);
        case 'setQuadrantApp':
          return pick(message.quadrant, message.exe);
      }
    },
  };
};

export const appControls = (
  {
    windows,
    inTurn,
    core,
    toViewer,
    library,
    leaveHpView,
    shownBounds,
  }: {
    library: VideoLibrary;
    /** Ends HP view, if it's on, before a quadrant button or Place all. */
    leaveHpView: () => Promise<void>;
    /** Where the picture is on the desktop now (the LG, or HP view's HP). */
    shownBounds: () => PixelRect | undefined;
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
      | 'explorerFolders'
      | 'setExplorerFolders'
      | 'lastVoiceChannel'
      | 'recentVoiceChannels'
      | 'rememberVoiceChannel'
      | 'qbittorrentPaused'
      | 'setQbittorrentPaused'
    >;
    toViewer: (message: PictureFromPc) => void;
  },
  {
    startMs = START_MS,
    lookMs = LOOK_MS,
    settleMs = SETTLE_MS,
    fullScreenMs = FULL_SCREEN_MS,
    chromeQuitMs,
    qbittorrentQuitMs,
  }: AppControlsOptions = {},
): AppControls => {
  const notify = (message: string) => toViewer({ type: 'notice', message });

  // Logged rather than lost: nothing waits on these.
  const run = (what: string, action: () => Promise<void>) =>
    void action().catch((error: unknown) =>
      console.error(`${what} went wrong:`, error),
    );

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

  // Brings an app forward into a quadrant: started first if it has no
  // window. `keepFullScreen`: one full screen on the LG stays so.
  const bringApp = async (
    { name, exe }: QuadrantApp,
    quadrant: Quadrant,
    keepFullScreen: boolean,
  ): Promise<Brought> => {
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
    const outcome = await inTurn<WindowMove | 'keptFullScreen' | 'failed'>(
      `Bringing ${name} forward`,
      () => windows.placeApp(exe, quadrant, keepFullScreen),
      'failed',
    );
    return { outcome, name };
  };

  const context: AppMenuContext = {
    windows,
    inTurn,
    toViewer,
    notify,
    run,
    bringApp,
  };

  const chrome = chromeMenu(
    context,
    { core },
    { quitMs: chromeQuitMs, lookMs },
  );
  const vlc = vlcMenu(context, { core, library });
  const protonVpn = protonVpnMenu(context);

  // Each app menu's messages by type, from the keys of its readers: a
  // message goes to the menu whose reader reads it.
  const menus = new Map<string, (message: PictureAppControl) => void>();
  const add = <M extends PictureAppControl>(
    readers: Readers<M>,
    menu: AppMenu<M>,
  ) => {
    for (const type of Object.keys(readers)) {
      // `as`: the type has a reader here, so the message is one of `M`.
      menus.set(type, (message) => menu.take(message as M));
    }
  };
  add(
    quadrantReaders,
    quadrantMenu(context, {
      core,
      panel: {
        sendWebAddresses: chrome.sendWebAddresses,
        sendWatchHistory: vlc.sendWatchHistory,
        sendProtonVpn: protonVpn.sendProtonVpn,
      },
      lookMs,
      fullScreenMs,
      leaveHpView,
      shownBounds,
    }),
  );
  add(chromeReaders, chrome);
  add(
    explorerReaders,
    explorerMenu(context, { core, playQueued: vlc.playQueued }),
  );
  add(vlcReaders, vlc);
  add(discordReaders, discordMenu(context, { core }));
  add(
    qbittorrentReaders,
    qbittorrentMenu(
      context,
      {
        core,
        bringApp: async (app, quadrant) =>
          noticeFor(await bringApp(app, quadrant, false)),
        sendProtonVpn: protonVpn.sendProtonVpn,
      },
      { quitMs: qbittorrentQuitMs, lookMs },
    ),
  );
  add(protonVpnReaders, protonVpn);
  add(crunchyrollReaders, crunchyrollMenu(context));

  return {
    take: (message) => menus.get(message.type)?.(message),
  };
};
