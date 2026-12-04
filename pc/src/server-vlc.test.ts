// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the VLC panel and its video library, on `/picture`. VLC is the
// fake Windows port's (test-server.ts); the library reads a videos folder
// the test makes in its own data folder, laid out as the examples'
// `D:\Torrents`.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { VlcState } from './vlc';
import {
  example,
  fake,
  inputRecords,
  openPicture,
  PHONE,
  restart,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

const openViewer = async () => {
  const opened = await openPicture();
  if (opened.status !== 'open') {
    throw new Error(`the picture's WebSocket was refused (${opened.status})`);
  }
  expect(await opened.next()).toEqual(example('picture-lg.json'));
  const send = (message: unknown) =>
    opened.socket.send(JSON.stringify(message));
  return { ...opened, send };
};

// The examples' VLC, less the message's type.
const { type: _type, ...OPEN } = example('picture-vlc.json') as VlcState & {
  type: string;
};

describe('the VLC panel', () => {
  it("says the watch history, then VLC's state, when asked", async () => {
    fake.vlc = OPEN;
    const viewer = await openViewer();
    viewer.send({ type: 'askVlc' });
    // None saved in the test's folder, nor Hermit Purple's to copy.
    expect(await viewer.next()).toEqual({ type: 'watchHistory', videos: [] });
    expect(await viewer.next()).toEqual(example('picture-vlc.json'));
  });

  it('picks a track, answering the state', async () => {
    fake.vlc = OPEN;
    const viewer = await openViewer();
    viewer.send(example('picture-vlc-track.json'));
    expect(await viewer.next()).toEqual(example('picture-vlc.json'));
    expect(fake.input).toEqual([{ vlcTrack: 'subtitles', id: 4 }]);
  });

  it('answers a volume button with the volume', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-vlc-button.json'));
    expect(await viewer.next()).toEqual(example('picture-vlc-volume.json'));
  });

  it('brings VLC forward for Open file, then presses its Ctrl+O', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'vlcButton', button: 'openFile' });
    expect(await viewer.next()).toEqual({ type: 'vlc', state: 'noVlc' });
    const ctrl = (up: boolean) => ({ code: 0x11, up, extended: false });
    const o = (up: boolean) => ({ code: 0x4f, up, extended: false });
    expect(fake.input).toEqual([
      { vlcForward: true },
      { keys: [ctrl(false), o(false), o(true), ctrl(true)] },
    ]);
  });
});

describe('the video library', () => {
  // The examples' library: a show with two episodes (and a sample), a
  // program that isn't a title, in the test's own videos folder.
  const makeLibrary = () => {
    const videos = path.join(fake.folder, 'videos');
    const show = path.join(videos, 'Show S01');
    fs.mkdirSync(path.join(show, 'Sample'), { recursive: true });
    for (const file of [
      'Show.S01E01.1080p.mkv',
      'Show.S01E02.1080p.mkv',
      'Sample/sample.mkv',
    ]) {
      fs.writeFileSync(path.join(show, file), '');
    }
    fs.mkdirSync(path.join(videos, 'A Program'));
    fs.writeFileSync(path.join(videos, 'A Program', 'setup.exe'), '');
    return { videos, show };
  };
  // A message with the test's folder written as the examples' D:\Torrents.
  const asExample = (message: unknown, videos: string) =>
    JSON.parse(
      JSON.stringify(message).replaceAll(
        JSON.stringify(videos).slice(1, -1),
        'D:\\\\Torrents',
      ),
    ) as Record<string, unknown>;

  // Restarts with the first episode watched.
  const withFirstWatched = async (show: string) => {
    writeSettings({
      allowedPhone: PHONE,
      watchHistory: [
        {
          file: path.join(show, 'Show.S01E01.1080p.mkv'),
          name: 'Show S01E01',
          watchedAt: '2026-12-03T09:38:48.615Z',
        },
      ],
    });
    await restart();
  };

  it('lists its titles, and the episode up next', async () => {
    const { videos, show } = makeLibrary();
    await withFirstWatched(show);
    const viewer = await openViewer();
    viewer.send({ type: 'askLibrary' });
    const library = asExample(await viewer.next(), videos);
    const expected = example('picture-video-library.json') as {
      titles: object[];
    };
    expect(library).toEqual({
      ...expected,
      titles: [
        { ...expected.titles[0], addedAt: expect.any(String) as unknown },
      ],
    });
  });

  it("lists a title's videos in order, the watched ones marked", async () => {
    const { videos, show } = makeLibrary();
    await withFirstWatched(show);
    const viewer = await openViewer();
    viewer.send({ type: 'askTitle', path: show });
    expect(asExample(await viewer.next(), videos)).toEqual(
      example('picture-title-videos.json'),
    );
  });

  it('plays a video with the rest of its folder queued, and nothing outside it', async () => {
    const { show } = makeLibrary();
    const viewer = await openViewer();
    viewer.send({ type: 'playFromLibrary', file: 'C:\\Windows\\notepad.exe' });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: "That video isn't there any more",
    });
    viewer.send({
      type: 'playFromLibrary',
      file: path.join(show, 'Show.S01E01.1080p.mkv'),
    });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: 'Playing in VLC, 1 more queued',
    });
    expect(await inputRecords(1)).toEqual([
      {
        playAll: [
          path.join(show, 'Show.S01E01.1080p.mkv'),
          path.join(show, 'Show.S01E02.1080p.mkv'),
        ],
      },
    ]);
  });
});
