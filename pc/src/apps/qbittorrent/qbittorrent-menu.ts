// qBittorrent's menu on the Picture page (the user's ask, 2026-12-05),
// opened from Chrome's menu's qBittorrent button: qBittorrent brought into
// Chrome's quadrant for now (Chrome stays its app, behind it) and back;
// Stop, Pause and Resume for the torrents; the folder of the torrent that
// finished last, in File Explorer; and Close, which quits qBittorrent for
// real. Its torrents come through its Web UI (qbittorrent.ts).
//
// qBittorrent 5 has no pause, only stop, and doesn't record when a torrent
// was stopped. So Stop and Pause both stop every torrent that isn't
// stopped; Pause also notes which and when (the `qbittorrentPaused`
// setting), and Resume starts again only those it stopped within the last
// 24 hours (the user's choice, 2026-12-05). Torrents stopped by Stop, or in
// qBittorrent itself, are never resumed by it.
import path from 'node:path';
import { nameOf } from '../../app-windows';
import {
  QBITTORRENT_ACTIONS,
  QUADRANTS,
  type PictureAppControl,
  type PictureQbittorrent,
  type QbittorrentAction,
  type Quadrant,
} from '../../contract';
import type { IrisCore } from '../../iris-core';
import type { PausedTorrent, QuadrantApp } from '../../settings';
import type { Torrent } from '../../windows-port';
import {
  sleep,
  type AppMenu,
  type AppMenuContext,
  type Readers,
} from '../app-menu';

export type QbittorrentMessage = Extract<
  PictureAppControl,
  { type: 'askQbittorrent' | 'qbittorrentDo' }
>;

export const qbittorrentReaders: Readers<QbittorrentMessage> = {
  askQbittorrent: ({ torrentsOnly }) =>
    torrentsOnly === true
      ? { type: 'askQbittorrent', torrentsOnly: true }
      : { type: 'askQbittorrent' },
  qbittorrentDo: ({ do: does }) =>
    QBITTORRENT_ACTIONS.includes(does as QbittorrentAction)
      ? { type: 'qbittorrentDo', do: does as QbittorrentAction }
      : undefined,
};

/** How long after Pause its Resume still starts a torrent again. */
export const RESUME_WITHIN_MS = 24 * 60 * 60 * 1000;

// How long qBittorrent has to quit (it was gone within a second here).
const QUIT_MS = 15_000;
const LOOK_MS = 250;

/** Whether a torrent is stopped (qBittorrent's `stoppedDL` and `stoppedUP`). */
export const isStopped = (torrent: Torrent) =>
  torrent.state.startsWith('stopped');

/** The torrents Pause stopped within the last 24 hours of `now`. */
export const recentlyPaused = (paused: PausedTorrent[], now: number) =>
  paused.filter(
    ({ pausedAt }) => now - Date.parse(pausedAt) <= RESUME_WITHIN_MS,
  );

/** The torrent that finished downloading last, if any has. */
export const latestDone = (torrents: Torrent[]) =>
  torrents
    .filter(({ completedOn }) => completedOn > 0)
    .reduce<Torrent | undefined>(
      (latest, each) =>
        !latest || each.completedOn > latest.completedOn ? each : latest,
      undefined,
    );

const count = (n: number) => (n === 1 ? '1 torrent' : `${n} torrents`);

export interface QbittorrentMenuOptions {
  /** How long qBittorrent has to quit (tests make it short). */
  quitMs?: number;
  /** How often to look meanwhile. */
  lookMs?: number;
}

export const qbittorrentMenu = (
  { windows, inTurn, toViewer, notify, run }: AppMenuContext,
  {
    core,
    bringApp,
    sendProtonVpn,
  }: {
    core: Pick<
      IrisCore,
      'quadrantApps' | 'qbittorrentPaused' | 'setQbittorrentPaused'
    >;
    /** Brings an app forward into a quadrant (started if need be); what to tell the user, if anything. */
    bringApp: (
      app: QuadrantApp,
      quadrant: Quadrant,
    ) => Promise<string | undefined>;
    /** Proton VPN's state, sent (its row is at the menu's top). */
    sendProtonVpn: () => Promise<void>;
  },
  { quitMs = QUIT_MS, lookMs = LOOK_MS }: QbittorrentMenuOptions = {},
): AppMenu<QbittorrentMessage> => {
  // qBittorrent's processes now (none if the list can't be read).
  const processes = async () =>
    (await windows.listProcesses().catch(() => [])).filter(
      ({ path: exe }) =>
        exe !== undefined &&
        path.win32.basename(exe).toLowerCase() === 'qbittorrent.exe',
    );

  // The quadrant whose app is the program named `name` (e.g. `chrome`).
  const quadrantOf = (name: string) => {
    const apps = core.quadrantApps();
    const quadrant = QUADRANTS.find(
      (each) => apps[each] && nameOf(apps[each].exe).toLowerCase() === name,
    );
    return quadrant && { quadrant, app: apps[quadrant]! };
  };

  const savePaused = (paused: PausedTorrent[]) => {
    const answer = core.setQbittorrentPaused(paused);
    if (!answer.ok) {
      toViewer(answer.error);
    }
  };

  // How qBittorrent stands, for the menu.
  const sendState = async () => {
    const torrents = await windows.qbittorrentTorrents();
    const none = { active: 0, resumable: 0, latest: null, downloading: [] };
    let message: PictureQbittorrent;
    if (torrents) {
      const recent = recentlyPaused(core.qbittorrentPaused(), Date.now());
      message = {
        type: 'qbittorrent',
        state: 'running',
        active: torrents.filter((each) => !isStopped(each)).length,
        resumable: torrents.filter(
          (each) =>
            isStopped(each) && recent.some(({ hash }) => hash === each.hash),
        ).length,
        latest: latestDone(torrents)?.name ?? null,
        downloading: torrents
          .filter((each) => !isStopped(each) && each.progress < 1)
          .map(({ name, progress, downloadSpeed }) => ({
            name,
            progress,
            speed: downloadSpeed,
          })),
      };
    } else if ((await processes()).length > 0) {
      message = { type: 'qbittorrent', state: 'noWebUi', ...none };
    } else {
      message = {
        type: 'qbittorrent',
        state: windows.installedQbittorrent() ? 'notRunning' : 'notInstalled',
        ...none,
      };
    }
    toViewer(message);
  };

  // Does `then` with the torrents, or says why there are none; then how
  // qBittorrent stands.
  const withTorrents = async (then: (torrents: Torrent[]) => Promise<void>) => {
    const torrents = await windows.qbittorrentTorrents();
    if (torrents) {
      await then(torrents);
    } else if ((await processes()).length > 0) {
      notify("qBittorrent's Web UI isn't answering (it's off in its Options)");
    } else {
      notify("qBittorrent isn't running");
    }
    await sendState();
  };

  // Stop, and Pause, which also notes which and when (replacing an older
  // note of the same torrent, and dropping those too old to resume).
  const stopAll = (pause: boolean) =>
    withTorrents(async (torrents) => {
      const active = torrents.filter((each) => !isStopped(each));
      if (active.length === 0) {
        notify('No torrents are running');
        return;
      }
      const hashes = active.map(({ hash }) => hash);
      if (!(await windows.qbittorrentDo('stop', hashes))) {
        notify("qBittorrent didn't stop them");
        return;
      }
      if (!pause) {
        notify(`${count(active.length)} stopped`);
        return;
      }
      const pausedAt = new Date().toISOString();
      const kept = recentlyPaused(core.qbittorrentPaused(), Date.now()).filter(
        ({ hash }) => !hashes.includes(hash),
      );
      savePaused([...kept, ...hashes.map((hash) => ({ hash, pausedAt }))]);
      notify(
        `${count(active.length)} paused: Resume starts ${active.length === 1 ? 'it' : 'them'} again within 24 hours`,
      );
    });

  // Resume: only the torrents Pause stopped in the last 24 hours that are
  // still stopped. Then the note is cleared (kept if qBittorrent refused).
  const resume = () =>
    withTorrents(async (torrents) => {
      const paused = core.qbittorrentPaused();
      const recent = recentlyPaused(paused, Date.now());
      const toStart = torrents.filter(
        (each) =>
          isStopped(each) && recent.some(({ hash }) => hash === each.hash),
      );
      if (toStart.length === 0) {
        notify('Nothing was paused in the last 24 hours');
      } else if (
        !(await windows.qbittorrentDo(
          'start',
          toStart.map(({ hash }) => hash),
        ))
      ) {
        notify("qBittorrent didn't start them");
        return;
      } else {
        notify(`${count(toStart.length)} resumed`);
      }
      if (paused.length > 0) {
        savePaused([]);
      }
    });

  // The folder of the torrent that finished downloading last (its own
  // folder; for a single file, the folder it's in, with the file selected:
  // that folder is often D:\Torrents, which File Explorer already shows, so
  // without the selection nothing seemed to happen, 2026-12-12), opened in
  // File Explorer's quadrant's window when File Explorer has a quadrant
  // (else in a new window). Only ever a folder qBittorrent names.
  const openLatest = () =>
    withTorrents(async (torrents) => {
      const latest = latestDone(torrents);
      if (!latest) {
        notify('No torrent has finished downloading yet');
        return;
      }
      const single = !windows.folderExists(latest.contentPath);
      const folder = single
        ? path.win32.dirname(latest.contentPath)
        : latest.contentPath;
      if (!windows.folderExists(folder)) {
        notify(`${latest.name}'s folder isn't there any more`);
        return;
      }
      const explorer = quadrantOf('explorer');
      if (explorer) {
        const notice = await bringApp(explorer.app, explorer.quadrant);
        if (notice) {
          notify(notice);
        }
      }
      const opened = await inTurn(
        `Opening ${folder}`,
        () =>
          single
            ? windows.showInExplorer(latest.contentPath)
            : windows.openInExplorer(folder),
        false,
      );
      if (!opened) {
        notify(`File Explorer couldn't open ${latest.name}'s folder`);
      }
    });

  // qBittorrent into Chrome's quadrant (started if need be), Chrome left
  // as the quadrant's app behind it.
  const show = async () => {
    const chrome = quadrantOf('chrome');
    const exe = (await processes())[0]?.path ?? windows.installedQbittorrent();
    if (!chrome) {
      notify('No quadrant has Chrome, so qBittorrent has no place to go');
    } else if (!exe) {
      notify("qBittorrent isn't installed");
    } else {
      const notice = await bringApp(
        { name: 'qBittorrent', exe },
        chrome.quadrant,
      );
      if (notice) {
        notify(notice);
      }
    }
    await sendState();
  };

  const backToChrome = async () => {
    const chrome = quadrantOf('chrome');
    if (!chrome) {
      notify('No quadrant has Chrome');
      return;
    }
    const notice = await bringApp(chrome.app, chrome.quadrant);
    if (notice) {
      notify(notice);
    }
  };

  // Close: qBittorrent quits for real (not to the tray), through its Web
  // UI; without that, its windows are asked to close (its "close to tray"
  // is off here). Done once its processes have gone.
  const quit = async () => {
    const running = await processes();
    if (running.length > 0) {
      if (!(await windows.quitQbittorrent())) {
        await windows.closeWindowsOf(running.map(({ id }) => id));
      }
      for (let waited = 0; (await processes()).length > 0; waited += lookMs) {
        if (waited >= quitMs) {
          notify(
            "qBittorrent didn't quit (it may be asking something on the PC)",
          );
          await sendState();
          return;
        }
        await sleep(lookMs);
      }
      notify('qBittorrent closed');
    }
    await sendState();
  };

  const actions: Record<QbittorrentAction, () => Promise<void>> = {
    show,
    backToChrome,
    stop: () => stopAll(false),
    pause: () => stopAll(true),
    resume,
    openLatest,
    quit,
  };

  // The menu's state, and Proton VPN's (its row is at the menu's top),
  // unless `torrentsOnly` (the menu's refresh every few seconds, for the
  // downloads' progress: Proton VPN's check runs two commands).
  const ask = async (torrentsOnly: boolean) => {
    await sendState();
    if (!torrentsOnly) {
      await sendProtonVpn();
    }
  };

  return {
    take: (message) => {
      switch (message.type) {
        case 'askQbittorrent':
          return run("Reading qBittorrent's state", () =>
            ask(message.torrentsOnly === true),
          );
        case 'qbittorrentDo':
          return run(`qBittorrent's ${message.do}`, actions[message.do]);
      }
    },
  };
};
