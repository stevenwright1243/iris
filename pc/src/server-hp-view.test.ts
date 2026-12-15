// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are HP view (`picture-set-hp-view.json`, its button on the phone): the
// HP turned to landscape, the app in front on the LG moved onto it full
// screen, and the picture and taps on the HP; and all of it undone. The
// fake Windows port only records what it's asked to do (test-server.ts).
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  example,
  fake,
  HP_DEVICE,
  HP_PORTRAIT,
  inputRecords,
  openPicture,
  PHONE,
  pictureRecords,
  restart,
  useServerHarness,
  VLC_WINDOW,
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

const ON = example('picture-set-hp-view.json');
const OFF = { type: 'setHpView', on: false };
const IS_ON = example('picture-hp-view.json');
const IS_OFF = { type: 'hpView', on: false };
const LG_SIZE = example('picture-lg.json');
const HP_SIZE = { type: 'lg', width: 2560, height: 1440 };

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

const savedHpView = () =>
  (
    JSON.parse(
      fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
    ) as { hpView?: unknown }
  ).hpView;

// HP view as saved while it's on.
const SAVED = {
  on: true,
  device: HP_DEVICE,
  mode: HP_PORTRAIT,
  app: VLC_WINDOW,
};

// Opens a viewer and turns HP view on, reading past what that sends.
const viewerInHpView = async () => {
  const viewer = await openViewer();
  viewer.send(ON);
  expect(await viewer.next()).toEqual(HP_SIZE);
  expect(await viewer.next()).toEqual(IS_ON);
  fake.input = [];
  return viewer;
};

describe('HP view going on', () => {
  it('turns the HP to landscape, moves the app in front on the LG onto it, and shows the HP', async () => {
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(await viewer.next()).toEqual(IS_ON);
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
      { toMonitor: HP_DEVICE, hwnd: VLC_WINDOW.hwnd },
    ]);
    expect(await pictureRecords(3)).toEqual(['start', 'stop', 'start']);
    expect(fake.pictureMonitors).toEqual([undefined, HP_DEVICE]);
  });

  it('saves HP view, with the HP as it was, before turning the HP', async () => {
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(fake.savedAtDisplayChange).toEqual([SAVED]);
    expect(savedHpView()).toEqual(SAVED);
  });

  it('leaves a landscape HP as it is', async () => {
    fake.hp = { device: HP_DEVICE, mode: HP_LANDSCAPE };
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(fake.input).toEqual([
      { toMonitor: HP_DEVICE, hwnd: VLC_WINDOW.hwnd },
    ]);
  });

  it('clicks on the HP where the viewer taps', async () => {
    const viewer = await viewerInHpView();
    viewer.send({ type: 'click', x: 0.5, y: 0.5, button: 'left' });
    expect(await inputRecords(1)).toEqual([
      { click: 'left', x: 1280, y: 1080 },
    ]);
  });

  it('says so when the app went over but not full screen', async () => {
    fake.toMonitorOutcome = 'noFullScreen';
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(notice("vlc didn't go full screen"));
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(await viewer.next()).toEqual(IS_ON);
  });

  it('changes nothing when asked again', async () => {
    const viewer = await viewerInHpView();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(IS_ON);
    expect(fake.input).toEqual([]);
  });
});

describe("HP view that can't go on", () => {
  it('says so when no app is in front on the LG, and changes nothing', async () => {
    fake.lgFront = undefined;
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(
      notice('No app is in front on the LG to move to the HP'),
    );
    expect(await viewer.next()).toEqual(IS_OFF);
    expect(fake.input).toEqual([]);
    expect(savedHpView()).toBeUndefined();
  });

  it("says why when Windows won't turn the HP, and leaves the app", async () => {
    fake.displayRefused = 'Windows refused (code -1).';
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(
      notice("The HP wasn't turned to landscape: Windows refused (code -1)."),
    );
    expect(await viewer.next()).toEqual(IS_OFF);
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
    ]);
    expect(savedHpView()).toBeUndefined();
    expect(fake.pictureMonitors).toEqual([undefined]);
  });

  it("turns the HP back when the app can't be moved", async () => {
    fake.toMonitorOutcome = 'admin';
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(
      notice("vlc runs as admin, so Windows won't let it be moved"),
    );
    expect(await viewer.next()).toEqual(IS_OFF);
    expect(fake.input).toEqual([
      { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
      { toMonitor: HP_DEVICE, hwnd: VLC_WINDOW.hwnd },
      { displayMode: HP_DEVICE, mode: HP_PORTRAIT },
    ]);
    expect(savedHpView()).toBeUndefined();
  });

  it('says so when the PC has no HP', async () => {
    fake.hp = undefined;
    const viewer = await openViewer();
    viewer.send(ON);
    expect(await viewer.next()).toEqual(
      notice("Windows doesn't list the HP, so HP view can't start"),
    );
    expect(await viewer.next()).toEqual(IS_OFF);
  });
});

describe('HP view going off', () => {
  it('maximizes on the LG an app that is no quadrant’s, turns the HP back, and shows the LG', async () => {
    const viewer = await viewerInHpView();
    viewer.send(OFF);
    expect(await viewer.next()).toEqual(LG_SIZE);
    expect(await viewer.next()).toEqual(IS_OFF);
    expect(fake.input).toEqual([
      { backToLg: 'whole', hwnd: VLC_WINDOW.hwnd },
      { displayMode: HP_DEVICE, mode: HP_PORTRAIT },
    ]);
    expect(fake.pictureMonitors).toEqual([undefined, HP_DEVICE, undefined]);
    expect(savedHpView()).toBeUndefined();
  });

  it('puts a quadrant’s app back in its quadrant', async () => {
    writeSettings({
      allowedPhone: PHONE,
      quadrantApps: {
        topLeft: null,
        topRight: null,
        bottomLeft: null,
        bottomRight: { name: 'vlc', exe: VLC_WINDOW.exe },
      },
    });
    await restart();
    const viewer = await viewerInHpView();
    viewer.send(OFF);
    expect(await viewer.next()).toEqual(LG_SIZE);
    expect(fake.input).toEqual([
      { backToLg: 'bottomRight', hwnd: VLC_WINDOW.hwnd },
      { displayMode: HP_DEVICE, mode: HP_PORTRAIT },
    ]);
  });

  it("stays on, saying why, when Windows won't turn the HP back", async () => {
    const viewer = await viewerInHpView();
    fake.displayRefused = 'Windows refused (code -1).';
    viewer.send(OFF);
    expect(await viewer.next()).toEqual(
      notice(
        "The HP wasn't turned back: Windows refused (code -1). Tap HP view again to try again.",
      ),
    );
    expect(await viewer.next()).toEqual(IS_ON);
    expect(savedHpView()).toEqual(SAVED);
  });

  it('ends HP view first when a quadrant button is tapped', async () => {
    writeSettings({
      allowedPhone: PHONE,
      quadrantApps: {
        topLeft: null,
        topRight: null,
        bottomLeft: null,
        bottomRight: { name: 'vlc', exe: VLC_WINDOW.exe },
      },
    });
    await restart();
    fake.programs = [
      { exe: VLC_WINDOW.exe, name: 'vlc', title: 'VLC media player' },
    ];
    const viewer = await viewerInHpView();
    viewer.send({ type: 'quadrantApp', quadrant: 'bottomRight' });
    expect(await viewer.next()).toEqual(LG_SIZE);
    expect(await viewer.next()).toEqual(IS_OFF);
    expect(await inputRecords(3)).toEqual([
      { backToLg: 'bottomRight', hwnd: VLC_WINDOW.hwnd },
      { displayMode: HP_DEVICE, mode: HP_PORTRAIT },
      { place: 'bottomRight', exe: VLC_WINDOW.exe },
    ]);
  });
});

describe('HP view kept', () => {
  it('shows the HP to a viewer that joins later, even after the PC app restarts', async () => {
    const first = await viewerInHpView();
    first.socket.close();
    await restart();
    const viewer = await openViewer(HP_SIZE);
    expect(await viewer.next()).toEqual(IS_ON);
    expect(fake.pictureMonitors.at(-1)).toEqual(HP_DEVICE);
  });

  describe('with the LG at 4K while viewing', () => {
    const LG_4K = { type: 'lg', width: 3840, height: 2160 };
    const TO_4K = { resolution: [3840, 2160, 165] };
    const TO_5K2K = { resolution: [5120, 2160, 165] };

    beforeEach(async () => {
      fake.lgWhileViewing = true;
      await restart();
    });

    it('puts the LG back to 5K2K as HP view goes on', async () => {
      const viewer = await openViewer(LG_4K);
      fake.input = [];
      viewer.send(ON);
      expect(await viewer.next()).toEqual(HP_SIZE);
      expect(await viewer.next()).toEqual(IS_ON);
      expect(fake.input).toEqual([
        { displayMode: HP_DEVICE, mode: HP_LANDSCAPE },
        { toMonitor: HP_DEVICE, hwnd: VLC_WINDOW.hwnd },
        TO_5K2K,
      ]);
      expect(fake.lg).toEqual({ x: 2560, y: 0, width: 5120, height: 2160 });
    });

    it('leaves the LG at 5K2K for a viewer that joins in HP view', async () => {
      const first = await openViewer(LG_4K);
      first.send(ON);
      expect(await first.next()).toEqual(HP_SIZE);
      first.socket.close();
      await first.closed;
      await restart();
      fake.input = [];
      const viewer = await openViewer(HP_SIZE);
      expect(await viewer.next()).toEqual(IS_ON);
      expect(fake.input).toEqual([]);
      expect(fake.lg?.width).toEqual(5120);
    });

    it('switches the LG to 4K for the viewer as HP view goes off', async () => {
      const viewer = await openViewer(LG_4K);
      viewer.send(ON);
      expect(await viewer.next()).toEqual(HP_SIZE);
      expect(await viewer.next()).toEqual(IS_ON);
      fake.input = [];
      viewer.send(OFF);
      expect(await viewer.next()).toEqual(LG_4K);
      expect(await viewer.next()).toEqual(IS_OFF);
      expect(fake.input).toEqual([
        { backToLg: 'whole', hwnd: VLC_WINDOW.hwnd },
        { displayMode: HP_DEVICE, mode: HP_PORTRAIT },
        TO_4K,
      ]);
    });
  });

  it('still sends the HP after the LG changes resolution', async () => {
    const viewer = await viewerInHpView();
    viewer.send({ type: 'lgResolution', mode: '4k' });
    expect(await viewer.next()).toEqual(HP_SIZE);
    expect(fake.input).toEqual([{ resolution: [3840, 2160, 165] }]);
    expect(fake.pictureMonitors.at(-1)).toEqual(HP_DEVICE);
  });
});
