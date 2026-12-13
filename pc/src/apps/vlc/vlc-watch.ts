// Records each video VLC plays in the watch history (from Hermit Purple's
// vlc-watch.ts; the user's ask there, 2026-11-19). Every 5 seconds, VLC's
// window title is looked at (listing the windows takes about 2 ms): it
// changes with each video, "<the video's name> - VLC media player". On a
// change, VLC is asked over its rc interface which file it has open. While
// VLC is paused it won't say, so it's asked again 5 seconds later.
import type { WatchedVideo } from '../../contract';
import type { WindowsPort } from '../../windows-port';

const SUFFIX = ' - VLC media player';
const EVERY_MS = 5000;

/** Calls `record` with each new video VLC plays, from now on; returns a way to stop. */
export const watchVlcVideos = (
  windows: Pick<WindowsPort, 'vlcTitle' | 'vlcOpenFile'>,
  record: (video: WatchedVideo) => void,
  everyMs = EVERY_MS,
) => {
  // The title last dealt with: recorded, or found to be no file.
  let done: string | undefined;
  let asking = false;
  const timer = setInterval(() => {
    const title = windows.vlcTitle();
    // No video open (VLC closed, or showing just "VLC media player"): the
    // same video opened again later is recorded again.
    if (title === undefined || !title.endsWith(SUFFIX)) {
      done = undefined;
      return;
    }
    if (title === done || asking) {
      return;
    }
    asking = true;
    void windows
      .vlcOpenFile()
      .then((file) => {
        if (file === 'paused') {
          return;
        }
        done = title;
        if (file !== undefined) {
          record({
            file,
            name: title.slice(0, -SUFFIX.length),
            watchedAt: new Date().toISOString(),
          });
        }
      })
      .catch((error: unknown) => console.error('Asking VLC failed:', error))
      .finally(() => {
        asking = false;
      });
  }, everyMs);
  return () => clearInterval(timer);
};
