// The PC app's icon in the Windows tray (main process), as in Hermit Purple:
// its tooltip says whether Iris is listening, waiting for Tailscale, or has
// the phone connected, and its menu opens the settings window or the data
// folder, or quits. A click opens the settings window.
import { Menu, nativeImage, shell, Tray } from 'electron';
import type { ListenStatus } from './server';
import { isReachable, statusText } from './status-text';
// The icon: Iris's target (made by tools/icon/make-icons.py), in colour while
// listening and in grey while it can't be reached. `?inline` has Vite put
// each picture into the code as a data URL, so no image file has to ship
// beside it.
import liveIcon from '../assets/tray-live.png?inline';
import waitingIcon from '../assets/tray-waiting.png?inline';

const LIVE = nativeImage.createFromDataURL(liveIcon);
const WAITING = nativeImage.createFromDataURL(waitingIcon);

/**
 * Puts the app's icon in the tray. Answers `showStatus`, to call whenever
 * the status changes. (The tray icon stays only while something holds on
 * to it: main keeps what this answers.)
 */
export const createTray = (actions: {
  openSettings: () => void;
  openDataFolder: () => void;
  quit: () => void;
  /** Dictating on the PC: whether it's on now, and a way to turn it on or off. */
  dictation: { on: boolean; turn: (on: boolean) => void };
}) => {
  const tray = new Tray(WAITING);
  const menu = Menu.buildFromTemplate([
    { label: 'Settings', click: actions.openSettings },
    { label: 'Open data folder', click: actions.openDataFolder },
    {
      label: 'Dictate by holding Ctrl+Win',
      type: 'checkbox',
      checked: actions.dictation.on,
      // Electron has ticked or unticked it by then.
      click: (item) => actions.dictation.turn(item.checked),
    },
    { type: 'separator' },
    { label: 'Quit Iris', click: actions.quit },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', actions.openSettings);
  tray.setToolTip('Iris');
  return {
    tray,
    showStatus: (status: ListenStatus) => {
      tray.setImage(isReachable(status) ? LIVE : WAITING);
      tray.setToolTip(`Iris\n${statusText(status)}`);
    },
  };
};

/** Opens a folder in File Explorer, logging if it can't. */
export const openFolder = async (folder: string) => {
  const problem = await shell.openPath(folder);
  if (problem) {
    console.error(`The folder ${folder} couldn't be opened: ${problem}`);
  }
};
