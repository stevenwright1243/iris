// The real picture sender (picture.ts): while a viewer is on `/picture`, a
// hidden window whose page (picture-sender-page.ts) captures the LG with
// Chromium and sends it by WebRTC. The window opens when a viewer joins and
// is closed when it leaves, so nothing is captured while nobody watches.
// Messages pass between the page and the viewer through here.
import { BrowserWindow, desktopCapturer, ipcMain, screen } from 'electron';
import path from 'node:path';
import type { PictureFromPc } from './contract';
import { pictureFailed } from './contract';
import {
  PICTURE_CHANNELS,
  type FromPicturePage,
  type ToPicturePage,
} from './picture-bridge';
import type { PictureSender } from './picture';
import type { PixelRect } from './windows-port';

/**
 * The switches Chromium needs for the picture, set before the app is ready
 * (main.ts): this PC's addresses shown as they are (Chromium hides them
 * behind `.local` names the phone can't look up across the tailnet), and
 * frames marked "show at once" (the playout delay, a libwebrtc field trial)
 * so the phone doesn't hold them back to smooth them.
 */
export const PICTURE_SWITCHES: [string, string][] = [
  ['disable-features', 'WebRtcHideLocalIpsWithMdns'],
  ['force-fieldtrials', 'WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:100/'],
];

// The LG: the screen with the most real pixels (Windows scales the sizes
// Electron gives, so they're multiplied back), with its capture id and its
// size in real pixels, rounded down to even numbers (3413 x 1.5 comes out
// at 5121, a pixel more than the LG has, and video sizes must be even).
// The size comes from Windows itself (`windowsSize`) when it gives one:
// Electron's lags behind a change of resolution, and capturing a 4K LG at
// its old 5K2K size padded the picture with a green strip (the user's
// try, 2026-12-03). Throws, in words for the user, if it can't be captured.
const findLg = async (windowsSize: () => PixelRect | undefined) => {
  const pixels = (d: Electron.Display) =>
    d.size.width * d.scaleFactor * d.size.height * d.scaleFactor;
  const lg = screen
    .getAllDisplays()
    .reduce((best, d) => (pixels(d) > pixels(best) ? d : best));
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 0, height: 0 },
  });
  const source = sources.find((s) => s.display_id === String(lg.id));
  if (!source) {
    throw new Error("Windows doesn't offer the LG for capture.");
  }
  const even = (n: number) => Math.floor(n / 2) * 2;
  const real = windowsSize();
  return {
    sourceId: source.id,
    width: even(real?.width ?? lg.size.width * lg.scaleFactor),
    height: even(real?.height ?? lg.size.height * lg.scaleFactor),
  };
};

/**
 * Makes the real picture sender. Call once, after the app is ready.
 * `lgSize` is the LG's place and size as Windows has it now (the Windows
 * port's `lgBounds`).
 */
export const realPictureSender = (
  lgSize: () => PixelRect | undefined,
): PictureSender => {
  // The hidden window while there is one; whether its page is capturing;
  // and the way to the viewer while there is one.
  let window: BrowserWindow | undefined;
  let ready = false;
  let toViewer: ((message: PictureFromPc) => void) | undefined;
  let opening = false;

  const toPage = (message: ToPicturePage) =>
    window?.webContents.send(PICTURE_CHANNELS.toPage, message);

  const fail = (reason: string) => {
    console.error(`The picture went wrong: ${reason}`);
    toViewer?.(pictureFailed(reason));
  };

  // Only the window's own page is heard.
  ipcMain.on(PICTURE_CHANNELS.fromPage, (event, message: FromPicturePage) => {
    if (!window || event.sender !== window.webContents) {
      return;
    }
    if (message.type === 'ready') {
      ready = true;
      if (toViewer) {
        toPage({ type: 'start' });
      }
    } else {
      toViewer?.(message);
    }
  });

  const closeWindow = () => {
    ready = false;
    window?.destroy();
    window = undefined;
  };

  // Opens the hidden window on the LG's capture. The viewer may have left
  // while the LG was looked for; then nothing opens.
  const open = async () => {
    const lg = await findLg(lgSize);
    if (!toViewer) {
      return;
    }
    const opened = new BrowserWindow({
      show: false,
      webPreferences: {
        // Forge's Vite plugin builds it as `.cjs`, beside main.
        preload: path.join(__dirname, 'picture-preload.cjs'),
        // A hidden window is otherwise slowed down, frames and all.
        backgroundThrottling: false,
      },
    });
    window = opened;
    opened.webContents.on('console-message', (event) =>
      console.log(`Picture sender: ${event.message}`),
    );
    opened.webContents.on('render-process-gone', (_event, details) => {
      if (window === opened) {
        closeWindow();
        fail(`its window stopped (${details.reason}).`);
      }
    });
    const search = new URLSearchParams({
      source: lg.sourceId,
      width: String(lg.width),
      height: String(lg.height),
    }).toString();
    // In development the page comes from Vite's dev server; in a packaged
    // build, from the files built beside the settings window's.
    if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
      const url = new URL(
        'picture-sender.html',
        MAIN_WINDOW_VITE_DEV_SERVER_URL,
      );
      url.search = search;
      await opened.loadURL(url.href);
    } else {
      await opened.loadFile(
        path.join(
          __dirname,
          `../renderer/${MAIN_WINDOW_VITE_NAME}/picture-sender.html`,
        ),
        { search },
      );
    }
  };

  return {
    // Always the LG: HP view's monitor (the start's second argument) is
    // left to the picture helper. Matching Electron's displays to Windows'
    // device names would take more than this fallback is worth.
    start: (send) => {
      toViewer = send;
      if (window && ready) {
        toPage({ type: 'start' });
      } else if (!window && !opening) {
        // Once the page is capturing, it says it's ready, and the viewer
        // is started then.
        opening = true;
        open()
          .catch((error: unknown) =>
            fail(error instanceof Error ? error.message : String(error)),
          )
          .finally(() => (opening = false));
      }
    },
    fromViewer: (message) => {
      if (ready) {
        toPage(message);
      }
    },
    stop: () => {
      toViewer = undefined;
      if (window) {
        console.log('The picture stopped: its viewer left.');
      }
      closeWindow();
    },
  };
};
