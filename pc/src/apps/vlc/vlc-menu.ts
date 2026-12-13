// VLC's menu on the Picture page: its buttons and tracks (through vlc.ts),
// the video library (video-library.ts) and the watch history, whose
// videos play in VLC again.
import { pressesWith, type KeyPress } from '../../keys';
import {
  VLC_BUTTONS,
  type PictureAppControl,
  type VlcButtonName,
} from '../../contract';
import type { IrisCore } from '../../iris-core';
import type { VlcState } from '../../vlc';
import type { AppMenu, AppMenuContext, Readers } from '../app-menu';
import type { VideoLibrary } from './video-library';

export type VlcMessage = Extract<
  PictureAppControl,
  {
    type:
      | 'askVlc'
      | 'vlcButton'
      | 'vlcTrack'
      | 'askLibrary'
      | 'askTitle'
      | 'playFromLibrary'
      | 'playWatched';
  }
>;

export const vlcReaders: Readers<VlcMessage> = {
  askVlc: () => ({ type: 'askVlc' }),
  vlcButton: ({ button }) =>
    VLC_BUTTONS.includes(button as VlcButtonName)
      ? { type: 'vlcButton', button: button as VlcButtonName }
      : undefined,
  vlcTrack: ({ kind, id }) =>
    (kind === 'audio' || kind === 'subtitles') &&
    Number.isInteger(id) &&
    (id as number) >= -1
      ? { type: 'vlcTrack', kind, id: id as number }
      : undefined,
  askLibrary: () => ({ type: 'askLibrary' }),
  askTitle: ({ path }) =>
    typeof path === 'string' ? { type: 'askTitle', path } : undefined,
  playFromLibrary: ({ file }) =>
    typeof file === 'string' ? { type: 'playFromLibrary', file } : undefined,
  playWatched: ({ file }) =>
    typeof file === 'string' ? { type: 'playWatched', file } : undefined,
};

// VLC's Open shortcuts: Open File (Ctrl+O), Open Multiple Files
// (Ctrl+Shift+O) and the Open dialog's Enqueue (Alt+E).
const VLC_KEYS: Partial<Record<VlcButtonName, KeyPress[]>> = {
  openFile: pressesWith(['ctrl'], 0x4f),
  openFiles: pressesWith(['ctrl', 'shift'], 0x4f),
  enqueue: pressesWith(['alt'], 0x45),
};

export const vlcMenu = (
  { windows, inTurn, toViewer, notify, run }: AppMenuContext,
  {
    core,
    library,
  }: {
    core: Pick<IrisCore, 'watchHistory'>;
    library: VideoLibrary;
  },
): AppMenu<VlcMessage> & {
  /** Sends the watch history (VLC's menu lists it, and so does the panel). */
  sendWatchHistory: () => void;
  /** Plays videos in VLC, the first now and the rest queued, and says so. */
  playQueued: (files: string[]) => Promise<void>;
} => {
  const sendWatchHistory = () =>
    toViewer({ type: 'watchHistory', videos: core.watchHistory() });

  // Plays a video from the watch history again: only one in it, so the
  // phone can't ask for just any file to be opened.
  const playWatched = async (file: string) => {
    const video = core
      .watchHistory()
      .find((each) => each.file.toLowerCase() === file.toLowerCase());
    if (!video) {
      return;
    }
    if (!windows.fileExists(video.file)) {
      notify(`${video.name} isn't there any more`);
    } else if (!(await windows.playInVlc(video.file))) {
      notify("VLC couldn't be started");
    }
  };

  const sendVlc = (state: VlcState) => toViewer({ type: 'vlc', ...state });

  // A VLC panel button. The Open ones are VLC's keyboard shortcuts in its
  // own window, brought forward first (started if need be), in their turn
  // among the clicks and keys; Enqueue is the Open dialog's, so it goes to
  // whatever has focus. The rest go through VLC's rc interface.
  const vlcButton = async (button: VlcButtonName) => {
    const keys = VLC_KEYS[button];
    if (keys) {
      await inTurn(
        `VLC's ${button}`,
        async () => {
          if (button === 'enqueue' || (await windows.bringVlcForward())) {
            windows.sendKeys(keys);
          }
        },
        undefined,
      );
      sendVlc(await windows.vlcState());
      return;
    }
    const answer = await windows.vlcButton(button);
    if (answer && 'volume' in answer && !('state' in answer)) {
      toViewer({ type: 'vlcVolume', volume: answer.volume });
    } else if (answer) {
      sendVlc(answer as VlcState);
    }
  };

  const sendLibrary = async () =>
    toViewer({
      type: 'videoLibrary',
      folder: library.folder,
      ...(await library.library(core.watchHistory())),
    });

  // Plays videos with the first now and the rest queued, and says so.
  const playQueued = async (files: string[]) => {
    if (!(await windows.playVideosInVlc(files))) {
      notify("VLC couldn't be started");
    } else {
      const queued = files.length - 1;
      notify(
        queued === 0
          ? 'Playing in VLC'
          : `Playing in VLC, ${queued} more queued`,
      );
    }
  };

  // Plays a video from the library with the rest of its folder queued; the
  // phone app asks VLC again a moment later, for the new video's tracks.
  const playFromLibrary = async (file: string) => {
    const files = await library.toPlay(file);
    if (!files) {
      notify("That video isn't there any more");
    } else {
      await playQueued(files);
    }
  };

  return {
    sendWatchHistory,
    playQueued,
    take: (message) => {
      switch (message.type) {
        case 'askVlc':
          // VLC's menu also lists the watch history.
          sendWatchHistory();
          return run('Asking VLC', async () =>
            sendVlc(await windows.vlcState()),
          );
        case 'vlcButton':
          return run(`VLC's ${message.button}`, () =>
            vlcButton(message.button),
          );
        case 'vlcTrack':
          return run("Picking VLC's track", async () =>
            sendVlc(await windows.vlcTrack(message.kind, message.id)),
          );
        case 'askLibrary':
          return run('Reading the video library', sendLibrary);
        case 'askTitle':
          return run("Reading a title's videos", async () => {
            const videos = await library.titleVideos(
              message.path,
              core.watchHistory(),
            );
            if (videos) {
              toViewer({ type: 'titleVideos', path: message.path, videos });
            }
          });
        case 'playFromLibrary':
          return run('Playing from the library', () =>
            playFromLibrary(message.file),
          );
        case 'playWatched':
          return run('Playing a watched video', () =>
            playWatched(message.file),
          );
      }
    },
  };
};
