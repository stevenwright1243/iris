// The fake of qBittorrent's part of the Windows port (qbittorrent-port.ts),
// for the tests: its fields in the fake PC, and the fake port that reads and
// records them. Only tests import it (through test-server.ts).
import type { SharedFakeState } from '../../fake-shared';
import type { QbittorrentPort, Torrent } from './qbittorrent-port';

/** qBittorrent, where it installs; a test adds its process to say it runs. */
export const QBITTORRENT_EXE =
  'C:\\Program Files\\qBittorrent\\qbittorrent.exe';

/** What qBittorrent's fake was asked to do. */
export type QbittorrentInput =
  | { torrents: 'stop' | 'start'; hashes: string[] }
  | { quitQbittorrent: true };

export interface QbittorrentFakeState {
  // qBittorrent's torrents through its Web UI (undefined: it isn't
  // answering), whether it's installed, and whether it quits when asked
  // when asked through it (its processes then end).
  torrents: Torrent[] | undefined;
  qbittorrentInstalled: boolean;
  qbittorrentQuits: boolean;
}

export const freshQbittorrentFake = (): QbittorrentFakeState => ({
  torrents: undefined,
  qbittorrentInstalled: true,
  qbittorrentQuits: true,
});

export const fakeQbittorrentPort = (
  fake: QbittorrentFakeState & Pick<SharedFakeState, 'input' | 'processes'>,
): QbittorrentPort => ({
  installedQbittorrent: () =>
    fake.qbittorrentInstalled ? QBITTORRENT_EXE : undefined,
  qbittorrentTorrents: async () => fake.torrents?.map((each) => ({ ...each })),
  // Stopping and starting change the fake torrents' states as qBittorrent's.
  qbittorrentDo: async (what, hashes) => {
    fake.input.push({ torrents: what, hashes });
    if (!fake.torrents) {
      return false;
    }
    for (const each of fake.torrents) {
      if (hashes.includes(each.hash)) {
        const finished = each.completedOn > 0;
        each.state =
          what === 'stop'
            ? finished
              ? 'stoppedUP'
              : 'stoppedDL'
            : finished
              ? 'uploading'
              : 'downloading';
      }
    }
    return true;
  },
  // Through its Web UI: only while it answers.
  quitQbittorrent: async () => {
    fake.input.push({ quitQbittorrent: true });
    if (!fake.torrents) {
      return false;
    }
    if (fake.qbittorrentQuits) {
      fake.processes = fake.processes.filter(
        ({ path: exe }) => exe !== QBITTORRENT_EXE,
      );
      fake.torrents = undefined;
    }
    return true;
  },
});
