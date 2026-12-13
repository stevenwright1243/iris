// The Windows port's part for File Explorer (see windows-port.ts): the
// folder and files its window in focus shows, opening folders in it, and
// closing its windows. Its fake, for the tests, is explorer-fake.ts.
import fs from 'node:fs';
import path from 'node:path';
import { warnIfBlocked } from '../../blocked-input';
import { pressesWith } from '../../keys';
import type { QuietAsk } from '../../powershell-session';
import { startDetached } from '../../vlc';
import {
  closeWindow,
  foregroundRoot,
  sendKeyPresses,
  topLevelWindows,
  windowClassName,
} from '../../win32';
import {
  explorerFolderCommand,
  explorerSelectionCommand,
  filesIn,
  folderIn,
  keyboardFocusCommand,
  openInExplorerCommand,
  showInExplorerCommand,
  waitForTextBoxCommand,
} from './explorer-folder';

export interface ExplorerPort {
  /** Asks every File Explorer window to close; answers how many there were. */
  closeExplorerWindows(): number;
  /**
   * The folder the File Explorer window in focus shows (its tab in front),
   * as a full path; undefined when no File Explorer window has focus, or it
   * shows something that isn't a folder on disk (This PC, say).
   */
  explorerFolder(): Promise<string | undefined>;
  /**
   * Opens a folder in the File Explorer window in focus (in its tab in
   * front), or in a new File Explorer window when none has focus; resolves
   * whether it went.
   */
  openInExplorer(folder: string): Promise<boolean>;
  /**
   * Opens a file's folder the same way, with the file selected and in view
   * (a new window shows it selected too); resolves whether the folder
   * opened.
   */
  showInExplorer(file: string): Promise<boolean>;
  /** Whether a folder is there. */
  folderExists(folder: string): boolean;
  /**
   * The files selected in the File Explorer window in focus (its tab in
   * front), full paths in the Shell's order (the focused one first, not
   * the order shown), folders left out;
   * undefined when no File Explorer window has focus.
   */
  explorerSelection(): Promise<string[] | undefined>;
  /**
   * Before typing: when a File Explorer window has focus and its keyboard
   * focus isn't in a text box (its search box, address bar, or a name being
   * renamed), puts it in its search box (Ctrl+E), so what's typed searches
   * the folder it shows. Resolves once it's there (or gave up waiting).
   */
  toExplorerSearch(): Promise<void>;
}

// File Explorer's windows' class (the taskbar's is Shell_TrayWnd, the
// desktop's Progman or WorkerW, all explorer.exe's too).
const EXPLORER_CLASS = 'CabinetWClass';

// How long File Explorer's search box has to take focus after Ctrl+E.
const SEARCH_FOCUS_MS = 600;

/**
 * The File Explorer window in focus, or undefined. (Also used by the core
 * port's `focusedProgram`, since explorer.exe is the taskbar and the desktop
 * too, which aren't apps.)
 */
export const explorerInFocus = () => {
  const root = foregroundRoot();
  return root !== 0 && windowClassName(root) === EXPLORER_CLASS
    ? root
    : undefined;
};

const isFolder = (folder: string) => {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The real File Explorer part; `askMedia` asks the PowerShell kept for
 * File Explorer's windows and the media sessions.
 */
export const realExplorerPort = ({
  askMedia,
}: {
  askMedia: QuietAsk;
}): ExplorerPort => ({
  // Each is asked to close, as its ✕ does, never ended: explorer.exe is also
  // the taskbar and the desktop. File Explorer's windows are told apart by
  // their class, CabinetWClass (the taskbar's is Shell_TrayWnd); only shown
  // ones, since Windows keeps a hidden one about.
  closeExplorerWindows: () => {
    const explorers = topLevelWindows().filter(
      (window) =>
        window.visible &&
        window.exe?.toLowerCase().endsWith('\\explorer.exe') &&
        windowClassName(window.hwnd) === EXPLORER_CLASS,
    );
    for (const { hwnd } of explorers) {
      closeWindow(hwnd);
    }
    return explorers.length;
  },
  explorerFolder: async () => {
    const hwnd = explorerInFocus();
    if (hwnd === undefined) {
      return undefined;
    }
    const answer = await askMedia(
      explorerFolderCommand(hwnd),
      "Reading File Explorer's folder",
    );
    const folder = folderIn(answer);
    if (answer.includes('error ')) {
      console.error(
        `File Explorer's folder couldn't be read: ${answer.trim()}`,
      );
    }
    return folder && isFolder(folder) ? folder : undefined;
  },
  openInExplorer: async (folder) => {
    const hwnd = explorerInFocus();
    if (hwnd !== undefined) {
      const answer = await askMedia(
        openInExplorerCommand(hwnd, folder),
        'Opening a folder in File Explorer',
      );
      if (/^ok$/m.test(answer)) {
        return true;
      }
      console.error(`File Explorer didn't open ${folder}: ${answer.trim()}`);
    }
    return startDetached(
      path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'),
      [folder],
    );
  },
  showInExplorer: async (file) => {
    const hwnd = explorerInFocus();
    if (hwnd !== undefined) {
      const answer = await askMedia(
        showInExplorerCommand(hwnd, file),
        'Showing a file in File Explorer',
      );
      if (/^ok/m.test(answer)) {
        return true;
      }
      console.error(`File Explorer didn't show ${file}: ${answer.trim()}`);
    }
    // `/select,` then the file: File Explorer's own way to show one.
    return startDetached(
      path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'),
      ['/select,', file],
    );
  },
  folderExists: isFolder,
  explorerSelection: async () => {
    const hwnd = explorerInFocus();
    if (hwnd === undefined) {
      return undefined;
    }
    const answer = await askMedia(
      explorerSelectionCommand(hwnd),
      "Reading File Explorer's selection",
    );
    if (answer.includes('error ')) {
      console.error(
        `File Explorer's selection couldn't be read: ${answer.trim()}`,
      );
    }
    return filesIn(answer);
  },
  toExplorerSearch: async () => {
    if (explorerInFocus() === undefined) {
      return;
    }
    const where = await askMedia(
      keyboardFocusCommand(),
      "Reading File Explorer's keyboard focus",
    );
    // Already in a text box, or it couldn't be told: typed where it is.
    if (!/^other$/m.test(where)) {
      if (where.includes('error ')) {
        console.error(
          `File Explorer's keyboard focus couldn't be read: ${where.trim()}`,
        );
      }
      return;
    }
    warnIfBlocked('Ctrl+E', sendKeyPresses(pressesWith(['ctrl'], 0x45)));
    // The search box takes focus a moment later; text typed before then
    // would pick files in the list instead.
    await askMedia(
      waitForTextBoxCommand(SEARCH_FOCUS_MS),
      "Waiting for File Explorer's search box",
    );
  },
});
