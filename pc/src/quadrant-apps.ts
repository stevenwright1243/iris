// The Picture page's controls for the LG's apps (Hermit Purple's
// quadrant-apps.ts and its quadrant buttons' notices): a quadrant button
// brings its quadrant's app forward, starting it first if it has no window
// open; Place all does every quadrant in turn; the Fill button maximizes
// the program in focus, then makes it full screen; and the panel picks each quadrant's app
// from the programs open now. Each move waits its turn among the clicks
// and keys (picture-input.ts); waiting for a started app's window doesn't,
// so taps go on meanwhile. What the user should know comes back to the
// viewer as notices, in Hermit Purple's words.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { nameOf, sameProgram } from './app-windows';
import { folderName, folderPath, inWatchOrder } from './explorer-folder';
import { pressesWith, type KeyPress } from './keys';
import type { VideoLibrary } from './video-library';
import type { VlcState } from './vlc';
import { webAddress } from './web-address';
import type { DiscordVoice } from './discord';
import {
  QUADRANTS,
  type DiscordAction,
  type PictureAppControl,
  type PictureFromPc,
  type Quadrant,
  type QuadrantChoices,
  type VlcButtonName,
} from './contract';
import type { IrisCore } from './iris-core';
import type { PictureInputs } from './picture-input';
import { qbittorrentMenu } from './qbittorrent-menu';
import type { QuadrantApp } from './settings';
import type { Fill, WindowMove, WindowsPort } from './windows-port';

/** How bringing a quadrant's app forward went, with the app's name. */
type Brought =
  | { outcome: 'noApp' | 'alreadyStarting' }
  | {
      outcome:
        | WindowMove
        | 'keptFullScreen'
        | 'notStarted'
        | 'didntOpen'
        | 'failed';
      name: string;
    };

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

// How long a started app has to open its window, and how often to look for
// it (listing the windows takes about 2 ms).
const START_MS = 20_000;
const LOOK_MS = 250;
// A moment more after its window opens, in case that was a splash screen
// that gives way to the real one.
const SETTLE_MS = 500;

// How long a full-screen app is looked for as the phone app opens.
const FULL_SCREEN_MS = 2000;

// How long Chrome has to quit (it saves its windows and tabs first).
const CHROME_QUIT_MS = 15_000;

// How many of the last watched videos' folders File Explorer's menu shows.
const RECENT_FOLDERS = 5;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// VLC's Open shortcuts: Open File (Ctrl+O), Open Multiple Files
// (Ctrl+Shift+O) and the Open dialog's Enqueue (Alt+E).
const VLC_KEYS: Partial<Record<VlcButtonName, KeyPress[]>> = {
  openFile: pressesWith(['ctrl'], 0x4f),
  openFiles: pressesWith(['ctrl', 'shift'], 0x4f),
  enqueue: pressesWith(['alt'], 0x45),
};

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

export const appControls = (
  {
    windows,
    inTurn,
    core,
    toViewer,
    library,
  }: {
    library: VideoLibrary;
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
    chromeQuitMs = CHROME_QUIT_MS,
    qbittorrentQuitMs,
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
  // user's ask, 2026-12-09).
  const quadrantButton = async (quadrant: Quadrant) => {
    const brought = await bring(quadrant, true);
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

  const sendWebAddresses = () =>
    toViewer({ type: 'webAddresses', addresses: core.webAddresses() });
  const sendWatchHistory = () =>
    toViewer({ type: 'watchHistory', videos: core.watchHistory() });
  const sendProtonVpn = async () =>
    toViewer({ type: 'protonVpn', ...(await windows.protonVpn()) });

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

  const sendVlc = (state: VlcState) => toViewer({ type: 'vlc', ...state });

  // A VLC panel button. The Open ones are VLC's keyboard shortcuts in its
  // own window, brought forward first (started if need be), in their turn
  // among the clicks and keys; Enqueue is the Open dialog's, so it goes to
  // whatever has focus. The rest go through VLC's rc interface.
  const vlcButton = async (button: VlcButtonName) => {
    const keys = VLC_KEYS[button];
    if (keys) {
      await inTurn(
        `VLC's ${button}`,
        async () => {
          if (button === 'enqueue' || (await windows.bringVlcForward())) {
            windows.sendKeys(keys);
          }
        },
        undefined,
      );
      sendVlc(await windows.vlcState());
      return;
    }
    const answer = await windows.vlcButton(button);
    if (answer && 'volume' in answer && !('state' in answer)) {
      toViewer({ type: 'vlcVolume', volume: answer.volume });
    } else if (answer) {
      sendVlc(answer as VlcState);
    }
  };

  const sendLibrary = async () =>
    toViewer({
      type: 'videoLibrary',
      folder: library.folder,
      ...(await library.library(core.watchHistory())),
    });

  // Plays a video from the library with the rest of its folder queued; the
  // phone app asks VLC again a moment later, for the new video's tracks.
  const playFromLibrary = async (file: string) => {
    const files = await library.toPlay(file);
    if (!files) {
      notify("That video isn't there any more");
    } else if (!(await windows.playVideosInVlc(files))) {
      notify("VLC couldn't be started");
    } else {
      const queued = files.length - 1;
      notify(
        queued === 0
          ? 'Playing in VLC'
          : `Playing in VLC, ${queued} more queued`,
      );
    }
  };

  // File Explorer's menu: its folder shortcuts, and the folders of the
  // videos last watched (the user's ask, 2026-12-04: three episodes of one
  // series and two films are three folders), each video's own folder.
  const sameFolder = (one: string, other: string) =>
    one.toLowerCase() === other.toLowerCase();
  const recentFolders = () => {
    const recent: string[] = [];
    for (const { file } of core.watchHistory()) {
      const folder = path.win32.dirname(file);
      if (
        recent.length < RECENT_FOLDERS &&
        !recent.some((each) => sameFolder(each, folder)) &&
        windows.folderExists(folder)
      ) {
        recent.push(folder);
      }
    }
    return recent;
  };
  const sendExplorerFolders = () =>
    toViewer({
      type: 'explorerFolders',
      folders: core.explorerFolders(),
      recent: recentFolders(),
    });
  const saveFolders = (folders: string[]) => {
    const answer = core.setExplorerFolders(folders);
    if (!answer.ok) {
      toViewer(answer.error);
    }
    sendExplorerFolders();
  };

  // Adds a folder shortcut: one picked on the phone (it must be there), or
  // the folder the File Explorer window in focus shows, in its turn after
  // any tap before.
  const addExplorerFolder = async (picked: string | undefined) => {
    let folder: string | undefined;
    if (picked === undefined) {
      folder = await inTurn(
        "Reading File Explorer's folder",
        () => windows.explorerFolder(),
        undefined,
      );
      if (!folder) {
        notify('No File Explorer window in focus shows a folder');
        return;
      }
    } else {
      folder = folderPath(picked);
      if (!folder || !windows.folderExists(folder)) {
        notify("That folder isn't there");
        return;
      }
    }
    const added = folder;
    const folders = core.explorerFolders();
    const saved = folders.find((each) => sameFolder(each, added));
    if (saved) {
      notify(`${folderName(saved)} is already there`);
      sendExplorerFolders();
      return;
    }
    saveFolders([...folders, added]);
    notify(`${folderName(added)} added`);
  };

  // Opens a folder shortcut (only one the menu shows, so the phone can't ask
  // for just any folder) in the File Explorer window in focus, in its turn.
  const openExplorerFolder = async (asked: string) => {
    const folder = [...core.explorerFolders(), ...recentFolders()].find(
      (each) => sameFolder(each, asked),
    );
    if (!folder) {
      return;
    }
    if (!windows.folderExists(folder)) {
      notify(`${folderName(folder)} isn't there any more`);
      return;
    }
    const opened = await inTurn(
      `Opening ${folder}`,
      () => windows.openInExplorer(folder),
      false,
    );
    if (!opened) {
      notify(`File Explorer couldn't open ${folderName(folder)}`);
    }
  };

  // File Explorer's Play selected in VLC (the user's ask, 2026-12-04): the
  // files selected there, read in their turn after any tap before, played
  // in watch order, by name (the first now, the rest queued, as the video
  // library's are).
  const playExplorerSelection = async () => {
    const selected = await inTurn(
      "Reading File Explorer's selection",
      () => windows.explorerSelection(),
      undefined,
    );
    const files = selected && inWatchOrder(selected);
    if (!files) {
      notify('No File Explorer window is in focus');
    } else if (files.length === 0) {
      notify('Select some videos in File Explorer first');
    } else if (!(await windows.playVideosInVlc(files))) {
      notify("VLC couldn't be started");
    } else {
      const queued = files.length - 1;
      notify(
        queued === 0
          ? 'Playing in VLC'
          : `Playing in VLC, ${queued} more queued`,
      );
    }
  };

  // Discord's menu (discord.ts): Mute and Deafen answer the voice state,
  // the rest a notice. Each waits its turn among the clicks and keys.
  const sendDiscordVoice = (voice: DiscordVoice) =>
    toViewer({ type: 'discordVoice', ...voice });
  // Reconnect joins the voice channel Discord was last seen in; Disconnect
  // first notes the one it's in, so Reconnect can come back to it.
  // `last` is the channel Reconnect joins: the one last seen, or (the menu's
  // "Join a server") one of the saved server channels.
  const discord = async (
    action: DiscordAction,
    last = core.lastVoiceChannel(),
  ) => {
    if (action === 'reconnect' && !last) {
      notify("Iris hasn't seen Discord in a voice channel yet");
      return;
    }
    const { notice, voice } = await inTurn(
      `Discord's ${action}`,
      async () => {
        if (action === 'disconnect') {
          const now = (await windows.discordPanel())?.voice;
          if (now?.link) {
            core.rememberVoiceChannel({
              channel: now.channel,
              server: now.server,
              link: now.link,
            });
          }
        }
        return windows.discord(action, last);
      },
      { notice: `Discord's ${action} went wrong` },
    );
    if (notice) {
      notify(notice);
    } else if (action === 'reconnect' && last) {
      notify(
        `Joining ${last.channel}${last.server ? ` (${last.server})` : ''}`,
      );
    }
    if (voice) {
      sendDiscordVoice(voice);
    }
  };

  // The menu's "Join a server": the voice channels of the last servers
  // joined, and joining one. The link is looked up in that saved list, never
  // used as the phone sent it.
  const sendDiscordServers = () =>
    toViewer({ type: 'discordServers', servers: core.recentVoiceChannels() });
  const joinDiscordServer = async (link: string) => {
    const channel = core
      .recentVoiceChannels()
      .find((each) => each.link === link);
    if (channel) {
      await discord('reconnect', channel);
    } else {
      notify("Iris doesn't know that voice channel");
    }
    sendDiscordServers();
  };

  // The streams in Discord's call (discord-streams.ts), as they are now.
  const sendDiscordStreams = async (show?: boolean) =>
    toViewer({
      type: 'discordStreams',
      ...(await windows.discordStreams(show)),
    });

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
        if (waited >= chromeQuitMs) {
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

  // Crunchyroll's dubs and subtitles (crunchyroll.ts), one picked first if
  // given. Not a click, so it doesn't wait its turn among them.
  const crunchyroll = async (pick?: {
    kind: 'audio' | 'subtitles';
    name: string;
  }) => {
    const tracks = await windows.crunchyroll(pick);
    if (
      tracks &&
      pick &&
      !tracks[pick.kind].some(
        ({ name, playing }) => playing && name === pick.name,
      )
    ) {
      notify(`Crunchyroll didn't change to ${pick.name}`);
    }
    toViewer({
      type: 'crunchyroll',
      state: tracks ? 'open' : 'noPlayer',
      audio: tracks?.audio ?? [],
      subtitles: tracks?.subtitles ?? [],
    });
  };

  // qBittorrent's menu (qbittorrent-menu.ts).
  const torrents = qbittorrentMenu(
    {
      windows,
      core,
      inTurn,
      toViewer,
      bringApp: async (app, quadrant) =>
        noticeFor(await bringApp(app, quadrant, false)),
      sendProtonVpn,
    },
    { quitMs: qbittorrentQuitMs, lookMs },
  );

  // Logged rather than lost: nothing waits on these.
  const run = (what: string, action: () => Promise<void>) =>
    void action().catch((error: unknown) =>
      console.error(`${what} went wrong:`, error),
    );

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
                const lg = windows.lgBounds();
                if (!at || !lg) {
                  return null;
                }
                const x = (at.x - lg.x) / lg.width;
                const y = (at.y - lg.y) / lg.height;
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
            if (message.do === 'start') {
              await windows.startProtonVpn();
            } else if (!(await windows.quitProtonVpn())) {
              notify(
                "Proton VPN wouldn't disconnect, so it's left running: disconnect it in its window, then quit",
              );
            }
            await sendProtonVpn();
          });
        case 'playWatched':
          return run('Playing a watched video', () =>
            playWatched(message.file),
          );
        case 'askVlc':
          // VLC's menu also lists the watch history.
          sendWatchHistory();
          return run('Asking VLC', async () =>
            sendVlc(await windows.vlcState()),
          );
        case 'vlcButton':
          return run(`VLC's ${message.button}`, () =>
            vlcButton(message.button),
          );
        case 'vlcTrack':
          return run("Picking VLC's track", async () =>
            sendVlc(await windows.vlcTrack(message.kind, message.id)),
          );
        case 'askLibrary':
          return run('Reading the video library', sendLibrary);
        case 'askTitle':
          return run("Reading a title's videos", async () => {
            const videos = await library.titleVideos(
              message.path,
              core.watchHistory(),
            );
            if (videos) {
              toViewer({ type: 'titleVideos', path: message.path, videos });
            }
          });
        case 'playFromLibrary':
          return run('Playing from the library', () =>
            playFromLibrary(message.file),
          );
        case 'setQuadrantApp':
          return pick(message.quadrant, message.exe);
        case 'askExplorerFolders':
          return sendExplorerFolders();
        case 'addExplorerFolder':
          return run('Adding a folder shortcut', () =>
            addExplorerFolder(message.folder),
          );
        case 'removeExplorerFolder':
          return saveFolders(
            core
              .explorerFolders()
              .filter((each) => !sameFolder(each, message.folder)),
          );
        case 'openExplorerFolder':
          return run('Opening a folder shortcut', () =>
            openExplorerFolder(message.folder),
          );
        case 'askDiscord':
          return run("Reading Discord's state", async () =>
            sendDiscordVoice(await windows.discordVoice()),
          );
        case 'discord':
          return run(`Discord's ${message.do}`, () => discord(message.do));
        case 'askDiscordServers':
          return run("Reading Discord's servers", async () =>
            sendDiscordServers(),
          );
        case 'discordJoin':
          return run(`Joining a Discord server's voice channel`, () =>
            joinDiscordServer(message.link),
          );
        // Discord's call, through its local API (discord-api.ts): not a
        // click, so it doesn't wait its turn.
        case 'askDiscordCall':
          return run("Reading Discord's call", async () =>
            toViewer({
              type: 'discordCall',
              ...(await windows.discordCall(message.approve === true)),
            }),
          );
        case 'setDiscordPerson':
          return run("Setting a volume in Discord's call", async () =>
            toViewer({
              type: 'discordCall',
              ...(await windows.setDiscordPerson(message.id, {
                volume: message.volume,
                muted: message.muted,
              })),
            }),
          );
        case 'askDiscordStreams':
          return run("Reading Discord's streams", () =>
            sendDiscordStreams(message.show),
          );
        case 'discordStreamsDo':
          return run(`Discord's streams' ${message.do}`, async () => {
            const notice = await inTurn(
              `Discord's streams' ${message.do}`,
              () => windows.discordStreamsDo(message.do, message.streams),
              "Discord's streams went wrong",
            );
            if (notice) {
              notify(notice);
            }
            await sendDiscordStreams();
          });
        case 'setDiscordStream':
          return run("Setting a Discord stream's volume", async () => {
            await inTurn(
              "Setting a Discord stream's volume",
              () => windows.setDiscordStream(message.id, message.volume),
              undefined,
            );
            await sendDiscordStreams();
          });
        case 'askChromeGpu':
          return sendChromeGpu();
        case 'setChromeGpu':
          return run("Switching Chrome's graphics acceleration", () =>
            setChromeGpu(message.on),
          );
        case 'askCrunchyroll':
          return run("Reading Crunchyroll's languages", () => crunchyroll());
        case 'crunchyrollTrack':
          return run("Changing Crunchyroll's language", () =>
            crunchyroll({ kind: message.kind, name: message.name }),
          );
        case 'playExplorerSelection':
          return run(
            "Playing File Explorer's selection",
            playExplorerSelection,
          );
        case 'askQbittorrent':
          return run("Reading qBittorrent's state", () =>
            torrents.ask(message.torrentsOnly === true),
          );
        case 'qbittorrentDo':
          return run(`qBittorrent's ${message.do}`, () =>
            torrents.do(message.do),
          );
      }
    },
  };
};
