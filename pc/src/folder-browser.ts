// The folder browser: the folders in a folder on the PC, so the phone app can
// tap through the drives and folders to pick one instead of typing its path.
// Only reads, and lists only folders: never files, nor hidden folders (a name
// starting with `.` or `$`), nor Windows' own System Volume Information
// (which nobody may open). Junctions such as `Documents and Settings` are
// links, not folders, so they're left out too; the folder they point to is
// listed in its own place.
import fs from 'node:fs';
import path from 'node:path';
import {
  CANT_OPEN_FOLDER,
  NO_SUCH_FOLDER,
  type ErrorMessage,
  type FolderListing,
} from './contract';
import { commandsFor, readFolders } from './project-finder';

/** A folder listing, or why there isn't one. */
export type ListingAnswer =
  | { ok: true; listing: FolderListing }
  | { ok: false; error: ErrorMessage };

// Every drive letter's root: `A:\` to `Z:\`.
const ROOTS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `${letter}:\\`);

// The drives the PC has now. A drive with nothing in it (a card reader
// with no card) can't be read, so it isn't one.
const drives = () =>
  ROOTS.filter((root) => {
    try {
      return fs.statSync(root).isDirectory();
    } catch {
      return false;
    }
  });

/**
 * The folders in `folder`, a full path (or `''`: the drives). Its parent is
 * `''` at a drive's root (or a share's), so the phone app can go up to the
 * drives from anywhere.
 */
export const listFolder = (folder: string): ListingAnswer => {
  if (folder === '') {
    return {
      ok: true,
      listing: {
        type: 'folderListing',
        folder: '',
        parent: null,
        folders: drives().map((root) => ({
          name: root.slice(0, 2),
          folder: root,
        })),
        commands: [],
      },
    };
  }
  // `C:/AI/` and `C:\AI` are the same folder, written `C:\AI`.
  const full = path.resolve(folder);
  let names: string[];
  try {
    names = readFolders(full);
  } catch (error) {
    // `ENOENT`: nothing there; `ENOTDIR`: a file, not a folder.
    const code = (error as NodeJS.ErrnoException).code;
    return {
      ok: false,
      error:
        code === 'ENOENT' || code === 'ENOTDIR'
          ? NO_SUCH_FOLDER
          : CANT_OPEN_FOLDER,
    };
  }
  const parent = path.dirname(full);
  return {
    ok: true,
    listing: {
      type: 'folderListing',
      folder: full,
      parent: parent === full ? '' : parent,
      folders: names
        .filter((name) => name !== 'System Volume Information')
        .map((name) => ({ name, folder: path.join(full, name) })),
      commands: commandsFor(full),
    },
  };
};
