// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the picture's WebSocket (`/picture`): its one viewer, and the
// messages it passes between the viewer and the picture sender (a fake that
// only records; the real one captures the LG). The setup is in
// test-server.ts.
import { describe, expect, it } from 'vitest';
import type { PictureFromPc } from './contract';
import {
  example,
  fake,
  LAPTOP,
  openPicture,
  pictureRecords,
  restart,
  useServerHarness,
} from './test-server';

useServerHarness();

// Opens the picture's WebSocket, which these tests expect to be let in.
const openViewer = async () => {
  const opened = await openPicture();
  if (opened.status !== 'open') {
    throw new Error(`the picture's WebSocket was refused (${opened.status})`);
  }
  return opened;
};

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

  it("passes the viewer's answer, candidates and views to the sender", async () => {
    const viewer = await openViewer();
    const sent = [
      'picture-answer.json',
      'picture-candidate.json',
      'picture-view.json',
    ];
    for (const name of sent) {
      viewer.socket.send(JSON.stringify(example(name)));
    }
    expect(await pictureRecords(4)).toEqual([
      'start',
      ...sent.map((name) => example(name)),
    ]);
  });

  it("passes on nothing it can't read", async () => {
    const viewer = await openViewer();
    for (const text of [
      'not JSON',
      '"a string"',
      JSON.stringify({ type: 'view', view: 'q9' }),
      JSON.stringify({ type: 'answer' }),
      JSON.stringify({ type: 'candidate', candidate: 'c', sdpMLineIndex: 0.5 }),
      JSON.stringify({ type: 'offer', sdp: 'v=0' }),
    ]) {
      viewer.socket.send(text);
    }
    // Then one it can, which arrives after them.
    viewer.socket.send(JSON.stringify(example('picture-view.json')));
    expect(await pictureRecords(2)).toEqual([
      'start',
      example('picture-view.json'),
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

  it('stops the picture sender when the PC app quits', async () => {
    await openViewer();
    await pictureRecords(1);
    await restart();
    expect(await pictureRecords(2)).toEqual(['start', 'stop']);
  });
});
