import { describe, expect, it } from 'vitest';
import { mediaControl, type MediaCalls } from './media-control';

const CRUNCHYROLL = 'Watch Frieren - Crunchyroll - Google Chrome';

// A PC with `program` in focus, its window titled `title`; `answers` says
// how each call goes (all succeed unless told otherwise). Records each call.
const pcWith = (
  program: string | undefined,
  {
    title = '',
    answers = {},
  }: {
    title?: string;
    answers?: Partial<Record<keyof MediaCalls, boolean>>;
  } = {},
) => {
  const calls: string[] = [];
  const answer = (name: keyof MediaCalls) => answers[name] ?? true;
  const fake: MediaCalls = {
    programInFront: () => program,
    windowInFront: () => 42,
    titleOf: () => title,
    vlcPause: async () => {
      calls.push('vlcPause');
      return answer('vlcPause');
    },
    vlcSkip: async (skip) => {
      calls.push(`vlcSkip ${skip}`);
      return answer('vlcSkip');
    },
    sessionPlayPause: async (app) => {
      calls.push(`sessionPlayPause ${app}`);
      return answer('sessionPlayPause');
    },
    sessionRestart: async (app) => {
      calls.push(`sessionRestart ${app}`);
      return answer('sessionRestart');
    },
    sessionNext: async (app) => {
      calls.push(`sessionNext ${app}`);
      return answer('sessionNext');
    },
    crunchyrollSkipIntro: async (window) => {
      calls.push(`crunchyrollSkipIntro ${window}`);
      return answer('crunchyrollSkipIntro');
    },
    crunchyrollNext: async (window) => {
      calls.push(`crunchyrollNext ${window}`);
      return answer('crunchyrollNext');
    },
    pressPlayerKey: (what) => {
      calls.push(`key ${what}`);
    },
    appVolume: async (app, what) => {
      calls.push(`appVolume ${app} ${what}`);
      return `${app} at 50%`;
    },
  };
  return { media: mediaControl(fake), calls };
};

describe('play/pause', () => {
  it('says so when nothing is in focus', async () => {
    const { media, calls } = pcWith(undefined);
    expect(await media.playPause()).toBe(
      'Nothing is in focus to play or pause',
    );
    expect(calls).toEqual([]);
  });

  it("goes to VLC's remote control, and says so when VLC doesn't answer", async () => {
    const vlc = pcWith('vlc');
    expect(await vlc.media.playPause()).toBeUndefined();
    expect(vlc.calls).toEqual(['vlcPause']);
    const silent = pcWith('vlc', { answers: { vlcPause: false } });
    expect(await silent.media.playPause()).toMatch(/VLC isn't answering/);
  });

  it("goes to another app's own media session", async () => {
    const { media, calls } = pcWith('Spotify');
    expect(await media.playPause()).toBeUndefined();
    expect(calls).toEqual(['sessionPlayPause Spotify']);
  });

  it("presses YouTube's K in Chrome with no media session", async () => {
    const { media, calls } = pcWith('chrome', {
      answers: { sessionPlayPause: false },
    });
    expect(await media.playPause()).toBeUndefined();
    expect(calls).toEqual(['sessionPlayPause chrome', 'key playPause']);
  });

  it('says an app with no media session has nothing to play', async () => {
    const { media, calls } = pcWith('notepad', {
      answers: { sessionPlayPause: false },
    });
    expect(await media.playPause()).toBe(
      'notepad has nothing to play or pause',
    );
    expect(calls).toEqual(['sessionPlayPause notepad']);
  });
});

describe('skip', () => {
  it('says so when nothing is in focus', async () => {
    const { media } = pcWith(undefined);
    expect(await media.skip('forward5')).toBe('Nothing is in focus to skip in');
  });

  it("goes to VLC's remote control for every skip", async () => {
    const { media, calls } = pcWith('vlc');
    expect(await media.skip('skipIntro')).toBeUndefined();
    expect(await media.skip('back5')).toBeUndefined();
    expect(calls).toEqual(['vlcSkip skipIntro', 'vlcSkip back5']);
    const silent = pcWith('vlc', { answers: { vlcSkip: false } });
    expect(await silent.media.skip('restart')).toMatch(/VLC isn't answering/);
  });

  it("presses YouTube's keys for 5 seconds back and forward", async () => {
    const { media, calls } = pcWith('chrome');
    expect(await media.skip('back5')).toBeUndefined();
    expect(await media.skip('forward5')).toBeUndefined();
    expect(calls).toEqual(['key back5', 'key forward5']);
  });

  it('goes back to the start by the media session, else by the key', async () => {
    const session = pcWith('chrome');
    expect(await session.media.skip('restart')).toBeUndefined();
    expect(session.calls).toEqual(['sessionRestart chrome']);
    const key = pcWith('chrome', { answers: { sessionRestart: false } });
    expect(await key.media.skip('restart')).toBeUndefined();
    expect(key.calls).toEqual(['sessionRestart chrome', 'key restart']);
  });

  it("skips the intro by Crunchyroll's own button, only on Crunchyroll", async () => {
    const crunchyroll = pcWith('chrome', { title: CRUNCHYROLL });
    expect(await crunchyroll.media.skip('skipIntro')).toBeUndefined();
    expect(crunchyroll.calls).toEqual(['crunchyrollSkipIntro 42']);
    const noPrompt = pcWith('chrome', {
      title: CRUNCHYROLL,
      answers: { crunchyrollSkipIntro: false },
    });
    expect(await noPrompt.media.skip('skipIntro')).toBe(
      'Not in the opening or credits',
    );
    const youTube = pcWith('chrome', { title: 'A video - YouTube' });
    expect(await youTube.media.skip('skipIntro')).toBe(
      'Skipping the intro works in VLC and Crunchyroll',
    );
    expect(youTube.calls).toEqual([]);
  });

  it("goes to Crunchyroll's next episode by its own button", async () => {
    const { media, calls } = pcWith('chrome', { title: CRUNCHYROLL });
    expect(await media.skip('nextMedia')).toBeUndefined();
    expect(calls).toEqual(['crunchyrollNext 42']);
    const last = pcWith('chrome', {
      title: CRUNCHYROLL,
      answers: { crunchyrollNext: false },
    });
    expect(await last.media.skip('nextMedia')).toBe(
      'Crunchyroll has no next episode here',
    );
  });

  it("goes on to what's next by the media session outside a web browser", async () => {
    const spotify = pcWith('Spotify');
    expect(await spotify.media.skip('nextMedia')).toBeUndefined();
    expect(spotify.calls).toEqual(['sessionNext Spotify']);
    const nothing = pcWith('Spotify', { answers: { sessionNext: false } });
    expect(await nothing.media.skip('nextMedia')).toBe(
      'Spotify has nothing to skip to',
    );
  });

  it("presses Shift+N for what's next in a web browser off Crunchyroll", async () => {
    const { media, calls } = pcWith('chrome', { title: 'A video - YouTube' });
    expect(await media.skip('nextMedia')).toBeUndefined();
    expect(calls).toEqual(['key nextMedia']);
  });
});

describe('app volume', () => {
  it("changes the app in focus's own volume", async () => {
    const { media, calls } = pcWith('chrome');
    expect(await media.appVolume('up')).toBe('chrome at 50%');
    expect(calls).toEqual(['appVolume chrome up']);
  });

  it('says so when nothing is in focus', async () => {
    const { media, calls } = pcWith(undefined);
    expect(await media.appVolume('mute')).toBe(
      'Nothing is in focus to change the volume of',
    );
    expect(calls).toEqual([]);
  });
});
