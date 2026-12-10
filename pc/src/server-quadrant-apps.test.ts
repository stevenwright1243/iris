// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the Picture page's controls for the LG's apps, on `/picture`:
// the quadrant buttons, Place all, the Fill button and picking each
// quadrant's app. The fake Windows port only records what it's asked to do
// with windows (test-server.ts).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHROME,
  DISCORD,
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

// Discord before an update, as a quadrant's app saved then.
const OLD_DISCORD =
  'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0.9268\\Discord.exe';

// The contract example's quadrants' apps: Chrome top left, Discord top
// right (saved before its update).
const EXAMPLE_APPS = {
  topLeft: { name: 'chrome', exe: CHROME.exe },
  topRight: { name: 'Discord', exe: OLD_DISCORD },
  bottomLeft: null,
  bottomRight: null,
};

// Restarts the PC app with these quadrants' apps saved.
const withApps = async (quadrantApps: object) => {
  writeSettings({ allowedPhone: PHONE, quadrantApps });
  await restart();
};

// Opens the picture's WebSocket and reads past the LG's size, which comes
// first.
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

describe('a quadrant button', () => {
  it("brings the quadrant's open app forward into its quadrant", async () => {
    await withApps(EXAMPLE_APPS);
    fake.programs = [CHROME];
    const viewer = await openViewer();
    viewer.send({ type: 'quadrantApp', quadrant: 'topLeft' });
    expect(await inputRecords(1)).toEqual([
      { place: 'topLeft', exe: CHROME.exe },
    ]);
  });

  it('starts an app with no window open, then brings it forward', async () => {
    await withApps(EXAMPLE_APPS);
    fake.programs = [CHROME];
    const viewer = await openViewer();
    viewer.send(example('picture-quadrant-app.json'));
    expect(await viewer.next()).toEqual(example('picture-notice.json'));
    expect(await inputRecords(2)).toEqual([
      { start: OLD_DISCORD },
      { place: 'topRight', exe: OLD_DISCORD },
    ]);
  });

  it.each([
    ['refused', "Discord couldn't be started"],
    ['nothing', "Discord didn't open a window"],
  ] as const)('says so when starting is %s', async (startOpens, message) => {
    await withApps(EXAMPLE_APPS);
    fake.programs = [];
    fake.startOpens = startOpens;
    const viewer = await openViewer();
    viewer.send({ type: 'quadrantApp', quadrant: 'topRight' });
    expect(await viewer.next()).toEqual(notice('Starting Discord…'));
    expect(await viewer.next()).toEqual(notice(message));
    expect(fake.input).toEqual([{ start: OLD_DISCORD }]);
  });

  it.each([
    ['admin', "chrome runs as admin, so Windows won't let it be moved"],
    ['noFocus', "Windows wouldn't bring chrome to the front"],
    [
      'fullScreen',
      "chrome stayed full screen, so it wasn't moved: leave it with its own key",
    ],
    ['noWindow', 'chrome closed'],
  ] as const)("says why when it's %s", async (moveOutcome, message) => {
    await withApps(EXAMPLE_APPS);
    fake.moveOutcome = moveOutcome;
    const viewer = await openViewer();
    viewer.send({ type: 'quadrantApp', quadrant: 'topLeft' });
    expect(await viewer.next()).toEqual(notice(message));
  });

  it('tells the phone app when its app was left full screen', async () => {
    await withApps(EXAMPLE_APPS);
    fake.moveOutcome = 'keptFullScreen';
    const viewer = await openViewer();
    viewer.send({ type: 'quadrantApp', quadrant: 'topLeft' });
    expect(await viewer.next()).toEqual(
      example('picture-quadrant-full-screen.json'),
    );
  });

  it('does nothing for a quadrant with no app', async () => {
    await withApps(EXAMPLE_APPS);
    const viewer = await openViewer();
    viewer.send({ type: 'quadrantApp', quadrant: 'bottomLeft' });
    // Then one with an app, which is the first thing done.
    viewer.send({ type: 'quadrantApp', quadrant: 'topLeft' });
    expect(await inputRecords(1)).toEqual([
      { place: 'topLeft', exe: CHROME.exe },
    ]);
  });

  it('waits its turn behind a click', async () => {
    await withApps(EXAMPLE_APPS);
    fake.clickMs = 50;
    const viewer = await openViewer();
    viewer.send(example('picture-click.json'));
    viewer.send({ type: 'quadrantApp', quadrant: 'topLeft' });
    const [click, place] = await inputRecords(2);
    expect(click).toHaveProperty('click');
    expect(place).toEqual({ place: 'topLeft', exe: CHROME.exe });
  });
});

describe('Place all', () => {
  it("brings every quadrant's app forward in turn, then says how many", async () => {
    await withApps({
      ...EXAMPLE_APPS,
      topRight: { name: 'Discord', exe: DISCORD.exe },
    });
    const viewer = await openViewer();
    viewer.send(example('picture-place-all.json'));
    expect(await viewer.next()).toEqual(notice('2 apps in their quadrants'));
    expect(fake.input).toEqual([
      { place: 'topLeft', exe: CHROME.exe },
      { place: 'topRight', exe: DISCORD.exe },
    ]);
  });

  it('says what went wrong', async () => {
    await withApps(EXAMPLE_APPS);
    fake.programs = [CHROME];
    fake.startOpens = 'refused';
    const viewer = await openViewer();
    viewer.send({ type: 'placeAll' });
    expect(await viewer.next()).toEqual(notice('Starting Discord…'));
    expect(await viewer.next()).toEqual(notice("Discord couldn't be started"));
  });

  it('takes a full-screen app out of full screen, into its quadrant', async () => {
    await withApps({ topLeft: EXAMPLE_APPS.topLeft });
    fake.moveOutcome = 'keptFullScreen';
    const viewer = await openViewer();
    viewer.send({ type: 'placeAll' });
    expect(await viewer.next()).toEqual(notice('1 app in its quadrant'));
  });

  it('says when no quadrant has an app', async () => {
    await withApps({});
    const viewer = await openViewer();
    viewer.send({ type: 'placeAll' });
    expect(await viewer.next()).toEqual(notice('No quadrant has an app yet'));
    expect(fake.input).toEqual([]);
  });
});

describe('the Fill button', () => {
  it('fills the LG with the program in focus, saying nothing when it went', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-fill.json'));
    expect(await inputRecords(1)).toEqual([{ fill: true }]);
  });

  it.each([
    ['noWindow', 'No app is in focus to fill the LG'],
    ['noFullScreen', "Discord didn't go full screen"],
    ['fullScreen', 'Discord stayed full screen: leave it with its own key'],
    ['admin', "Discord runs as admin, so Windows won't let it be moved"],
    ['noLg', "The LG isn't connected"],
  ] as const)('when it says %s, tells the user', async (outcome, words) => {
    fake.fillOutcome = outcome;
    const viewer = await openViewer();
    viewer.send({ type: 'fill' });
    expect(await viewer.next()).toEqual(notice(words));
  });
});

describe("picking quadrants' apps", () => {
  it("lists each quadrant's app and the programs open now", async () => {
    await withApps(EXAMPLE_APPS);
    fake.programs = [CHROME];
    const viewer = await openViewer();
    viewer.send(example('picture-ask-quadrant-choices.json'));
    expect(await viewer.next()).toEqual(
      example('picture-quadrant-choices.json'),
    );
  });

  it("gives an app that has updated the open program's own path", async () => {
    await withApps(EXAMPLE_APPS);
    const viewer = await openViewer();
    viewer.send({ type: 'askQuadrantChoices' });
    const choices = (await viewer.next()) as {
      quadrants: Record<string, unknown>;
    };
    expect(choices.quadrants.topRight).toEqual({
      name: 'Discord',
      exe: DISCORD.exe,
      open: true,
    });
  });

  it('saves a pick and answers with the choices', async () => {
    await withApps(EXAMPLE_APPS);
    fake.programs = [CHROME];
    const viewer = await openViewer();
    viewer.send(example('picture-set-quadrant-app.json'));
    const choices = (await viewer.next()) as {
      quadrants: Record<string, unknown>;
    };
    const chrome = { name: 'chrome', exe: CHROME.exe };
    expect(choices.quadrants.bottomLeft).toEqual({ ...chrome, open: true });
    expect(savedSettings().quadrantApps).toEqual({
      ...EXAMPLE_APPS,
      bottomLeft: chrome,
    });
  });

  it('takes none for a quadrant', async () => {
    await withApps(EXAMPLE_APPS);
    const viewer = await openViewer();
    viewer.send({ type: 'setQuadrantApp', quadrant: 'topLeft', exe: null });
    await viewer.next();
    expect(savedSettings().quadrantApps).toEqual({
      ...EXAMPLE_APPS,
      topLeft: null,
    });
  });

  it("refuses a program that isn't open, saving nothing", async () => {
    await withApps(EXAMPLE_APPS);
    const viewer = await openViewer();
    viewer.send({
      type: 'setQuadrantApp',
      quadrant: 'bottomRight',
      exe: 'C:\\Windows\\System32\\cmd.exe',
    });
    expect(await viewer.next()).toEqual(
      notice("That program isn't open any more"),
    );
    expect(savedSettings().quadrantApps).toEqual(EXAMPLE_APPS);
  });
});

describe("Hermit Purple's quadrants' apps", () => {
  // Hermit Purple's settings, as it saves them: its apps by id, and each
  // quadrant's app id.
  const writeHermitPurple = (settings: object) => {
    const folder = path.join(fake.folder, 'Hermit Purple');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'settings.json'),
      JSON.stringify(settings),
    );
  };
  const HERMIT_PURPLE = {
    apps: [
      { id: 'a', name: 'chrome', exe: CHROME.exe },
      { id: 'b', name: 'Discord', exe: OLD_DISCORD },
      {
        id: 'c',
        name: 'vlc',
        exe: 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe',
      },
    ],
    quadrants: { 'top-left': 'a', 'top-right': 'b', 'bottom-left': 'gone' },
  };

  it('are copied once, the first time they are needed', async () => {
    const { videos } = example('picture-watch-history.json') as {
      videos: unknown[];
    };
    const { addresses } = example('picture-web-addresses.json') as {
      addresses: unknown[];
    };
    writeHermitPurple({
      ...HERMIT_PURPLE,
      webAddresses: [
        ...addresses,
        { id: 'x', name: 'bad', url: '--incognito' },
      ],
      watchHistory: videos,
    });
    fake.programs = [CHROME];
    const viewer = await openViewer();
    viewer.send({ type: 'askQuadrantChoices' });
    expect(await viewer.next()).toEqual(
      example('picture-quadrant-choices.json'),
    );
    expect(await viewer.next()).toEqual(example('picture-web-addresses.json'));
    expect(await viewer.next()).toEqual(example('picture-watch-history.json'));
    expect(await viewer.next()).toEqual(example('picture-proton-vpn.json'));
    expect(savedSettings()).toMatchObject({
      quadrantApps: EXAMPLE_APPS,
      webAddresses: addresses,
      watchHistory: videos,
    });
    // A change in Hermit Purple's afterwards isn't copied.
    writeHermitPurple({ ...HERMIT_PURPLE, quadrants: { 'top-left': 'c' } });
    viewer.send({ type: 'askQuadrantChoices' });
    expect(await viewer.next()).toEqual(
      example('picture-quadrant-choices.json'),
    );
  });

  it('are none without Hermit Purple, which counts as copied', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'placeAll' });
    expect(await viewer.next()).toEqual(notice('No quadrant has an app yet'));
    expect(savedSettings().quadrantApps).toEqual({
      topLeft: null,
      topRight: null,
      bottomLeft: null,
      bottomRight: null,
    });
  });
});
