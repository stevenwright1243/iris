// What the phone app's Hermit Purple row says of the PC (part of Iris
// core; the user's ask, 2026-12-04): the video playing, or the last one
// played while it's still open, and Discord's voice panel. Read every few seconds, but only while
// a phone app is connected (`want`), since reading Discord's window keeps
// its accessibility tree awake, which costs it some work.
import type { DiscordInfo, NowPlaying } from './contract';
import type { VoiceChannelSeen } from './discord';
import { browserOf } from './media-session';
import type { WindowsPort } from './windows-port';

/** What the PC status needs from the rest of Iris core. */
export interface PcStatusHelpers {
  windows: Pick<
    WindowsPort,
    'mediaSessions' | 'discordPanel' | 'vlcTitle' | 'vlcOpenFile'
  >;
  /** Works out the full state again and tells the listeners if it's new. */
  publish(): void;
  /** Discord was seen in this voice channel (for Reconnect). */
  seenInVoice(channel: VoiceChannelSeen): void;
}

export interface PcStatus {
  /** What the full state says, from the latest look. */
  info(): { nowPlaying?: NowPlaying; discord?: DiscordInfo };
  /**
   * A phone app is connected: looks now, then every `lookMs`, until every
   * caller has called the function it got back.
   */
  want(): () => void;
  close(): void;
}

// VLC's window title while a video is open: "<video> - VLC media player".
const VLC_SUFFIX = ' - VLC media player';

/**
 * Picks what's playing from what each look finds (the videos open, each
 * playing or not): of those playing, the one that began playing last; with
 * none playing, the last one picked, paused, while it's still open; else a
 * video open but paused, or nothing. A closed video isn't kept (the user's
 * ask, 2026-12-04: VLC closed still showed its episode).
 */
export const createNowPlayingPicker = () => {
  let picked: NowPlaying | undefined;
  // The videos playing at the last look, each with when it began playing
  // (a count, as looks go).
  let began = new Map<string, number>();
  let count = 0;
  const keyOf = (video: NowPlaying) => `${video.app}\n${video.title}`;
  return (open: readonly NowPlaying[]): NowPlaying | undefined => {
    const playing = open.filter((video) => video.playing);
    const now = new Map<string, number>();
    for (const video of playing) {
      now.set(keyOf(video), began.get(keyOf(video)) ?? ++count);
    }
    began = now;
    const newest = playing.toSorted(
      (a, b) => (now.get(keyOf(b)) ?? 0) - (now.get(keyOf(a)) ?? 0),
    )[0];
    const before = picked;
    const last = before && open.find((video) => keyOf(video) === keyOf(before));
    picked = newest ?? last ?? open[0];
    return picked;
  };
};

export const createPcStatus = (
  { windows, publish, seenInVoice }: PcStatusHelpers,
  lookMs: number,
): PcStatus => {
  const pick = createNowPlayingPicker();
  let nowPlaying: NowPlaying | undefined;
  let discord: DiscordInfo | undefined;
  let wanted = 0;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  // Whether a look is under way.
  let looking = false;

  // The videos open now: those in web browsers' media sessions, and VLC's.
  const videosOpen = async (): Promise<NowPlaying[]> => {
    const title = windows.vlcTitle();
    const [sessions, vlcFile] = await Promise.all([
      windows.mediaSessions(),
      title?.endsWith(VLC_SUFFIX)
        ? windows.vlcOpenFile().catch(() => undefined)
        : Promise.resolve(null),
    ]);
    const videos: NowPlaying[] = [];
    for (const session of sessions) {
      const app = browserOf(session.app);
      if (app && session.title.trim() !== '') {
        videos.push({
          title: session.title.trim(),
          app,
          playing: session.status === 'Playing',
        });
      }
    }
    if (title?.endsWith(VLC_SUFFIX) && vlcFile !== null) {
      videos.push({
        title: title.slice(0, -VLC_SUFFIX.length),
        app: 'VLC',
        // VLC won't say which file it has open while it's paused; when it
        // can't be asked at all, it's taken as playing.
        playing: vlcFile !== 'paused',
      });
    }
    return videos;
  };

  const look = async () => {
    looking = true;
    try {
      const [videos, panel] = await Promise.all([
        videosOpen(),
        windows.discordPanel(),
      ]);
      // Stopped wanting, or closed, while asking: what came is dropped.
      if (closed || wanted === 0) {
        return;
      }
      nowPlaying = pick(videos);
      discord = panel;
      const voice = panel?.voice;
      if (voice?.link) {
        seenInVoice({
          channel: voice.channel,
          server: voice.server,
          link: voice.link,
        });
      }
      publish();
    } catch (error) {
      console.error("Reading the PC's status went wrong:", error);
    } finally {
      looking = false;
    }
  };

  // Whether the looks are going (a look under way, or the next one waiting):
  // there's only ever one round of them.
  let going = false;
  const round = async () => {
    going = true;
    await look();
    if (!closed && wanted > 0) {
      timer = setTimeout(() => void round(), lookMs);
    } else {
      going = false;
    }
  };

  return {
    info: () => ({
      ...(nowPlaying && { nowPlaying }),
      ...(discord && { discord }),
    }),
    want: () => {
      wanted++;
      if (!going && !closed) {
        void round();
      }
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        wanted--;
        if (wanted === 0) {
          // The next look, if it's waiting, is called off; one under way
          // ends the round itself.
          if (!looking) {
            clearTimeout(timer);
            going = false;
          }
          // Discord's panel may change unseen from now on: dropped, rather
          // than shown stale to the next phone app. The video last played
          // stays until the next look.
          if (discord) {
            discord = undefined;
            publish();
          }
        }
      };
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
    },
  };
};
