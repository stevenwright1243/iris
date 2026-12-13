// The Windows port's part for media (see windows-port.ts): Windows' media
// sessions, and the keys bar's play/pause, skip and volume buttons for the
// app in focus. The rule (which app goes which way) is media-control.ts's;
// this is the real Windows calls it makes. Its fake, for the tests, is
// media-fake.ts.
import { appVolumeCommand, volumeNotice } from './app-volume';
import { warnIfBlocked } from './blocked-input';
import type { SkipName } from './contract';
import {
  crunchyrollNextCommand,
  crunchyrollSkipCommand,
} from './apps/crunchyroll/crunchyroll';
import { pressesForSkip } from './keys';
import { mediaControl } from './media-control';
import {
  listSessionsCommand,
  restartCommand,
  sessionsIn,
  skipNextCommand,
  togglePlayPauseCommand,
} from './media-session';
import type { PowerShellSession, QuietAsk } from './powershell-session';
import { skipInVlc, withVlc } from './vlc';
import {
  foregroundRoot,
  pressVirtualKey,
  sendKeyPresses,
  windowTitle,
} from './win32';

/** One of Windows' media sessions, as `mediaSessions` reads it. */
export interface MediaSession {
  /** The app's id in Windows: "Chrome", "MSEdge", "SpotifyAB.SpotifyMusic_…!Spotify"... */
  app: string;
  title: string;
  artist: string;
  /** Windows' word for it: "Playing", "Paused", "Stopped", "Opened", "Changing", "Closed". */
  status: string;
}

export interface MediaPort {
  /**
   * Windows' media sessions (what the media keys and the volume flyout
   * show): each one's app id, title, artist and playback status. None if
   * they can't be read. Never rejects.
   */
  mediaSessions(): Promise<MediaSession[]>;
  /**
   * Play/pause for the app in focus, never anything else (media-session.ts):
   * VLC through its remote control (`pause`); another app through its
   * own Windows media session; Chrome with none by YouTube's own key, K.
   * Resolves with what to tell the user when there's nothing to play or
   * pause there, or undefined once done.
   */
  playPause(): Promise<string | undefined>;
  /**
   * A skip button for the app in focus: 5 seconds back or forward, back to
   * the start, or on to the next video. VLC through its remote control (its
   * 5 s jump hotkeys, `seek 0`, `next`); any other app by YouTube's keys
   * (Left, Right, Home, Shift+N), but back to the start by its media
   * session if it can, and on to the next by Crunchyroll's own button, or
   * outside a web browser by its media session. Resolves with what to tell
   * the user when it couldn't be done, or undefined once done.
   */
  skip(skip: SkipName): Promise<string | undefined>;
  /**
   * The app in focus's own volume, in Windows' volume mixer (never the
   * PC's master volume): a step up or down, or its mute toggled. Resolves
   * with what to tell the user: its level, muted, or that it isn't playing
   * any sound (app-volume.ts).
   */
  appVolume(what: 'up' | 'down' | 'mute'): Promise<string>;
}

/**
 * The real media part. `mediaShell` is the PowerShell kept for the media
 * sessions (and File Explorer's windows), `askMedia` asks it and logs a
 * failure, `askUi` asks the one kept for Discord's and Crunchyroll's
 * buttons; `programInFront` is the core port's.
 */
export const realMediaPort = ({
  mediaShell,
  askMedia,
  askUi,
  programInFront,
}: {
  mediaShell: PowerShellSession;
  askMedia: QuietAsk;
  askUi: QuietAsk;
  programInFront: () => string | undefined;
}): MediaPort => ({
  mediaSessions: async () =>
    sessionsIn(
      await mediaShell.ask(listSessionsCommand()).catch((error: unknown) => {
        console.error("Windows' media sessions couldn't be read:", error);
        return '';
      }),
    ),
  // The keys bar's media buttons: the rule is media-control.ts's, the
  // Windows calls these.
  ...mediaControl({
    programInFront,
    windowInFront: foregroundRoot,
    titleOf: windowTitle,
    // VLC's rc `pause`, which toggles (the VLC panel's play/pause).
    vlcPause: async () => (await withVlc((ask) => ask(['pause']))) !== 'noVlc',
    vlcSkip: skipInVlc,
    sessionPlayPause: async (program) => {
      const answer = await mediaShell
        .ask(togglePlayPauseCommand(program))
        .catch((error: unknown) => {
          console.error("Windows' media sessions couldn't be asked:", error);
          return '';
        });
      return /done|refused/.test(answer);
    },
    sessionRestart: async (program) =>
      (
        await askMedia(restartCommand(program), 'Going back to the start')
      ).includes('done'),
    sessionNext: async (program) =>
      (
        await askMedia(skipNextCommand(program), 'Skipping to what is next')
      ).includes('done'),
    crunchyrollSkipIntro: async (front) =>
      /^ok\s*$/m.test(
        await askUi(crunchyrollSkipCommand(front), "Crunchyroll's Skip Intro"),
      ),
    crunchyrollNext: async (front) =>
      /^ok\s*$/m.test(
        await askUi(
          crunchyrollNextCommand(front),
          "Crunchyroll's next episode",
        ),
      ),
    pressPlayerKey: (what) => {
      if (what === 'playPause') {
        warnIfBlocked('K', pressVirtualKey(0x4b, 1));
      } else {
        warnIfBlocked(what, sendKeyPresses(pressesForSkip(what)));
      }
    },
    appVolume: async (program, what) => {
      const answer = await mediaShell
        .ask(appVolumeCommand(program, what))
        .catch((error: unknown) => {
          console.error("An app's volume couldn't be changed:", error);
          return '';
        });
      if (answer.includes('error ')) {
        console.error(`An app's volume couldn't be changed: ${answer.trim()}`);
      }
      return volumeNotice(program, answer);
    },
  }),
});
