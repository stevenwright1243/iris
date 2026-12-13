// Media control: what the keys bar's play/pause, skip and volume buttons
// mean for the app in focus on the PC. The rule (which app goes which way)
// lives here; the Windows calls it makes are the small `MediaCalls` below,
// which the real Windows port supplies and the tests fake.

import type { SkipName } from './contract';
import { browserOf, playPauseWay } from './media-session';
import { isCrunchyroll } from './apps/crunchyroll/crunchyroll';

/** What a button says when it couldn't be done; undefined once done. */
type Notice = string | undefined;

/**
 * The Windows calls behind media control, each one plain step with no
 * choosing of its own.
 */
export interface MediaCalls {
  /** The program in focus's file name, without its folder or `.exe`. */
  programInFront(): string | undefined;
  /** The window in focus (its top owner), or 0 for none. */
  windowInFront(): number;
  /** A window's title. */
  titleOf(window: number): string;
  /** VLC's remote control's `pause`, which toggles; false if VLC isn't answering. */
  vlcPause(): Promise<boolean>;
  /** A skip through VLC's remote control; false if VLC isn't answering. */
  vlcSkip(skip: SkipName): Promise<boolean>;
  /** The app's own media session's play/pause; true once done or refused. */
  sessionPlayPause(program: string): Promise<boolean>;
  /** The app's own media session back to the start; true once done. */
  sessionRestart(program: string): Promise<boolean>;
  /** The app's own media session on to what's next; true once done. */
  sessionNext(program: string): Promise<boolean>;
  /** Crunchyroll's Skip Intro button, in that window; true once pressed. */
  crunchyrollSkipIntro(window: number): Promise<boolean>;
  /** Crunchyroll's next episode button, in that window; true once pressed. */
  crunchyrollNext(window: number): Promise<boolean>;
  /** YouTube's key for it, pressed in whatever is in focus: K, or a skip's keys. */
  pressPlayerKey(what: 'playPause' | Exclude<SkipName, 'skipIntro'>): void;
  /** The app's own volume in Windows' mixer; answers what to tell the user. */
  appVolume(program: string, what: 'up' | 'down' | 'mute'): Promise<string>;
}

const VLC_SILENT = "VLC isn't answering (its remote control may be off)";

const isChrome = (program: string) => program.toLowerCase() === 'chrome';

/** The keys bar's media buttons, for the app in focus. */
export const mediaControl = (calls: MediaCalls) => ({
  /**
   * Play/pause, never anything else: VLC through its remote control;
   * another app through its own media session; Chrome with none by
   * YouTube's own key, K.
   */
  playPause: async (): Promise<Notice> => {
    const program = calls.programInFront();
    if (!program) {
      return 'Nothing is in focus to play or pause';
    }
    if (playPauseWay(program) === 'vlcRemote') {
      return (await calls.vlcPause()) ? undefined : VLC_SILENT;
    }
    if (await calls.sessionPlayPause(program)) {
      return undefined;
    }
    // Chrome registers a media session only while a page has media; with
    // none, YouTube's own play/pause key.
    if (isChrome(program)) {
      calls.pressPlayerKey('playPause');
      return undefined;
    }
    return `${program} has nothing to play or pause`;
  },

  /**
   * A skip button: 5 seconds back or forward, back to the start, past the
   * intro, or on to the next video. VLC through its remote control; any
   * other app by YouTube's keys, but back to the start by its media session
   * if it can, past the intro and on to the next by Crunchyroll's own
   * buttons, and on to the next outside a web browser by its media session.
   */
  skip: async (skip: SkipName): Promise<Notice> => {
    const program = calls.programInFront();
    if (!program) {
      return 'Nothing is in focus to skip in';
    }
    if (playPauseWay(program) === 'vlcRemote') {
      return (await calls.vlcSkip(skip)) ? undefined : VLC_SILENT;
    }
    // Back to the start through the app's media session if it can: it
    // works wherever its focus is, and on Crunchyroll, which has no Home
    // key (tried, 2026-12-10).
    if (skip === 'restart' && (await calls.sessionRestart(program))) {
      return undefined;
    }
    const front = calls.windowInFront();
    const onCrunchyroll = () =>
      isChrome(program) && isCrunchyroll(calls.titleOf(front));
    // Past the intro: Crunchyroll's own skip prompt, while it shows (VLC's
    // next chapter is above); there's no key for it anywhere else.
    if (skip === 'skipIntro') {
      if (!onCrunchyroll()) {
        return 'Skipping the intro works in VLC and Crunchyroll';
      }
      return (await calls.crunchyrollSkipIntro(front))
        ? undefined
        : 'Not in the opening or credits';
    }
    // Crunchyroll's next episode, by its player's own button, which works
    // wherever the page's focus is.
    if (skip === 'nextMedia' && onCrunchyroll()) {
      return (await calls.crunchyrollNext(front))
        ? undefined
        : 'Crunchyroll has no next episode here';
    }
    // What's next, in an app that isn't a web browser: through its media
    // session, since Shift+N is for web pages' players.
    if (skip === 'nextMedia' && !browserOf(program)) {
      return (await calls.sessionNext(program))
        ? undefined
        : `${program} has nothing to skip to`;
    }
    calls.pressPlayerKey(skip);
    return undefined;
  },

  /**
   * The app's own volume in Windows' mixer (never the PC's master volume):
   * a step up or down, or its mute toggled. Answers what to tell the user.
   */
  appVolume: async (what: 'up' | 'down' | 'mute'): Promise<string> => {
    const program = calls.programInFront();
    if (!program) {
      return 'Nothing is in focus to change the volume of';
    }
    return calls.appVolume(program, what);
  },
});
