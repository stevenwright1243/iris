// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the picture's WebSocket (`/picture`): its one viewer, and the
// messages it passes between the viewer and the picture sender (a fake that
// only records; the real one captures the LG). The setup is in
// test-server.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PictureFromPc } from './contract';
import {
  example,
  fake,
  inputRecords,
  LAPTOP,
  openPicture,
  pictureRecords,
  restart,
  useServerHarness,
} from './test-server';

useServerHarness();

// Opens the picture's WebSocket, which these tests expect to be let in, and
// reads the LG's size, which comes first (the example's, 5K2K, unless
// given).
const openViewer = async (lg: unknown = example('picture-lg.json')) => {
  const opened = await openPicture();
  if (opened.status !== 'open') {
    throw new Error(`the picture's WebSocket was refused (${opened.status})`);
  }
  expect(await opened.next()).toEqual(lg);
  return opened;
};

const LG_4K = { type: 'lg', width: 3840, height: 2160 };
const TO_4K = { resolution: [3840, 2160, 165] };
const TO_5K2K = { resolution: [5120, 2160, 165] };

describe("the picture's WebSocket", () => {
  it('is refused to a device other than the phone', async () => {
    fake.caller = LAPTOP;
    await restart();
    expect(await openPicture()).toEqual({
      status: 403,
      body: example('refused.json'),
    });
    expect(fake.picture).toEqual([]);
  });

  it('starts the picture sender when the viewer joins', async () => {
    await openViewer();
    expect(await pictureRecords(1)).toEqual(['start']);
  });

  it("passes on the sender's offer, candidates, stats and failure", async () => {
    const viewer = await openViewer();
    await pictureRecords(1);
    const sent = [
      'picture-offer.json',
      'picture-candidate.json',
      'picture-sender-stats.json',
      'picture-failed.json',
    ];
    for (const name of sent) {
      fake.toViewer!(example(name) as PictureFromPc);
      expect(await viewer.next()).toEqual(example(name));
    }
  });

  it("passes the viewer's answer and candidates to the sender", async () => {
    const viewer = await openViewer();
    const sent = ['picture-answer.json', 'picture-candidate.json'];
    for (const name of sent) {
      viewer.socket.send(JSON.stringify(example(name)));
    }
    expect(await pictureRecords(3)).toEqual([
      'start',
      ...sent.map((name) => example(name)),
    ]);
  });

  it("passes on nothing it can't read", async () => {
    const viewer = await openViewer();
    for (const text of [
      'not JSON',
      '"a string"',
      // Views are the phone app's own now; older ones' are ignored.
      JSON.stringify({ type: 'view', view: 'q1' }),
      JSON.stringify({ type: 'view', x: 0, y: 0, width: 0.5, height: 0.5 }),
      JSON.stringify({ type: 'answer' }),
      JSON.stringify({ type: 'candidate', candidate: 'c', sdpMLineIndex: 0.5 }),
      JSON.stringify({ type: 'offer', sdp: 'v=0' }),
    ]) {
      viewer.socket.send(text);
    }
    // Then one it can, which arrives after them.
    viewer.socket.send(JSON.stringify(example('picture-answer.json')));
    expect(await pictureRecords(2)).toEqual([
      'start',
      example('picture-answer.json'),
    ]);
  });

  it('takes a newer viewer in place of the older, which is told to stay off', async () => {
    const older = await openViewer();
    await pictureRecords(1);
    const newer = await openViewer();
    // 4000: replaced. The phone app then doesn't reconnect on its own, or
    // two viewers would take turns forever.
    expect(await older.closed).toBe(4000);
    // Started afresh for the newer one, and the older's leaving stops
    // nothing.
    expect(await pictureRecords(2)).toEqual(['start', 'start']);
    fake.toViewer!(example('picture-offer.json') as PictureFromPc);
    expect(await newer.next()).toEqual(example('picture-offer.json'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.picture).toEqual(['start', 'start']);
  });

  it('stops the picture sender when the viewer leaves', async () => {
    const viewer = await openViewer();
    await pictureRecords(1);
    viewer.socket.close();
    expect(await pictureRecords(2)).toEqual(['start', 'stop']);
  });

  it('lets go of a viewer that drops off without closing', async () => {
    fake.viewerPingMs = 50;
    await restart();
    const viewer = await openViewer();
    // One that answers pings stays.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(fake.picture).toEqual(['start']);
    // It reads nothing more, so answers no ping.
    viewer.socket.pause();
    expect(await pictureRecords(2)).toEqual(['start', 'stop']);
    viewer.socket.terminate();
  });

  it('clicks the LG where the viewer tapped, in real pixels', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-click.json')));
    viewer.socket.send(
      JSON.stringify({ type: 'click', x: 1, y: 1, button: 'right' }),
    );
    // A quarter across and three quarters down the fake LG (5120 x 2160,
    // to the right of a 2560-wide monitor); then its very last pixel.
    expect(await inputRecords(2)).toEqual([
      { click: 'left', x: 3840, y: 1620 },
      { click: 'right', x: 7679, y: 2159 },
    ]);
    // None of it is the picture sender's.
    expect(fake.picture).toEqual(['start']);
  });

  it("types the viewer's text and presses its keys", async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-text.json')));
    viewer.socket.send(JSON.stringify(example('picture-key.json')));
    expect(await inputRecords(2)).toEqual([
      { text: 'Héllo 👋' },
      { key: 'backspace', times: 2 },
    ]);
  });

  it("types into File Explorer's search box when File Explorer has focus outside a text box", async () => {
    fake.explorerSearch = true;
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-text.json')));
    expect(await inputRecords(2)).toEqual([
      { explorerSearch: true },
      { text: 'Héllo 👋' },
    ]);
  });

  it('does each click and key in turn, never two at once', async () => {
    fake.clickMs = 100;
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-click.json')));
    viewer.socket.send(JSON.stringify(example('picture-text.json')));
    await inputRecords(1);
    // The text waits for the click that chose where it goes.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.input).toEqual([{ click: 'left', x: 3840, y: 1620 }]);
    expect(await inputRecords(2)).toEqual([
      { click: 'left', x: 3840, y: 1620 },
      { text: 'Héllo 👋' },
    ]);
  });

  it('clicks nothing while Windows lists no monitor, and still types', async () => {
    fake.lg = undefined;
    // Opened directly: with no LG, its size isn't told.
    const viewer = await openPicture();
    if (viewer.status !== 'open') {
      throw new Error('refused');
    }
    viewer.socket.send(JSON.stringify(example('picture-click.json')));
    viewer.socket.send(JSON.stringify(example('picture-text.json')));
    expect(await inputRecords(1)).toEqual([{ text: 'Héllo 👋' }]);
  });

  it('turns the wheel where the scroll buttons say', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-scroll.json')));
    expect(await inputRecords(1)).toEqual([{ scroll: -3, x: 5120, y: 1080 }]);
  });

  it('drags on the LG: presses at the start, follows, lets go at the end', async () => {
    const viewer = await openViewer();
    const drag = (stage: string, x: number, y: number) =>
      viewer.socket.send(JSON.stringify({ type: 'drag', stage, x, y }));
    viewer.socket.send(JSON.stringify(example('picture-drag.json')));
    // (Moves sent before the press are caught up with in one move.)
    await inputRecords(1);
    drag('move', 0.5, 0.5);
    // A click sent mid-drag waits for the drag to end.
    viewer.socket.send(JSON.stringify(example('picture-click.json')));
    drag('end', 0.75, 0.5);
    expect(await inputRecords(4)).toEqual([
      { press: 'left', x: 3840, y: 540 },
      { move: true, x: 5120, y: 1080 },
      { release: 'left', x: 6400, y: 1080 },
      { click: 'left', x: 3840, y: 1620 },
    ]);
  });

  it('lets go of a drag when the viewer leaves, or after it goes silent', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-drag.json')));
    await inputRecords(1);
    viewer.socket.close();
    expect(await inputRecords(2)).toEqual([
      { press: 'left', x: 3840, y: 540 },
      { release: 'left', x: 3840, y: 540 },
    ]);
    const next = await openViewer();
    next.socket.send(JSON.stringify(example('picture-drag.json')));
    // No end comes: it's let go after the (shortened) idle time.
    expect(await inputRecords(4)).toEqual([
      { press: 'left', x: 3840, y: 540 },
      { release: 'left', x: 3840, y: 540 },
      { press: 'left', x: 3840, y: 540 },
      { release: 'left', x: 3840, y: 540 },
    ]);
  });

  it("sets the LG's resolution, tells the viewer, and starts the picture afresh", async () => {
    const viewer = await openViewer();
    await pictureRecords(1);
    viewer.socket.send(JSON.stringify(example('picture-lg-resolution.json')));
    expect(await inputRecords(1)).toEqual([{ resolution: [3840, 2160, 165] }]);
    expect(await viewer.next()).toEqual({
      type: 'lg',
      width: 3840,
      height: 2160,
    });
    expect(await pictureRecords(3)).toEqual(['start', 'stop', 'start']);
    // The new sender's messages reach the viewer.
    fake.toViewer!(example('picture-offer.json') as PictureFromPc);
    expect(await viewer.next()).toEqual(example('picture-offer.json'));
  });

  it('changes nothing when the LG is at that resolution already', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify({ type: 'lgResolution', mode: '5k2k' }));
    // Then a key, which arrives after it.
    viewer.socket.send(JSON.stringify(example('picture-key.json')));
    expect(await inputRecords(1)).toEqual([{ key: 'backspace', times: 2 }]);
    expect(fake.picture).toEqual(['start']);
  });

  it("says why when Windows won't change the LG's resolution", async () => {
    fake.resolutionRefused = "the LG doesn't take that mode.";
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(example('picture-lg-resolution.json')));
    expect(await viewer.next()).toEqual(example('picture-lg-failed.json'));
    expect(fake.picture).toEqual(['start']);
  });

  describe('while there is a viewer, with the LG at 4K (the real app)', () => {
    const nothingHappensFor = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));

    beforeEach(async () => {
      fake.lgWhileViewing = true;
      await restart();
    });

    it('switches a 5K2K LG to 4K before the picture starts, and back a while after the viewer leaves', async () => {
      const viewer = await openViewer(LG_4K);
      expect(fake.input).toEqual([TO_4K]);
      expect(await pictureRecords(1)).toEqual(['start']);
      viewer.socket.close();
      expect(await inputRecords(2)).toEqual([TO_4K, TO_5K2K]);
    });

    it('leaves the LG at 4K for a viewer that comes back soon', async () => {
      const viewer = await openViewer(LG_4K);
      viewer.socket.close();
      await viewer.closed;
      await openViewer(LG_4K);
      await nothingHappensFor(300);
      expect(fake.input).toEqual([TO_4K]);
    });

    it('leaves the LG as the user set it while viewing', async () => {
      const viewer = await openViewer(LG_4K);
      viewer.socket.send(
        JSON.stringify({ type: 'lgResolution', mode: '5k2k' }),
      );
      expect(await viewer.next()).toEqual(example('picture-lg.json'));
      viewer.socket.close();
      await nothingHappensFor(300);
      expect(fake.input).toEqual([TO_4K, TO_5K2K]);
    });

    it('puts back an LG the viewer found at 4K already', async () => {
      fake.lg = { x: 2560, y: 0, width: 3840, height: 2160 };
      const viewer = await openViewer(LG_4K);
      expect(await pictureRecords(1)).toEqual(['start']);
      expect(fake.input).toEqual([]);
      viewer.socket.close();
      expect(await inputRecords(1)).toEqual([TO_5K2K]);
    });

    it('puts back an LG left at 4K by a PC app ended by force', async () => {
      fake.lg = { x: 2560, y: 0, width: 3840, height: 2160 };
      await restart();
      expect(await inputRecords(1)).toEqual([TO_5K2K]);
    });

    it('leaves an LG alone that the user sets to 4K with no viewer', async () => {
      await nothingHappensFor(300);
      fake.lg = { x: 2560, y: 0, width: 3840, height: 2160 };
      await nothingHappensFor(300);
      expect(fake.input).toEqual([]);
    });

    it('puts the LG back once it is on again', async () => {
      const viewer = await openViewer(LG_4K);
      const on = fake.lg;
      // Off: the largest monitor is the HP.
      fake.lg = { x: 0, y: 0, width: 1440, height: 2560 };
      viewer.socket.close();
      await nothingHappensFor(300);
      expect(fake.input).toEqual([TO_4K]);
      fake.lg = on;
      expect(await inputRecords(2)).toEqual([TO_4K, TO_5K2K]);
    });

    it('tries again when Windows refuses to put the LG back', async () => {
      const viewer = await openViewer(LG_4K);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      fake.resolutionRefused = "the LG doesn't take that mode.";
      viewer.socket.close();
      expect(await inputRecords(2)).toEqual([TO_4K, TO_5K2K]);
      fake.resolutionRefused = undefined;
      expect(await inputRecords(3)).toEqual([TO_4K, TO_5K2K, TO_5K2K]);
      await nothingHappensFor(300);
      expect(fake.input).toHaveLength(3);
    });

    it('leaves an LG alone that is at another size', async () => {
      fake.lg = { x: 2560, y: 0, width: 2560, height: 1440 };
      const viewer = await openViewer({
        type: 'lg',
        width: 2560,
        height: 1440,
      });
      viewer.socket.close();
      await nothingHappensFor(300);
      expect(fake.input).toEqual([]);
    });

    it("shows the 5K2K LG when Windows won't change it, and says why", async () => {
      fake.resolutionRefused = "the LG doesn't take that mode.";
      const opened = await openPicture();
      if (opened.status !== 'open') {
        throw new Error('the picture was refused');
      }
      expect(await opened.next()).toEqual(example('picture-lg-failed.json'));
      expect(await opened.next()).toEqual(example('picture-lg.json'));
      expect(await pictureRecords(1)).toEqual(['start']);
    });

    it('puts the LG back at once when the PC app quits', async () => {
      await openViewer(LG_4K);
      fake.lgWhileViewing = false;
      await restart();
      expect(fake.input).toEqual([TO_4K, TO_5K2K]);
    });
  });

  it("does none of the clicks and keys it can't read", async () => {
    const viewer = await openViewer();
    for (const message of [
      { type: 'click', x: 1.5, y: 0.5, button: 'left' },
      { type: 'click', x: 0.5, y: -0.1, button: 'left' },
      { type: 'click', x: 0.5, y: 0.5, button: 'middle' },
      { type: 'click', x: '0.5', y: 0.5, button: 'left' },
      { type: 'text', text: '' },
      { type: 'text', text: 5 },
      { type: 'key', key: 'f13', times: 1 },
      { type: 'key', key: 'page-up', times: 1 },
      { type: 'shortcut', shortcut: 'formatDisk' },
      { type: 'modifier', modifier: 'hyper' },
      { type: 'key', key: 'enter', times: 0 },
      { type: 'key', key: 'enter', times: 201 },
      { type: 'key', key: 'enter', times: 1.5 },
      { type: 'scroll', x: 0.5, y: 0.5, notches: 0 },
      { type: 'scroll', x: 0.5, y: 0.5, notches: 11 },
      { type: 'scroll', x: 0.5, y: 0.5, notches: 1.5 },
      { type: 'drag', stage: 'hold', x: 0.5, y: 0.5 },
      { type: 'drag', stage: 'start', x: 2, y: 0.5 },
      { type: 'lgResolution', mode: '8k' },
    ]) {
      viewer.socket.send(JSON.stringify(message));
    }
    // Then one it can, which arrives after them.
    viewer.socket.send(
      JSON.stringify({ type: 'key', key: 'enter', times: 200 }),
    );
    expect(await inputRecords(1)).toEqual([{ key: 'enter', times: 200 }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.input).toHaveLength(1);
  });

  it('stops the picture sender when the PC app quits', async () => {
    await openViewer();
    await pictureRecords(1);
    await restart();
    expect(await pictureRecords(2)).toEqual(['start', 'stop']);
  });
});
