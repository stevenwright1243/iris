import { describe, expect, it } from 'vitest';
import { openFileName, playbackIn, trackLists, volumeIn } from './vlc-tracks';

// VLC 3.0's answer to `status`, `atrack` and `strack`, as Hermit Purple saw it.
const ANSWER = [
  'status change: ( new input: file:///D:/Torrents/Show/Show%20-%2001.mkv )',
  'status change: ( audio volume: 256 )',
  'status change: ( play state: 3 )',
  'status: returned 0 (no error)',
  '+----[ Audio Track ]',
  '| -1 - Disable',
  '| 2 - Japanese Opus 2.0 @ 192 kb/s - [Japanese] *',
  '| 3 - English AAC - [English]',
  '+----[ end of Audio Track ]',
  'atrack: returned 0 (no error)',
  '+----[ Subtitle Track ]',
  '| -1 - Disable *',
  '| 4 - Track 1 - [English]',
  '+----[ end of Subtitle Track ]',
  'strack: returned 0 (no error)',
];

describe("VLC's answers", () => {
  it('say whether it plays, how far in and what (as VLC 3.0.23 answered, 2026-12-12)', () => {
    expect(
      playbackIn([
        '1',
        '5939',
        'status change: ( new input: file:///D:/Torrents/300%202006.mkv )',
        'status change: ( audio volume: 128 )',
        'status change: ( play state: 3 )',
        'status: returned 0 (no error)',
      ]),
    ).toEqual({
      playing: true,
      seconds: 5939,
      address: 'file:///D:/Torrents/300%202006.mkv',
    });
    // Stopped: not playing, and no file.
    expect(playbackIn(['0', '0', 'status: returned 0 (no error)'])).toEqual({
      playing: false,
      seconds: 0,
      address: undefined,
    });
  });

  it('give the audio and subtitle tracks, the one playing marked', () => {
    const [audio, subtitles] = trackLists(ANSWER);
    expect(audio).toEqual([
      { id: -1, name: 'Disable', playing: false },
      {
        id: 2,
        name: 'Japanese Opus 2.0 @ 192 kb/s - [Japanese]',
        playing: true,
      },
      { id: 3, name: 'English AAC - [English]', playing: false },
    ]);
    expect(subtitles).toEqual([
      { id: -1, name: 'Disable', playing: true },
      { id: 4, name: 'Track 1 - [English]', playing: false },
    ]);
  });

  it('give the volume in percent and the open file', () => {
    expect(volumeIn(ANSWER)).toBe(100);
    expect(openFileName(ANSWER)).toBe('Show - 01.mkv');
    expect(volumeIn([])).toBeUndefined();
    expect(openFileName([])).toBeUndefined();
  });
});
