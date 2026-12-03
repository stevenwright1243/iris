// What the picture sender's page (a hidden window) and the main process say
// to each other, over the bridge picture-preload.ts makes.
import type { PictureFromPc, PictureFromPhone } from './contract';

/** The IPC channels, one each way. */
export const PICTURE_CHANNELS = {
  toPage: 'picture:toPage',
  fromPage: 'picture:fromPage',
} as const;

/**
 * Main to the page: `start` when a viewer joins (make it a fresh offer),
 * then whatever the viewer sends.
 */
export type ToPicturePage = { type: 'start' } | PictureFromPhone;

/**
 * The page to main: `ready` once it's capturing (so main can start a viewer
 * that joined meanwhile), then whatever goes to the viewer.
 */
export type FromPicturePage = { type: 'ready' } | PictureFromPc;

/** The page's `window.picture`. */
export interface PictureBridge {
  send(message: FromPicturePage): void;
  onMessage(listener: (message: ToPicturePage) => void): void;
}
