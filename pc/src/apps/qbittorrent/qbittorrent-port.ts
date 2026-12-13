// The Windows port's part for qBittorrent (see windows-port.ts): its
// torrents, stopping and starting them, and quitting it, through its Web UI's
// API (qbittorrent.ts says how that is set up). Its fake, for the tests, is
// qbittorrent-fake.ts.
import fs from 'node:fs';
import { settingsFile, torrentIn, webUiPort } from './qbittorrent';

/** A torrent in qBittorrent, as its Web UI lists it. */
export interface Torrent {
  hash: string;
  name: string;
  /** qBittorrent's word for where it is: `downloading`, `stalledUP`, `stoppedDL`... */
  state: string;
  /** What it downloaded: its own folder, or for a single file, that file. */
  contentPath: string;
  /** When it finished downloading, in seconds since 1970; -1 until it has. */
  completedOn: number;
  /** How much of it is downloaded, 0 to 1. */
  progress: number;
  /** How fast it's downloading now, in bytes a second. */
  downloadSpeed: number;
}

export interface QbittorrentPort {
  /** qBittorrent's program, where it installs, or undefined if it isn't there. */
  installedQbittorrent(): string | undefined;
  /**
   * qBittorrent's torrents, through its Web UI on this PC (qbittorrent.ts);
   * undefined when it doesn't answer (qBittorrent not running, or its Web
   * UI off). Never rejects.
   */
  qbittorrentTorrents(): Promise<Torrent[] | undefined>;
  /** Stops or starts the torrents with these hashes; answers whether qBittorrent took it. */
  qbittorrentDo(what: 'stop' | 'start', hashes: string[]): Promise<boolean>;
  /**
   * Asks qBittorrent to quit (its Web UI's shutdown, as its File menu's
   * Exit: no tray, no confirmation); answers whether it was asked.
   */
  quitQbittorrent(): Promise<boolean>;
}

// Where qBittorrent installs.
const QBITTORRENT_PROGRAM = 'C:\\Program Files\\qBittorrent\\qbittorrent.exe';

// How long a request may take: it's on this PC, so a slow one means stuck.
const TIMEOUT_MS = 3000;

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

/** The real qBittorrent part. */
export const realQbittorrentPort = (): QbittorrentPort => ({
  installedQbittorrent: () =>
    fs.existsSync(QBITTORRENT_PROGRAM) ? QBITTORRENT_PROGRAM : undefined,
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
});
