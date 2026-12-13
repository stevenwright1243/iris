// Every app menu's readers, in one list: a message from the phone's app
// menus is read by the reader under its type here (picture.ts). `satisfies`
// makes the compiler refuse a message type nobody reads; a type two menus
// read is refused as the app loads (below), since the later menu's reader
// would otherwise win without a word.

import type { PictureAppControl } from '../contract';
import { quadrantReaders } from '../quadrant-apps';
import type { Readers } from './app-menu';
import { chromeReaders } from './chrome/chrome-menu';
import { crunchyrollReaders } from './crunchyroll/crunchyroll-menu';
import { discordReaders } from './discord/discord-menu';
import { explorerReaders } from './explorer/explorer-menu';
import { protonVpnReaders } from './proton-vpn/proton-vpn-menu';
import { qbittorrentReaders } from './qbittorrent/qbittorrent-menu';
import { vlcReaders } from './vlc/vlc-menu';

const typesRead = [
  quadrantReaders,
  chromeReaders,
  explorerReaders,
  vlcReaders,
  discordReaders,
  qbittorrentReaders,
  protonVpnReaders,
  crunchyrollReaders,
].flatMap((readers) => Object.keys(readers));
const readTwice = typesRead.find(
  (type, index) => typesRead.indexOf(type) !== index,
);
if (readTwice !== undefined) {
  throw new Error(`Two app menus read the '${readTwice}' message`);
}

export const APP_CONTROL_READERS = {
  ...quadrantReaders,
  ...chromeReaders,
  ...explorerReaders,
  ...vlcReaders,
  ...discordReaders,
  ...qbittorrentReaders,
  ...protonVpnReaders,
  ...crunchyrollReaders,
} satisfies Readers<PictureAppControl>;
