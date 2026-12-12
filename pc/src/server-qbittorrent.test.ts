// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are qBittorrent's menu on the Picture page, on `/picture`: its
// state, Stop, Pause and Resume, the latest download's folder, bringing it
// into Chrome's quadrant and back, and Close. The fake Windows port stands
// in for qBittorrent's Web UI (test-server.ts).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHROME,
  example,
  fake,
  inputRecords,
  openPicture,
  PHONE,
  QBITTORRENT_EXE,
  qbittorrentProcess,
  restart,
  useServerHarness,
  writeSettings,
} from './test-server';
import type { Torrent } from './windows-port';

useServerHarness();

const EXPLORER = 'C:\\Windows\\explorer.exe';
const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * HOUR).toISOString();

// The contract example's torrents: one seeding, the film that finished
// last, two that Pause stopped an hour ago, and one stopped in qBittorrent
// (Pause's note of it is from yesterday, too old to resume).
const torrent = (
  hash: string,
  name: string,
  state: string,
  completedOn = 1_700_000_000,
): Torrent => ({
  hash,
  name,
  state,
  contentPath: `D:\\Torrents\\${name}`,
  completedOn,
  progress: completedOn > 0 ? 1 : 0.5,
  downloadSpeed: 0,
});
const TORRENTS = (): Torrent[] => [
  torrent('aaa', 'Seeding film', 'uploading', 1_700_000_100),
  torrent('bbb', 'Spirited Away (2001)', 'stoppedUP', 1_700_000_900),
  torrent('ccc', 'Half done', 'stoppedDL', -1),
  torrent('ddd', 'Paused film', 'stoppedUP', 1_700_000_200),
  torrent('eee', 'Stopped long ago', 'stoppedDL', -1),
];
const PAUSED = [
  { hash: 'ccc', pausedAt: hoursAgo(1) },
  { hash: 'ddd', pausedAt: hoursAgo(1) },
  { hash: 'eee', pausedAt: hoursAgo(25) },
];

// Chrome top left, File Explorer bottom left.
const APPS = {
  topLeft: { name: 'chrome', exe: CHROME.exe },
  topRight: null,
  bottomLeft: { name: 'explorer', exe: EXPLORER },
  bottomRight: null,
};

// The PC app restarted with those saved, qBittorrent running with its
// Web UI answering.
const withQbittorrent = async (paused: object[] = PAUSED) => {
  writeSettings({
    allowedPhone: PHONE,
    quadrantApps: APPS,
    qbittorrentPaused: paused,
  });
  await restart();
  fake.processes = [...fake.processes, qbittorrentProcess()];
  fake.torrents = TORRENTS();
};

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

const notice = (message: string) => ({ type: 'notice', message });
const state = (fields: object) => ({
  type: 'qbittorrent',
  state: 'running',
  active: 0,
  resumable: 0,
  latest: 'Spirited Away (2001)',
  downloading: [],
  ...fields,
});
const none = { active: 0, resumable: 0, latest: null, downloading: [] };

const savedPaused = () =>
  (
    JSON.parse(
      fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
    ) as { qbittorrentPaused?: { hash: string }[] }
  ).qbittorrentPaused;

describe("qBittorrent's menu", () => {
  it('says how qBittorrent stands, with what is downloading, then Proton VPN', async () => {
    await withQbittorrent();
    fake.torrents!.push({
      ...torrent('fff', 'Princess Mononoke (1997)', 'downloading', -1),
      progress: 0.425,
      downloadSpeed: 3_250_000,
    });
    const viewer = await openViewer();
    viewer.send({ type: 'askQbittorrent' });
    expect(await viewer.next()).toEqual(example('picture-qbittorrent.json'));
    expect(await viewer.next()).toEqual({
      type: 'protonVpn',
      installed: true,
      running: false,
    });
  });

  it("refreshes qBittorrent's state alone, without Proton VPN's", async () => {
    await withQbittorrent();
    const viewer = await openViewer();
    viewer.send({ type: 'askQbittorrent', torrentsOnly: true });
    viewer.send({ type: 'askQbittorrent', torrentsOnly: true });
    expect(await viewer.next()).toEqual(state({ active: 1, resumable: 2 }));
    expect(await viewer.next()).toEqual(state({ active: 1, resumable: 2 }));
  });

  it.each([
    ["isn't running", false, true, 'notRunning'],
    ["isn't installed", false, false, 'notInstalled'],
    ['runs without its Web UI', true, true, 'noWebUi'],
  ] as const)(
    'says so when it %s',
    async (_, running, installed, stateName) => {
      await withQbittorrent();
      fake.torrents = undefined;
      fake.qbittorrentInstalled = installed;
      if (!running) {
        fake.processes = fake.processes.filter(
          ({ path: exe }) => exe !== QBITTORRENT_EXE,
        );
      }
      const viewer = await openViewer();
      viewer.send({ type: 'askQbittorrent' });
      expect(await viewer.next()).toEqual({
        type: 'qbittorrent',
        state: stateName,
        ...none,
      });
    },
  );

  it('pauses the running torrents, and resumes only those paused in the last 24 hours', async () => {
    await withQbittorrent();
    const viewer = await openViewer();
    viewer.send(example('picture-qbittorrent-do.json'));
    expect(await viewer.next()).toEqual(
      notice('1 torrent paused: Resume starts it again within 24 hours'),
    );
    expect(await viewer.next()).toEqual(state({ resumable: 3 }));
    // Yesterday's note is gone; the new one is kept with the hour-old ones.
    expect(savedPaused()?.map(({ hash }) => hash)).toEqual([
      'ccc',
      'ddd',
      'aaa',
    ]);
    viewer.send({ type: 'qbittorrentDo', do: 'resume' });
    expect(await viewer.next()).toEqual(notice('3 torrents resumed'));
    // The half-done one resumed is downloading again.
    expect(await viewer.next()).toEqual(
      state({
        active: 3,
        downloading: [{ name: 'Half done', progress: 0.5, speed: 0 }],
      }),
    );
    expect(fake.input).toEqual([
      { torrents: 'stop', hashes: ['aaa'] },
      { torrents: 'start', hashes: ['aaa', 'ccc', 'ddd'] },
    ]);
    expect(savedPaused()).toEqual([]);
  });

  it('stops the running torrents without noting them, so Resume leaves them', async () => {
    await withQbittorrent([]);
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'stop' });
    expect(await viewer.next()).toEqual(notice('1 torrent stopped'));
    expect(await viewer.next()).toEqual(state({}));
    viewer.send({ type: 'qbittorrentDo', do: 'resume' });
    expect(await viewer.next()).toEqual(
      notice('Nothing was paused in the last 24 hours'),
    );
    expect(fake.input).toEqual([{ torrents: 'stop', hashes: ['aaa'] }]);
  });

  it('says so when nothing is running to stop', async () => {
    await withQbittorrent();
    fake.torrents = fake.torrents!.filter(({ hash }) => hash !== 'aaa');
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'pause' });
    expect(await viewer.next()).toEqual(notice('No torrents are running'));
    expect(fake.input).toEqual([]);
  });

  it("opens the latest download's folder in File Explorer's quadrant", async () => {
    await withQbittorrent();
    fake.programs = [CHROME, { exe: EXPLORER, name: 'explorer', title: 'x' }];
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'openLatest' });
    expect(await inputRecords(2)).toEqual([
      { place: 'bottomLeft', exe: EXPLORER },
      { explorer: 'D:\\Torrents\\Spirited Away (2001)' },
    ]);
  });

  it("opens a single file's own folder, with the file selected", async () => {
    await withQbittorrent();
    fake.missingFiles = ['D:\\Torrents\\Spirited Away (2001)'];
    fake.programs = [CHROME, { exe: EXPLORER, name: 'explorer', title: 'x' }];
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'openLatest' });
    expect(await inputRecords(2)).toEqual([
      { place: 'bottomLeft', exe: EXPLORER },
      { explorerShow: 'D:\\Torrents\\Spirited Away (2001)' },
    ]);
  });

  it("goes into Chrome's quadrant, started first, and Chrome comes back", async () => {
    await withQbittorrent();
    fake.processes = fake.processes.filter(
      ({ path: exe }) => exe !== QBITTORRENT_EXE,
    );
    fake.torrents = undefined;
    fake.programs = [CHROME];
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'show' });
    expect(await viewer.next()).toEqual(notice('Starting qBittorrent…'));
    expect(await viewer.next()).toEqual({
      type: 'qbittorrent',
      state: 'notRunning',
      ...none,
    });
    viewer.send({ type: 'qbittorrentDo', do: 'backToChrome' });
    expect(await inputRecords(3)).toEqual([
      { start: QBITTORRENT_EXE },
      { place: 'topLeft', exe: QBITTORRENT_EXE },
      { place: 'topLeft', exe: CHROME.exe },
    ]);
  });

  it('quits qBittorrent for real when closed', async () => {
    await withQbittorrent();
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'quit' });
    expect(await viewer.next()).toEqual(notice('qBittorrent closed'));
    expect(await viewer.next()).toEqual({
      type: 'qbittorrent',
      state: 'notRunning',
      ...none,
    });
    expect(fake.input).toEqual([{ quitQbittorrent: true }]);
  });

  it("asks its windows to close when its Web UI doesn't answer, and says so if it stays", async () => {
    await withQbittorrent();
    fake.torrents = undefined;
    const viewer = await openViewer();
    viewer.send({ type: 'qbittorrentDo', do: 'quit' });
    expect(await viewer.next()).toEqual(
      notice("qBittorrent didn't quit (it may be asking something on the PC)"),
    );
    expect(await viewer.next()).toEqual({
      type: 'qbittorrent',
      state: 'noWebUi',
      ...none,
    });
    expect(fake.closeRequests).toHaveLength(1);
  });
});
