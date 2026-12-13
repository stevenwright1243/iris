// The watch history's recorder, with VLC stood in for.
import { describe, expect, it } from 'vitest';
import type { WatchedVideo } from '../../contract';
import { watchVlcVideos } from './vlc-watch';

// Waits for the recorder's next few looks (every 5 ms here).
const looks = () => new Promise((resolve) => setTimeout(resolve, 40));

describe('the VLC watcher', () => {
  it('records each new video once, by its window title, and waits out a pause', async () => {
    let title: string | undefined = 'VLC media player';
    let file: string | 'paused' | undefined = 'paused';
    const recorded: WatchedVideo[] = [];
    const stop = watchVlcVideos(
      { vlcTitle: () => title, vlcOpenFile: async () => file },
      (video) => recorded.push(video),
      5,
    );
    await looks();
    title = 'Show S01E01 - VLC media player';
    await looks();
    // Paused: VLC won't say, so nothing yet.
    expect(recorded).toEqual([]);
    file = 'D:\\Show\\S01E01.mkv';
    await looks();
    expect(recorded).toMatchObject([
      { file: 'D:\\Show\\S01E01.mkv', name: 'Show S01E01' },
    ]);
    // The same video goes on: not again.
    await looks();
    expect(recorded).toHaveLength(1);
    stop();
  });
});
