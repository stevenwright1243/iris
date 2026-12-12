// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the Quadrants' apps panel's other rows, on `/picture`: the web
// addresses (opened in Chrome), Proton VPN, and the watch history (played
// again in VLC). The fake Windows port records what it's asked to do
// (test-server.ts).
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

const notice = (message: string) => ({ type: 'notice', message });

const savedSettings = () =>
  JSON.parse(
    fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
  ) as Record<string, unknown>;

// The examples' saved web addresses and watch history.
const { addresses } = example('picture-web-addresses.json') as {
  addresses: { id: string; url: string }[];
};
const { videos } = example('picture-watch-history.json') as {
  videos: { file: string }[];
};

// Restarts the PC app with these picks saved (none copied from Hermit
// Purple, so each is what the test says).
const withPicks = async (picks: object) => {
  writeSettings({
    allowedPhone: PHONE,
    quadrantApps: {
      topLeft: null,
      topRight: null,
      bottomLeft: null,
      bottomRight: null,
    },
    webAddresses: [],
    watchHistory: [],
    ...picks,
  });
  await restart();
};

describe('web addresses', () => {
  it('saves one with its name and opens it in Chrome', async () => {
    await withPicks({});
    const viewer = await openViewer();
    viewer.send(example('picture-open-web-address.json'));
    const listed = (await viewer.next()) as {
      addresses: { name: string; url: string }[];
    };
    expect(listed.addresses).toMatchObject([
      { name: 'Iris on GitHub', url: addresses[0]!.url },
    ]);
    expect(await inputRecords(1)).toEqual([
      { start: CHROME.exe, args: [addresses[0]!.url] },
    ]);
    expect(savedSettings().webAddresses).toEqual(listed.addresses);
  });

  it("opens one just once, in a quadrant's Chrome, saving nothing", async () => {
    const chrome = 'D:\\Chrome\\chrome.exe';
    await withPicks({
      quadrantApps: {
        topLeft: null,
        topRight: { name: 'chrome', exe: chrome },
        bottomLeft: null,
        bottomRight: null,
      },
    });
    const viewer = await openViewer();
    viewer.send({
      type: 'openWebAddress',
      address: 'example.com',
      save: false,
      name: '',
    });
    expect(await inputRecords(1)).toEqual([
      { start: chrome, args: ['https://example.com/'] },
    ]);
    expect(savedSettings().webAddresses).toEqual([]);
  });

  it("refuses what isn't a web address, and says when there's no Chrome", async () => {
    await withPicks({});
    fake.installedChrome = undefined;
    const viewer = await openViewer();
    viewer.send({
      type: 'openWebAddress',
      address: '--incognito',
      save: true,
      name: '',
    });
    expect(await viewer.next()).toEqual(notice("That isn't a web address"));
    viewer.send({
      type: 'openWebAddress',
      address: 'example.com',
      save: false,
      name: '',
    });
    expect(await viewer.next()).toEqual(notice("Chrome isn't installed"));
    expect(savedSettings().webAddresses).toEqual([]);
  });

  it('removes one', async () => {
    await withPicks({ webAddresses: addresses });
    const viewer = await openViewer();
    viewer.send(example('picture-remove-web-address.json'));
    expect(await viewer.next()).toEqual({
      type: 'webAddresses',
      addresses: [],
    });
    expect(savedSettings().webAddresses).toEqual([]);
  });
});

describe('Proton VPN', () => {
  it('starts and quits, saying how it stands after', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-proton-vpn-do.json'));
    expect(await viewer.next()).toEqual({
      type: 'protonVpn',
      installed: true,
      running: true,
    });
    viewer.send({ type: 'protonVpnDo', do: 'quit' });
    expect(await viewer.next()).toEqual(example('picture-proton-vpn.json'));
    expect(fake.input).toEqual([{ proton: 'start' }, { proton: 'quit' }]);
  });

  it("leaves it running, and says so, when it won't disconnect", async () => {
    fake.protonRunning = true;
    fake.protonStuck = true;
    const viewer = await openViewer();
    viewer.send({ type: 'protonVpnDo', do: 'quit' });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message:
        "Proton VPN wouldn't disconnect, so it's left running: disconnect it in its window, then quit",
    });
    expect(await viewer.next()).toEqual({
      type: 'protonVpn',
      installed: true,
      running: true,
    });
  });
});

describe('the watch history', () => {
  it('plays a video in it again in VLC', async () => {
    await withPicks({ watchHistory: videos });
    const viewer = await openViewer();
    viewer.send(example('picture-play-watched.json'));
    expect(await inputRecords(1)).toEqual([{ play: videos[1]!.file }]);
  });

  it("plays nothing that isn't in it, and says when a file has gone", async () => {
    await withPicks({ watchHistory: videos });
    fake.missingFiles = [videos[0]!.file];
    const viewer = await openViewer();
    viewer.send({ type: 'playWatched', file: 'C:\\Windows\\notepad.exe' });
    viewer.send({ type: 'playWatched', file: videos[0]!.file });
    expect(await viewer.next()).toEqual(
      notice("Show - S01E02 - The Second One isn't there any more"),
    );
    expect(fake.input).toEqual([]);
  });
});
