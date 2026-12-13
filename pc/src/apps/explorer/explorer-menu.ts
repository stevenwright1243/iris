// File Explorer's menu on the Picture page: its folder shortcuts, the
// folders of the videos last watched, and Play selected in VLC.
import path from 'node:path';
import type { PictureAppControl } from '../../contract';
import type { IrisCore } from '../../iris-core';
import type { AppMenu, AppMenuContext, Readers } from '../app-menu';
import { folderName, folderPath, inWatchOrder } from './explorer-folder';

export type ExplorerMessage = Extract<
  PictureAppControl,
  {
    type:
      | 'askExplorerFolders'
      | 'addExplorerFolder'
      | 'removeExplorerFolder'
      | 'openExplorerFolder'
      | 'playExplorerSelection';
  }
>;

export const explorerReaders: Readers<ExplorerMessage> = {
  askExplorerFolders: () => ({ type: 'askExplorerFolders' }),
  addExplorerFolder: ({ folder }) => {
    if (folder === undefined || (typeof folder === 'string' && folder !== '')) {
      return folder === undefined
        ? { type: 'addExplorerFolder' }
        : { type: 'addExplorerFolder', folder };
    }
    return undefined;
  },
  removeExplorerFolder: ({ folder }) =>
    typeof folder === 'string'
      ? { type: 'removeExplorerFolder', folder }
      : undefined,
  openExplorerFolder: ({ folder }) =>
    typeof folder === 'string'
      ? { type: 'openExplorerFolder', folder }
      : undefined,
  playExplorerSelection: () => ({ type: 'playExplorerSelection' }),
};

// How many of the last watched videos' folders File Explorer's menu shows.
const RECENT_FOLDERS = 5;

export const explorerMenu = (
  { windows, inTurn, toViewer, notify, run }: AppMenuContext,
  {
    core,
    playQueued,
  }: {
    core: Pick<
      IrisCore,
      'watchHistory' | 'explorerFolders' | 'setExplorerFolders'
    >;
    /** Plays videos in VLC, the first now and the rest queued, and says so (VLC's menu). */
    playQueued: (files: string[]) => Promise<void>;
  },
): AppMenu<ExplorerMessage> => {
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
    } else {
      await playQueued(files);
    }
  };

  return {
    take: (message) => {
      switch (message.type) {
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
        case 'playExplorerSelection':
          return run(
            "Playing File Explorer's selection",
            playExplorerSelection,
          );
      }
    },
  };
};
