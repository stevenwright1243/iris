// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the monitor switch (`picture-set-active-monitor.json`): the HP
// the active monitor, turned to landscape, with the picture, taps and
// window buttons on it; and the LG again. The fake Windows port only
// records what it's asked to do (test-server.ts).
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  example,
  fake,
  HP_DEVICE,
  HP_PORTRAIT,
  inputRecords,
  LAPTOP,
  localUrl,
  openPicture,
  PHONE,
  pictureRecords,
  restart,
  restartWithoutTailscale,
  send,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

// The fake HP turned to landscape: its right edge stays at the LG's left
// (2560), its middle at the same height.
const HP_LANDSCAPE = {
  width: 2560,
  height: 1440,
  refreshRate: 60,
  x: 0,
  y: 360,
  orientation: 0,
};

const TO_HP = example('picture-set-active-monitor.json');
const TO_LG = { type: 'setActiveMonitor', monitor: 'lg' };
const HP_ACTIVE = example('picture-active-monitor.json');
const LG_ACTIVE = { type: 'activeMonitor', monitor: 'lg' };
const LG_SIZE = example('picture-lg.json');
const HP_SIZE = { type: 'lg', width: 2560, height: 1440 };

// VLC, bottom right's app.
const VLC = 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe';

// Opens the picture's WebSocket and reads past the size of the monitor it
// shows, which comes first.
const openViewer = async (size: unknown = LG_SIZE) => {
  const opened = await openPicture();
  if (opened.status !== 'open') {
    throw new Error(`the picture's WebSocket was refused (${opened.status})`);
  }
  expect(await opened.next()).toEqual(size);
  const send = (message: unknown) =>
    opened.socket.send(JSON.stringify(message));
  return { ...opened, send };
};

const notice = (message: string) => ({ type: 'notice', message });

const savedActiveMonitor = () =>
  (
    JSON.parse(
      fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
    ) as { activeMonitor?: unknown }
  ).activeMonitor;

// The active monitor as saved while it's the HP.
const SAVED = { monitor: 'hp', device: HP_DEVICE, mode: HP_PORTRAIT };

// Opens a viewer and makes the HP active, reading past what that sends.
const viewerOnHp = async () => {
  const viewer = await openViewer();
  viewer.send(TO_HP);
  expect(await viewer.next()).toEqual(HP_SIZE);
  expect(await viewer.next()).toEqual(HP_ACTIVE);
  fake.input = [];
  return viewer;
};

// Programs on this PC (Mobile Novels' main process) ask the listener of
// their own, as Node's `fetch` does: no `Origin`, and a POST says it's JSON.
const AS_JSON = { 'Content-Type': 'application/json' };
const askLocally = async (init: RequestInit = {}) => {
  const response = await fetch(await localUrl('/pc/active-monitor'), init);
  return { status: response.status, body: (await response.json()) as unknown };
};
const postLocally = (
  body: unknown,
  headers: Record<string, string> = AS_JSON,
) => askLocally({ method: 'POST', headers, body: JSON.stringify(body) });
const LOCAL_TO_HP = example('pc/set-active-monitor.json');

// Restarts the PC app with VLC as bottom right's app, open.
const withVlcBottomRight = async () => {
  writeSettings({
    allowedPhone: PHONE,
    quadrantApps: {
      topLeft: null,
      topRight: null,
      bottomLeft: null,
      bottomRight: { name: 'vlc', exe: VLC },
    },
  });
  await restart();
  fake.programs = [{ exe: VLC, name: 'vlc', title: 'VLC media player' }];
};

describe('the HP becoming the active monitor', () => {
  it('turns the HP to landscape, makes it active, and shows it, moving no window', async () => {
    const viewer = await openViewer();
    viewer.send(TO_HP);
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
    ]);
    expect(fake.activeMonitor).toEqual(HP_DEVICE);
    expect(await pictureRecords(3)).toEqual(['start', 'stop', 'start']);
    expect(fake.pictureMonitors).toEqual([undefined, HP_DEVICE]);
  });

  it('saves it, with the HP as it was, before turning the HP', async () => {
    const viewer = await openViewer();
    viewer.send(TO_HP);
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(fake.savedAtDisplayChange).toEqual([SAVED]);
    expect(savedActiveMonitor()).toEqual(SAVED);
  });

  it('leaves a landscape HP as it is', async () => {
    fake.hp = { device: HP_DEVICE, mode: HP_LANDSCAPE };
    const viewer = await openViewer();
    viewer.send(TO_HP);
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(fake.input).toEqual([]);
  });

  it('clicks on the HP where the viewer taps', async () => {
    const viewer = await viewerOnHp();
    viewer.send({ type: 'click', x: 0.5, y: 0.5, button: 'left' });
    expect(await inputRecords(1)).toEqual([
      { click: 'left', x: 1280, y: 1080 },
    ]);
  });

  it('changes nothing when asked again', async () => {
    const viewer = await viewerOnHp();
    viewer.send(TO_HP);
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(fake.input).toEqual([]);
  });
});

describe("the HP that can't become the active monitor", () => {
  it("says why when Windows won't turn the HP, and leaves the LG active", async () => {
    fake.displayRefused = 'Windows refused (code -1).';
    const viewer = await openViewer();
    viewer.send(TO_HP);
    expect(await viewer.next()).toEqual(
      notice("The HP wasn't turned to landscape: Windows refused (code -1)."),
    );
    expect(await viewer.next()).toEqual(LG_ACTIVE);
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
    ]);
    expect(savedActiveMonitor()).toBeUndefined();
    expect(fake.activeMonitor).toBeUndefined();
    expect(fake.pictureMonitors).toEqual([undefined]);
  });

  it('says so when the PC has no HP', async () => {
    fake.hp = undefined;
    const viewer = await openViewer();
    viewer.send(TO_HP);
    expect(await viewer.next()).toEqual(
      notice("Windows doesn't list the HP, so it can't be the active monitor"),
    );
    expect(await viewer.next()).toEqual(LG_ACTIVE);
  });
});

describe('the LG becoming the active monitor again', () => {
  it('turns the HP back, makes the LG active and shows it, moving no window', async () => {
    const viewer = await viewerOnHp();
    viewer.send(TO_LG);
    expect(await viewer.next()).toEqual(LG_SIZE);
    expect(await viewer.next()).toEqual(LG_ACTIVE);
    expect(fake.input).toEqual([{ displayMode: HP_DEVICE, mode: HP_PORTRAIT }]);
    expect(fake.activeMonitor).toBeUndefined();
    expect(fake.pictureMonitors).toEqual([undefined, HP_DEVICE, undefined]);
    expect(savedActiveMonitor()).toBeUndefined();
  });

  it("leaves the HP active, saying why, when Windows won't turn the HP back", async () => {
    const viewer = await viewerOnHp();
    fake.displayRefused = 'Windows refused (code -1).';
    viewer.send(TO_LG);
    expect(await viewer.next()).toEqual(
      notice(
        "The HP wasn't turned back: Windows refused (code -1). Tap the monitor switch again to try again.",
      ),
    );
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(savedActiveMonitor()).toEqual(SAVED);
    expect(fake.activeMonitor).toEqual(HP_DEVICE);
  });
});

describe('the window buttons with the HP active', () => {
  it("place a quadrant's app on the HP, which stays active", async () => {
    await withVlcBottomRight();
    const viewer = await viewerOnHp();
    viewer.send({ type: 'quadrantApp', quadrant: 'bottomRight' });
    expect(await inputRecords(1)).toEqual([
      { place: 'bottomRight', exe: VLC, monitor: HP_DEVICE },
    ]);
    // Nothing more: no size, no switch to the LG.
    viewer.send({ type: 'askLgFullScreen' });
    expect(await viewer.next()).toEqual({
      type: 'lgFullScreen',
      fullScreen: false,
    });
    expect(savedActiveMonitor()).toEqual(SAVED);
  });

  it('place all on the HP', async () => {
    await withVlcBottomRight();
    const viewer = await viewerOnHp();
    viewer.send({ type: 'placeAll' });
    expect(await viewer.next()).toEqual(notice('1 app in its quadrant'));
    expect(fake.input).toEqual([
      { place: 'bottomRight', exe: VLC, monitor: HP_DEVICE },
    ]);
  });

  it('fill on the HP', async () => {
    const viewer = await viewerOnHp();
    viewer.send({ type: 'fill' });
    expect(await inputRecords(1)).toEqual([{ fill: true, monitor: HP_DEVICE }]);
  });

  it('go back to the LG once the LG is active again', async () => {
    await withVlcBottomRight();
    const viewer = await viewerOnHp();
    viewer.send(TO_LG);
    expect(await viewer.next()).toEqual(LG_SIZE);
    expect(await viewer.next()).toEqual(LG_ACTIVE);
    fake.input = [];
    viewer.send({ type: 'quadrantApp', quadrant: 'bottomRight' });
    expect(await inputRecords(1)).toEqual([{ place: 'bottomRight', exe: VLC }]);
  });
});

describe('the active monitor kept', () => {
  it('shows the HP to a viewer that joins later, even after the PC app restarts', async () => {
    const first = await viewerOnHp();
    first.socket.close();
    fake.activeMonitor = undefined;
    await restart();
    const viewer = await openViewer(HP_SIZE);
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(fake.pictureMonitors.at(-1)).toEqual(HP_DEVICE);
    expect(fake.activeMonitor).toEqual(HP_DEVICE);
  });

  describe('with the LG at 4K while viewing', () => {
    const LG_4K = { type: 'lg', width: 3840, height: 2160 };
    const TO_4K = { resolution: [3840, 2160, 165] };
    const TO_5K2K = { resolution: [5120, 2160, 165] };

    beforeEach(async () => {
      fake.lgWhileViewing = true;
      await restart();
    });

    it('puts the LG back to 5K2K as the HP becomes active', async () => {
      const viewer = await openViewer(LG_4K);
      fake.input = [];
      viewer.send(TO_HP);
      expect(await viewer.next()).toEqual(HP_SIZE);
      expect(await viewer.next()).toEqual(HP_ACTIVE);
      expect(fake.input).toEqual([
        { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
        TO_5K2K,
      ]);
      expect(fake.lg).toEqual({ x: 2560, y: 0, width: 5120, height: 2160 });
    });

    it('leaves the LG at 5K2K for a viewer that joins with the HP active', async () => {
      const first = await openViewer(LG_4K);
      first.send(TO_HP);
      expect(await first.next()).toEqual(HP_SIZE);
      first.socket.close();
      await first.closed;
      await restart();
      fake.input = [];
      const viewer = await openViewer(HP_SIZE);
      expect(await viewer.next()).toEqual(HP_ACTIVE);
      expect(fake.input).toEqual([]);
      expect(fake.lg?.width).toEqual(5120);
    });

    it('switches the LG to 4K for the viewer as the LG becomes active', async () => {
      const viewer = await openViewer(LG_4K);
      viewer.send(TO_HP);
      expect(await viewer.next()).toEqual(HP_SIZE);
      expect(await viewer.next()).toEqual(HP_ACTIVE);
      fake.input = [];
      viewer.send(TO_LG);
      expect(await viewer.next()).toEqual(LG_4K);
      expect(await viewer.next()).toEqual(LG_ACTIVE);
      expect(fake.input).toEqual([
        { displayMode: HP_DEVICE, mode: HP_PORTRAIT },
        TO_4K,
      ]);
    });
  });

  it('still sends the HP after the LG changes resolution', async () => {
    const viewer = await viewerOnHp();
    viewer.send({ type: 'lgResolution', mode: '4k' });
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(fake.input).toEqual([{ resolution: [3840, 2160, 165] }]);
    expect(fake.pictureMonitors.at(-1)).toEqual(HP_DEVICE);
  });
});

describe("the home grid's monitor switch", () => {
  // The shortcut, as the user's list has it: built in, with an icon for
  // each state.
  const LG_ICON = 'monitor-lg.png';
  const HP_ICON = 'monitor-hp.png';
  const MONITOR = {
    id: 'monitor',
    name: 'Monitor',
    kind: 'switch',
    folder: '',
    builtIn: 'monitorSwitch',
    icon: '',
    iconOn: '',
  };

  // The shortcut as the full state shows it.
  const tile = async () => {
    const state = (await (await fetch(url('/state'))).json()) as {
      shortcuts: {
        id: string;
        state: string;
        icon?: string;
        outcome?: object;
      }[];
    };
    const { id: _id, ...shown } = state.shortcuts.find(
      (each) => each.id === 'monitor',
    )!;
    return shown;
  };
  // Resolves once it shows `state`, looking at most 200 times.
  const tileBecomes = async (state: string) => {
    for (let i = 0; i < 200; i++) {
      if ((await tile()).state === state) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`the monitor switch never became ${state}`);
  };
  const tap = (doing: 'on' | 'off') =>
    send({ type: 'shortcut', shortcutId: 'monitor', do: doing });

  beforeEach(async () => {
    fs.writeFileSync(path.join(fake.folder, LG_ICON), 'the LG in front');
    fs.writeFileSync(path.join(fake.folder, HP_ICON), 'the HP in front');
    writeSettings({
      allowedPhone: PHONE,
      shortcuts: [
        {
          ...MONITOR,
          folder: fake.folder,
          icon: path.join(fake.folder, LG_ICON),
          iconOn: path.join(fake.folder, HP_ICON),
        },
      ],
    });
    await restart();
  });

  it('is off while the LG is active, and its tap makes the HP active as the picture’s does', async () => {
    expect(await tile()).toMatchObject({ name: 'Monitor', state: 'off' });
    expect((await tap('on')).status).toBe(200);
    await tileBecomes('on');
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
    ]);
    expect(fake.activeMonitor).toEqual(HP_DEVICE);
    expect(savedActiveMonitor()).toEqual(SAVED);
  });

  it('turns the HP back when turned off', async () => {
    await tap('on');
    await tileBecomes('on');
    fake.input = [];
    await tap('off');
    await tileBecomes('off');
    expect(fake.input).toEqual([{ displayMode: HP_DEVICE, mode: HP_PORTRAIT }]);
    expect(fake.activeMonitor).toBeUndefined();
    expect(savedActiveMonitor()).toBeUndefined();
  });

  it('tells the viewer, whose picture then shows the HP', async () => {
    const viewer = await openViewer();
    await tap('on');
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(fake.pictureMonitors.at(-1)).toEqual(HP_DEVICE);
  });

  it("shows on once the picture's monitor switch makes the HP active", async () => {
    await viewerOnHp();
    expect(await tile()).toMatchObject({ state: 'on' });
  });

  it('shows on once a program on this PC makes the HP active', async () => {
    await postLocally(LOCAL_TO_HP);
    expect(await tile()).toMatchObject({ state: 'on' });
  });

  it('shows the HP in front while on, the LG while off', async () => {
    const icon = async (tag?: string) =>
      (
        await fetch(url(`/shortcuts/monitor/icon${tag ? `?v=${tag}` : ''}`))
      ).text();
    const offTag = (await tile()).icon;
    expect(await icon(offTag)).toBe('the LG in front');
    await tap('on');
    await tileBecomes('on');
    const onTag = (await tile()).icon;
    expect(onTag).not.toBe(offTag);
    expect(await icon(onTag)).toBe('the HP in front');
    // Asked by its tag, each is still there (the phone read the tag just
    // before a turn).
    expect(await icon(offTag)).toBe('the LG in front');
    expect(await icon()).toBe('the HP in front');
  });

  it("says why when the HP can't become active, and stays off", async () => {
    fake.hp = undefined;
    await tap('on');
    await tileBecomes('off');
    expect(await tile()).toMatchObject({
      state: 'off',
      outcome: {
        ok: false,
        text: "Windows doesn't list the HP, so it can't be the active monitor",
      },
    });
  });
});

describe('programs on this PC', () => {
  it('hear which monitor is active', async () => {
    expect(await askLocally()).toEqual({
      status: 200,
      body: example('pc/active-monitor.json'),
    });
    await viewerOnHp();
    expect(await askLocally()).toEqual({
      status: 200,
      body: { monitor: 'hp' },
    });
  });

  it("make the HP active as the picture's monitor switch does, the viewer told", async () => {
    const viewer = await openViewer();
    expect(await postLocally(LOCAL_TO_HP)).toEqual({
      status: 200,
      body: example('pc/active-monitor-changed.json'),
    });
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(await viewer.next()).toEqual(HP_ACTIVE);
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
    ]);
    expect(fake.activeMonitor).toEqual(HP_DEVICE);
    expect(fake.pictureMonitors.at(-1)).toEqual(HP_DEVICE);
    expect(savedActiveMonitor()).toEqual(SAVED);
  });

  it('make the LG active again', async () => {
    await viewerOnHp();
    expect(await postLocally({ monitor: 'lg' })).toEqual({
      status: 200,
      body: { monitor: 'lg', changed: true },
    });
    expect(fake.input).toEqual([{ displayMode: HP_DEVICE, mode: HP_PORTRAIT }]);
    expect(savedActiveMonitor()).toBeUndefined();
  });

  it("hear why not, the viewer's notice, when Windows won't turn the HP", async () => {
    fake.displayRefused = 'Windows refused (code -1).';
    const viewer = await openViewer();
    expect(await postLocally(LOCAL_TO_HP)).toEqual({
      status: 200,
      body: example('pc/active-monitor-failed.json'),
    });
    expect(await viewer.next()).toEqual(
      notice("The HP wasn't turned to landscape: Windows refused (code -1)."),
    );
    expect(await viewer.next()).toEqual(LG_ACTIVE);
  });

  it('change nothing, with no problem, asking for the monitor active already', async () => {
    expect(await postLocally({ monitor: 'lg' })).toEqual({
      status: 200,
      body: { monitor: 'lg', changed: false },
    });
    expect(fake.input).toEqual([]);
  });

  it('are refused from a web page, which switches nothing', async () => {
    const page = { ...AS_JSON, Origin: 'http://localhost:5173' };
    expect(await postLocally(LOCAL_TO_HP, page)).toEqual({
      status: 403,
      body: example('refused.json'),
    });
    expect(
      await askLocally({ headers: { Origin: 'http://localhost:5173' } }),
    ).toEqual({ status: 403, body: example('refused.json') });
    expect(fake.input).toEqual([]);
    expect(fake.activeMonitor).toBeUndefined();
    expect(savedActiveMonitor()).toBeUndefined();
  });

  it("are refused a POST that doesn't say it's JSON, as a page's form sends", async () => {
    expect(
      await postLocally(LOCAL_TO_HP, { 'Content-Type': 'text/plain' }),
    ).toEqual({ status: 403, body: example('refused.json') });
    expect(fake.input).toEqual([]);
  });

  it("answer 400 to a monitor Iris doesn't know", async () => {
    expect(await postLocally({ monitor: 'dell' })).toEqual({
      status: 400,
      body: example('bad-request.json'),
    });
  });

  it("get nothing else from their listener, not the phone's routes", async () => {
    const response = await fetch(await localUrl('/state'));
    expect(response.status).toBe(404);
  });

  it("aren't served on the phone's listener, which still refuses any other device", async () => {
    fake.caller = LAPTOP;
    const refused = await fetch(url('/pc/active-monitor'), {
      method: 'POST',
      headers: AS_JSON,
      body: JSON.stringify(LOCAL_TO_HP),
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual(example('refused.json'));
    fake.caller = PHONE;
    expect((await fetch(url('/pc/active-monitor'))).status).toBe(404);
    expect(fake.input).toEqual([]);
  });

  it('are answered while Tailscale is down', async () => {
    await restartWithoutTailscale();
    expect(await askLocally()).toEqual({
      status: 200,
      body: example('pc/active-monitor.json'),
    });
  });

  it('are no longer answered once the PC app quits', async () => {
    const before = await localUrl('/pc/active-monitor');
    await restart();
    await expect(fetch(before)).rejects.toThrow();
  });
});
