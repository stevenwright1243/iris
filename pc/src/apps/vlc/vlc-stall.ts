// VLC's stalls, caught and got round (the user's ask, 2026-12-12). Twice
// that day VLC kept saying it was playing while its clock stood still and
// no sound came out, and it then ignored Quit; the only cure was a new VLC
// opened at the same second. The cause isn't known yet (swapping sound
// devices, capturing the LG and seeking were each tried, and none stalled
// it; VLC's own log is on now to catch the next one), so this watches for
// the symptom instead: every 5 seconds while a video is open, VLC is asked
// whether it's playing and how far in. Playing with the same file at the
// same second for 15 seconds is a stall: VLC is closed (forced if it won't
// quit) and the video opened again at that second. Paused, stopped or
// nothing open starts the count again. After a reopen it waits a minute
// before it would act again, so a video that stalls at once isn't reopened
// over and over.
import type { WindowsPort } from '../../windows-port';

const SUFFIX = ' - VLC media player';
const EVERY_MS = 5000;
/** How long a playing VLC's clock may stand still before it counts as stalled. */
export const STALL_MS = 15_000;
// The wait after a reopen before acting again.
const REST_MS = 60_000;

/** "1:38:59" (or "38:59") for a point in a video, as VLC shows it. */
export const clockWords = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

/**
 * Watches VLC for stalls, from now on, reopening the video where it stood;
 * `log` hears what happened. Returns a way to stop.
 */
export const watchVlcStalls = (
  windows: Pick<WindowsPort, 'vlcTitle' | 'vlcPlayback' | 'reopenVlcAt'>,
  log: (line: string) => void,
  everyMs = EVERY_MS,
  stallMs = STALL_MS,
  now = () => Date.now(),
) => {
  // The playing point last seen, and since when VLC has stood at it.
  let last: { file: string; seconds: number; since: number } | undefined;
  let restUntil = 0;
  let busy = false;

  const look = async () => {
    const title = windows.vlcTitle();
    if (title === undefined || !title.endsWith(SUFFIX) || now() < restUntil) {
      last = undefined;
      return;
    }
    const playing = await windows.vlcPlayback();
    if (playing === undefined || playing === 'paused') {
      last = undefined;
      return;
    }
    if (last?.file !== playing.file || last.seconds !== playing.seconds) {
      last = { ...playing, since: now() };
      return;
    }
    if (now() - last.since < stallMs) {
      return;
    }
    const at = clockWords(playing.seconds);
    log(
      `VLC stalled at ${at} (playing, its clock still for ${Math.round((now() - last.since) / 1000)} s): reopening the video there`,
    );
    last = undefined;
    restUntil = now() + REST_MS;
    const reopened = await windows.reopenVlcAt(playing.file, playing.seconds);
    log(reopened ? `VLC reopened at ${at}` : "VLC couldn't be started again");
  };

  const timer = setInterval(() => {
    if (busy) {
      return;
    }
    busy = true;
    look()
      .catch((error: unknown) =>
        console.error("Watching VLC's clock failed:", error),
      )
      .finally(() => {
        busy = false;
      });
  }, everyMs);
  return () => clearInterval(timer);
};
