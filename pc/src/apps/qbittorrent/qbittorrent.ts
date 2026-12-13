// qBittorrent on the PC (main process), for its menu on the Picture page
// (the user's ask, 2026-12-05): its torrents, stopping and starting them,
// and quitting it, through its Web UI's API.
//
// The Web UI is on for this (set in qBittorrent's Options > WebUI,
// 2026-12-05): listening on 127.0.0.1 only, with "Bypass authentication
// for clients on localhost", so the PC app needs no password and nothing
// beyond this PC can reach it. Its port is read from qBittorrent's own
// settings file (that one value only; 8080 unless set). qBittorrent 5
// renamed pause to stop (`torrents/stop`, `torrents/start`; `pause` is
// gone), checked against qBittorrent 5.3.0 here.
//
// Quitting is the Web UI's `app/shutdown`: qBittorrent quits as its File
// menu's Exit does, saving its torrents' state, with no tray and no "are
// you sure" (it was gone within a second here).
import fs from 'node:fs';
import path from 'node:path';
import type { Torrent, WindowsPort } from '../../windows-port';

const PROGRAM = 'C:\\Program Files\\qBittorrent\\qbittorrent.exe';
const DEFAULT_PORT = 8080;
// How long a request may take: it's on this PC, so a slow one means stuck.
const TIMEOUT_MS = 3000;

/** qBittorrent's settings file, for the user Windows runs as. */
export const settingsFile = (env: Record<string, string | undefined>) =>
  path.join(env.APPDATA ?? '', 'qBittorrent', 'qBittorrent.ini');

/**
 * The Web UI's port in qBittorrent's settings text: `Port` under `[WebUI]`
 * (qBittorrent 5), or `WebUI\Port` under `[Preferences]` (4.x); 8080 when
 * neither says. Nothing else in the file is read.
 */
export const webUiPort = (ini: string) => {
  let section = '';
  for (const line of ini.split(/\r?\n/)) {
    const heading = /^\s*\[(.*)\]\s*$/.exec(line);
    if (heading) {
      section = heading[1]!;
      continue;
    }
    const port =
      (section === 'WebUI' && /^Port=(\d+)\s*$/.exec(line)) ||
      (section === 'Preferences' && /^WebUI\\Port=(\d+)\s*$/.exec(line));
    if (port) {
      const number = Number(port[1]);
      if (number > 0 && number < 65536) {
        return number;
      }
    }
  }
  return DEFAULT_PORT;
};

// The API's address, read afresh each time (the user may change the port).
const api = (call: string) => {
  let ini = '';
  try {
    ini = fs.readFileSync(settingsFile(process.env), 'utf8');
  } catch {
    // No settings file yet: the default port.
  }
  return `http://127.0.0.1:${webUiPort(ini)}/api/v2/${call}`;
};

// A POST with a form body (what the API takes for changes); whether it
// answered 200.
const post = async (call: string, form: Record<string, string> = {}) => {
  try {
    const answer = await fetch(api(call), {
      method: 'POST',
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return answer.ok;
  } catch {
    return false;
  }
};

/** A torrent as the API lists it, if it has what Iris uses. */
export const torrentIn = (listed: unknown): Torrent | undefined => {
  if (typeof listed !== 'object' || listed === null) {
    return undefined;
  }
  const { hash, name, state, content_path, completion_on, progress, dlspeed } =
    listed as Record<string, unknown>;
  return typeof hash === 'string' &&
    typeof name === 'string' &&
    typeof state === 'string' &&
    typeof content_path === 'string' &&
    typeof completion_on === 'number' &&
    typeof progress === 'number' &&
    typeof dlspeed === 'number'
    ? {
        hash,
        name,
        state,
        contentPath: content_path,
        completedOn: completion_on,
        progress,
        downloadSpeed: dlspeed,
      }
    : undefined;
};

/** The Windows port's part for qBittorrent. */
export const qbittorrentPort: Pick<
  WindowsPort,
  | 'installedQbittorrent'
  | 'qbittorrentTorrents'
  | 'qbittorrentDo'
  | 'quitQbittorrent'
> = {
  installedQbittorrent: () => (fs.existsSync(PROGRAM) ? PROGRAM : undefined),
  qbittorrentTorrents: async () => {
    try {
      const answer = await fetch(api('torrents/info'), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!answer.ok) {
        return undefined;
      }
      const listed: unknown = await answer.json();
      return Array.isArray(listed)
        ? listed.map(torrentIn).filter((each) => each !== undefined)
        : undefined;
    } catch {
      return undefined;
    }
  },
  qbittorrentDo: (what, hashes) =>
    post(`torrents/${what}`, { hashes: hashes.join('|') }),
  quitQbittorrent: () => post('app/shutdown'),
};
