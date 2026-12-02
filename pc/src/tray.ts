// The PC app's icon in the Windows tray (main process), as in Hermit Purple:
// its tooltip says whether Iris is listening, waiting for Tailscale, or has
// the phone connected, and its menu opens the settings window or the data
// folder, or quits. A click opens the settings window.
import { Menu, nativeImage, shell, Tray } from 'electron';
import type { ListenStatus } from './server';
import { isReachable, statusText } from './status-text';

// The icon: a disc drawn here as raw pixels (Chromium's native order,
// blue-green-red-alpha, each colour already multiplied by its alpha), so no
// image file has to ship with the app. Its edge is softened over one pixel.
// Iris's blue-violet while listening; grey while it can't be reached.
const SIZE = 32;
const LIVE = { red: 0x5b, green: 0x6b, blue: 0xf0 };
const WAITING = { red: 0x8a, green: 0x8a, blue: 0x8a };

const discPixels = (colour: typeof LIVE) => {
  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  const middle = SIZE / 2;
  const radius = SIZE / 2 - 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const distance = Math.hypot(x + 0.5 - middle, y + 0.5 - middle);
      // 1 inside, 0 outside, in between across the edge's pixel.
      const alpha = Math.min(1, Math.max(0, radius + 0.5 - distance));
      const at = (y * SIZE + x) * 4;
      pixels[at] = Math.round(colour.blue * alpha);
      pixels[at + 1] = Math.round(colour.green * alpha);
      pixels[at + 2] = Math.round(colour.red * alpha);
      pixels[at + 3] = Math.round(255 * alpha);
    }
  }
  return pixels;
};

const iconOf = (colour: typeof LIVE) =>
  nativeImage.createFromBitmap(discPixels(colour), {
    width: SIZE,
    height: SIZE,
  });

/**
 * Puts the app's icon in the tray. Answers `showStatus`, to call whenever
 * the status changes. (The tray icon stays only while something holds on
 * to it: main keeps what this answers.)
 */
export const createTray = (actions: {
  openSettings: () => void;
  openDataFolder: () => void;
  quit: () => void;
}) => {
  const tray = new Tray(iconOf(WAITING));
  const menu = Menu.buildFromTemplate([
    { label: 'Settings', click: actions.openSettings },
    { label: 'Open data folder', click: actions.openDataFolder },
    { type: 'separator' },
    { label: 'Quit Iris', click: actions.quit },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', actions.openSettings);
  tray.setToolTip('Iris');
  return {
    tray,
    showStatus: (status: ListenStatus) => {
      tray.setImage(iconOf(isReachable(status) ? LIVE : WAITING));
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
