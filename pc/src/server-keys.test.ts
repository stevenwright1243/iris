// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the Picture page's keys bar, on `/picture`: the extended keys,
// the shortcuts, and the sticky modifiers around keys and clicks. The fake
// Windows port records the key presses it's asked to send (test-server.ts).
import { describe, expect, it } from 'vitest';
import {
  example,
  fake,
  inputRecords,
  openPicture,
  useServerHarness,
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

// A key going down and up, as keys.ts gives them.
const down = (code: number, extended = false) => ({
  code,
  up: false,
  extended,
});
const up = (code: number, extended = false) => ({ code, up: true, extended });
const SHIFT = 0x10;
const CTRL = 0x11;

const modifiers = (states: object) => ({
  type: 'modifiers',
  shift: 'off',
  ctrl: 'off',
  alt: 'off',
  win: 'off',
  ...states,
});

describe('the keys bar', () => {
  it('presses an extended key, with its extended flag', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'key', key: 'pageDown', times: 2 });
    expect(await inputRecords(1)).toEqual([
      {
        keys: [
          down(0x22, true),
          up(0x22, true),
          down(0x22, true),
          up(0x22, true),
        ],
      },
    ]);
  });

  it('presses a shortcut', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-shortcut.json'));
    expect(await inputRecords(1)).toEqual([
      { keys: [down(CTRL), down(0x43), up(0x43), up(CTRL)] },
    ]);
  });

  it("shows the LG's desktop, and closes File Explorer saying how many", async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'shortcut', shortcut: 'showLgDesktop' });
    viewer.send({ type: 'shortcut', shortcut: 'closeExplorer' });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: 'Closing 2 File Explorer windows',
    });
    expect(fake.input).toEqual([{ desktop: true }, { closeExplorer: true }]);
  });
});

describe('the media buttons', () => {
  it('send play/pause and the volume to the app in focus, saying its level', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'shortcut', shortcut: 'playPause' });
    viewer.send({ type: 'key', key: 'volumeUp', times: 1 });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: 'chrome up',
    });
    viewer.send({ type: 'key', key: 'volumeDown', times: 2 });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: 'chrome down',
    });
    viewer.send({ type: 'key', key: 'volumeMute', times: 1 });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: 'chrome mute',
    });
    expect(fake.input).toEqual([
      { playPause: true },
      { appVolume: 'up' },
      { appVolume: 'down' },
      { appVolume: 'down' },
      { appVolume: 'mute' },
    ]);
  });

  it('say when the app in focus has nothing to play or pause', async () => {
    fake.playPauseNotice = 'notepad has nothing to play or pause';
    const viewer = await openViewer();
    viewer.send({ type: 'shortcut', shortcut: 'playPause' });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: 'notepad has nothing to play or pause',
    });
  });

  it('skip back, forward, to the start, to the next video and past the intro in the app in focus, in turn', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'shortcut', shortcut: 'back5' });
    viewer.send({ type: 'shortcut', shortcut: 'forward5' });
    viewer.send({ type: 'shortcut', shortcut: 'restart' });
    viewer.send({ type: 'shortcut', shortcut: 'nextMedia' });
    viewer.send({ type: 'shortcut', shortcut: 'skipIntro' });
    expect(await inputRecords(5)).toEqual([
      { skip: 'back5' },
      { skip: 'forward5' },
      { skip: 'restart' },
      { skip: 'nextMedia' },
      { skip: 'skipIntro' },
    ]);
  });

  it("say when there's no intro to skip", async () => {
    fake.skipNotice = "Crunchyroll isn't offering to skip right now";
    const viewer = await openViewer();
    viewer.send({ type: 'shortcut', shortcut: 'skipIntro' });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: "Crunchyroll isn't offering to skip right now",
    });
  });

  it("say when VLC isn't answering a skip button", async () => {
    fake.skipNotice = "VLC isn't answering (its remote control may be off)";
    const viewer = await openViewer();
    viewer.send({ type: 'shortcut', shortcut: 'restart' });
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: "VLC isn't answering (its remote control may be off)",
    });
  });

  it('focus the front app on the LG for the whole-LG button', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-focus-lg-front.json'));
    expect(await inputRecords(1)).toEqual([{ focusLgFront: true }]);
  });
});

describe("the zoom pad's middle button", () => {
  it('learns where the window in focus is on the LG, or that none is', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askFocusedWindow' });
    expect(await viewer.next()).toEqual({
      type: 'focusedWindow',
      middle: null,
    });
    // Three quarters across and a quarter down the 5120 x 2160 LG at 2560.
    fake.focusedMiddle = { x: 6400, y: 540 };
    viewer.send({ type: 'askFocusedWindow' });
    expect(await viewer.next()).toEqual(example('picture-focused-window.json'));
    // On the other monitor: none on the LG.
    fake.focusedMiddle = { x: 1000, y: 540 };
    viewer.send({ type: 'askFocusedWindow' });
    expect(await viewer.next()).toEqual({
      type: 'focusedWindow',
      middle: null,
    });
  });
});

describe('a phone app just opened', () => {
  it('learns whether the front app on the LG is full screen', async () => {
    const viewer = await openViewer();
    fake.lgFrontFullScreen = true;
    viewer.send({ type: 'askLgFullScreen' });
    expect(await viewer.next()).toEqual(example('picture-lg-full-screen.json'));
  });

  it('hears of one that goes full screen a moment later', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askLgFullScreen' });
    setTimeout(() => (fake.lgFrontFullScreen = true), 30);
    expect(await viewer.next()).toEqual(example('picture-lg-full-screen.json'));
  });

  it('hears that none is', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askLgFullScreen' });
    expect(await viewer.next()).toEqual({
      type: 'lgFullScreen',
      fullScreen: false,
    });
  });
});

describe("the click-mode button's held keys", () => {
  it('hold Shift down until let go, telling the viewer', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'holdModifier', modifier: 'shift', held: true });
    expect(await viewer.next()).toEqual(modifiers({ shift: 'locked' }));
    viewer.send(example('picture-click.json'));
    viewer.send({ type: 'holdModifier', modifier: 'shift', held: false });
    expect(await viewer.next()).toEqual(modifiers({}));
    const [hold, click, letGo] = await inputRecords(3);
    expect(hold).toEqual({ keys: [down(SHIFT)] });
    expect(click).toHaveProperty('click', 'left');
    expect(letGo).toEqual({ keys: [up(SHIFT)] });
  });
});

describe('hover mode turned off', () => {
  it('lets the cursor linger, then parks it whatever happens meanwhile', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'parkCursor' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Not parked yet: it lingers.
    expect(fake.input).toEqual([]);
    viewer.send(example('picture-hover.json'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.input).toEqual([
      { move: true, x: 3840, y: 1620 },
      { park: true },
    ]);
  });
});

describe('hover mode', () => {
  it('moves the cursor without clicking, and parks it on the other monitor when off', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-hover.json'));
    viewer.send({ type: 'parkCursor' });
    // A quarter across and three quarters down the 5120 x 2160 LG at 2560.
    expect(await inputRecords(2)).toEqual([
      { move: true, x: 3840, y: 1620 },
      { park: true },
    ]);
  });
});

describe('the sticky modifiers', () => {
  it('turn on once, go around the next key, then off, telling the viewer', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-modifier.json'));
    expect(await viewer.next()).toEqual(example('picture-modifiers.json'));
    viewer.send({ type: 'key', key: 'end', times: 1 });
    expect(await viewer.next()).toEqual(modifiers({}));
    expect(await inputRecords(1)).toEqual([
      {
        keys: [down(SHIFT), down(0x23, true), up(0x23, true), up(SHIFT)],
      },
    ]);
  });

  it('go around Enter from the typing row too', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'modifier', modifier: 'ctrl' });
    viewer.send({ type: 'key', key: 'enter', times: 1 });
    expect(await inputRecords(1)).toEqual([
      { keys: [down(CTRL), down(0x0d), up(0x0d), up(CTRL)] },
    ]);
  });

  it('go around a click, and a shortcut leaves out its own', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'modifier', modifier: 'shift' });
    viewer.send(example('picture-click.json'));
    viewer.send({ type: 'modifier', modifier: 'ctrl' });
    viewer.send({ type: 'shortcut', shortcut: 'paste' });
    const [before, click, after, paste] = await inputRecords(4);
    expect(before).toEqual({ keys: [down(SHIFT)] });
    expect(click).toHaveProperty('click', 'left');
    expect(after).toEqual({ keys: [up(SHIFT)] });
    expect(paste).toEqual({
      keys: [down(CTRL), down(0x56), up(0x56), up(CTRL)],
    });
  });

  it('lock with a quick second tap, held until tapped off', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'modifier', modifier: 'shift' });
    viewer.send({ type: 'modifier', modifier: 'shift' });
    await viewer.next();
    expect(await viewer.next()).toEqual(modifiers({ shift: 'locked' }));
    viewer.send({ type: 'key', key: 'tab', times: 1 });
    viewer.send({ type: 'modifier', modifier: 'shift' });
    expect(await viewer.next()).toEqual(modifiers({}));
    expect(await inputRecords(3)).toEqual([
      { keys: [down(SHIFT)] },
      { keys: [down(0x09), up(0x09)] },
      { keys: [up(SHIFT)] },
    ]);
  });

  it('are let go when the viewer leaves', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'modifier', modifier: 'ctrl' });
    viewer.send({ type: 'modifier', modifier: 'ctrl' });
    await inputRecords(1);
    viewer.socket.close();
    expect(await inputRecords(2)).toEqual([
      { keys: [down(CTRL)] },
      { keys: [up(CTRL)] },
    ]);
  });
});
