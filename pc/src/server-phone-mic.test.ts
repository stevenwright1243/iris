// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the zoom pad's mic button (`picture-mic.json`): Windows' devices
// switched for the phone's mic (a fake that records each switch; the real
// one runs tools/voice/voice-mic.ps1), and back when the mic goes off, when
// the viewer leaves, and when the server starts. The setup is in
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

  it("switches Windows to the phone's mic, and back", async () => {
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

  it('switches back when the viewer leaves with the mic on', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    await micSwitches(2);
    viewer.socket.close();
    expect(await micSwitches(3)).toEqual([false, true, false]);
  });

  it('switches back when the server closes with the mic on', async () => {
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    await micSwitches(2);
    await restart();
    // Back on closing, then again as the new server starts.
    expect(await micSwitches(4)).toEqual([false, true, false, false]);
  });

  it("tells the viewer when Windows' mic can't be switched", async () => {
    fake.micProblem = "Steam's virtual mic isn't on this PC.";
    const viewer = await openViewer();
    viewer.socket.send(JSON.stringify(MIC_ON));
    expect(await viewer.next()).toEqual({
      type: 'notice',
      message: "Steam's virtual mic isn't on this PC.",
    });
  });
});
