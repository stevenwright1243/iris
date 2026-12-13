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
//
// This file reads qBittorrent's settings and what its API answers; the
// Windows port's part that makes the calls is qbittorrent-port.ts.
import path from 'node:path';
import type { Torrent } from './qbittorrent-port';

const DEFAULT_PORT = 8080;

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
