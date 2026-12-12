// VLC's stall watcher, with VLC stood in for (every 5 ms here, a stall
// after 20 ms).
import { describe, expect, it } from 'vitest';
import { clockWords, watchVlcStalls } from './vlc-stall';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const FILM = 'D:\\Films\\Film.mkv';
const TITLE = 'Film - VLC media player';

const fakeVlc = () => {
  const vlc = {
    title: TITLE as string | undefined,
    playing: { file: FILM, seconds: 100 } as
      | { file: string; seconds: number }
      | 'paused'
      | undefined,
    reopened: [] as { file: string; seconds: number }[],
    lines: [] as string[],
  };
  const stop = watchVlcStalls(
    {
      vlcTitle: () => vlc.title,
      vlcPlayback: async () => vlc.playing,
      reopenVlcAt: async (file, seconds) => {
        vlc.reopened.push({ file, seconds });
        return true;
      },
    },
    (line) => vlc.lines.push(line),
    5,
    20,
  );
  return { vlc, stop };
};

describe("VLC's stall watcher", () => {
  it('reopens a video whose clock stands still while playing, at that second', async () => {
    const { vlc, stop } = fakeVlc();
    vlc.playing = { file: FILM, seconds: 5939 };
    await wait(80);
    stop();
    expect(vlc.reopened).toEqual([{ file: FILM, seconds: 5939 }]);
    expect(vlc.lines[0]).toMatch(/^VLC stalled at 1:38:59/);
    expect(vlc.lines[1]).toBe('VLC reopened at 1:38:59');
  });

  it('leaves a moving clock alone, and a pause, and no video', async () => {
    const { vlc, stop } = fakeVlc();
    for (let i = 0; i < 8; i++) {
      vlc.playing = { file: FILM, seconds: 100 + i };
      await wait(8);
    }
    vlc.playing = 'paused';
    await wait(40);
    vlc.playing = { file: FILM, seconds: 200 };
    vlc.title = 'VLC media player';
    await wait(40);
    stop();
    expect(vlc.reopened).toEqual([]);
  });

  it('reopens once, then rests, even if it stalls again at once', async () => {
    const { vlc, stop } = fakeVlc();
    vlc.playing = { file: FILM, seconds: 42 };
    await wait(150);
    stop();
    expect(vlc.reopened).toHaveLength(1);
  });

  it('writes the time as VLC shows it', () => {
    expect(clockWords(5939)).toBe('1:38:59');
    expect(clockWords(238)).toBe('3:58');
    expect(clockWords(0)).toBe('0:00');
  });
});
