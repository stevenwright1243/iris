// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the zoom pad's mic button (`picture-mic.json`): Discord's devices
// switched for the phone's mic (a fake that records each switch; the real
// one is phone-mic.ts), and back when the mic goes off, a while after the
// viewer leaves, and when the server starts or closes. The setup is in
// test-server.ts.
import { describe, expect, it } from 'vitest';
import {
  example,
  fake,
  openPicture,
  restart,
  useServerHarness,
} from './test-server';

useServerHarness();

// Resolves once the fake has recorded `count` switches.
const micSwitches = async (count: number) => {
  for (let i = 0; i < 200 && fake.micSwitches.length < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return fake.micSwitches;
};

// Opens the picture's WebSocket and reads the LG's size, which comes first.
const openViewer = async () => {
  const opened = await openPicture();
  if (opened.status !== 'open') {
    throw new Error(`the picture's WebSocket was refused (${opened.status})`);
  }
  expect(await opened.next()).toEqual(example('picture-lg.json'));
  return opened;
};

const MIC_ON = example('picture-mic.json');
const MIC_OFF = { type: 'mic', on: false };

describe("the zoom pad's mic button", () => {
  it('puts the devices back when the server starts, in case they were left switched', async () => {
    expect(await micSwitches(1)).toEqual([false]);
  });

  it("switches Discord to the phone's mic, and back", async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    expect(await micSwitches(2)).toEqual([false, true]);
    viewer.socket.send(JSON.stringify(MIC_OFF));
    expect(await micSwitches(3)).toEqual([false, true, false]);
  });

  it('switches only when the mic changes', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    viewer.socket.send(JSON.stringify(MIC_ON));
    expect(await micSwitches(2)).toEqual([false, true]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.micSwitches).toEqual([false, true]);
  });

  it('switches back a while after the viewer leaves with the mic on', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    await micSwitches(2);
    const left = Date.now();
    viewer.socket.close();
    expect(await micSwitches(3)).toEqual([false, true, false]);
    // The grace is 50 ms here (test-server.ts); a little early for timers.
    expect(Date.now() - left).toBeGreaterThanOrEqual(40);
  });

  it('stays switched when the viewer comes back and turns the mic on within the grace', async () => {
    fake.micGraceMs = 300;
    await restart();
    const first = await openViewer();
    first.socket.send(JSON.stringify(MIC_ON));
    await micSwitches(2);
    first.socket.close();
    const second = await openViewer();
    second.socket.send(JSON.stringify(MIC_ON));
    await new Promise((resolve) => setTimeout(resolve, 400));
    // Each restart puts the devices back as it starts: the one before this
    // test's switches.
    expect(fake.micSwitches.slice(-2)).toEqual([false, true]);
  });

  it('switches back when the server closes with the mic on', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    await micSwitches(2);
    await restart();
    // Back on closing, then again as the new server starts.
    expect(await micSwitches(4)).toEqual([false, true, false, false]);
  });

  it("tells the viewer when Discord can't be switched", async () => {
    fake.micProblem = "Steam's virtual mic isn't on this PC.";
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: "Steam's virtual mic isn't on this PC.",
    });
  });
});
