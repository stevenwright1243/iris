// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests cover the Resources row's list of the heaviest apps on the PC (the
// user's ask, 2026-12-05) and its Close app: closed normally first, by
// force when asked again. The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
  aProcess,
  example,
  fake,
  openLive,
  polls,
  restart,
  send,
  url,
  useServerHarness,
} from './test-server';

useServerHarness();

// The resources are read only with a stack file and a phone connected: a
// stack with one engine (not running), and a phone.
const watch = async () => {
  fs.writeFileSync(
    path.join(fake.folder, 'stack.json'),
    JSON.stringify({
      version: 1,
      hosts: [],
      engines: [
        {
          id: 'comfyui',
          name: 'ComfyUI',
          folder: 'C:\\Iris-test\\comfyui',
          start: 'start-comfyui',
          device: 'gpu',
        },
      ],
      frontEnds: [],
    }),
  );
  await restart();
  return openLive();
};

// The heavy apps as the full state lists them now, once they've been read.
const appsNow = async () => {
  for (let i = 0; i < 200; i++) {
    await polls();
    const state = (await (await fetch(url('/state'))).json()) as {
      resources?: { apps?: object[] };
    };
    if (state.resources?.apps) return state.resources.apps;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the resources were never read');
};

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
// The app the contract's examples close.
const CHROME_ID = (example('close-app.json') as { app: string }).app;

it('lists the apps holding the most, one line for each program', async () => {
  const chrome = aProcess({ path: CHROME, memoryMiB: 700 });
  const chromeTab = aProcess({ path: CHROME, memoryMiB: 600 });
  const game = aProcess({
    path: 'C:\\Games\\Witcher\\witcher3.exe',
    memoryMiB: 900,
  });
  // Under both limits; part of Windows; one Windows names no program for;
  // and one said to hold more GPU memory than the card has.
  const small = aProcess({ path: 'C:\\Tools\\tiny.exe', memoryMiB: 200 });
  const dwm = aProcess({
    path: 'C:\\Windows\\System32\\dwm.exe',
    memoryMiB: 2000,
  });
  const system = aProcess({ memoryMiB: 5000 });
  const odd = aProcess({ path: 'C:\\Odd\\odd.exe', memoryMiB: 100 });
  fake.processes.push(chrome, chromeTab, game, small, dwm, system, odd);
  fake.gpuByProcess = new Map([
    [chrome.id, 300],
    [game.id, 6000],
    [small.id, 100],
    [dwm.id, 70_591],
    [odd.id, 99_999],
  ]);
  const live = await watch();
  // The game by its GPU memory (over 500 MB), Chrome by its RAM in all
  // (over 1 GB), the heavier first.
  expect(await appsNow()).toEqual([
    {
      id: 'c:\\games\\witcher\\witcher3.exe',
      name: 'witcher3',
      ramMiB: 900,
      gpuMiB: 6000,
    },
    { id: CHROME_ID, name: 'chrome', ramMiB: 1300, gpuMiB: 300 },
  ]);
  if (live.status === 'open') live.socket.close();
});

it("closes an app's windows when asked, and ends it when asked by force", async () => {
  const chrome = aProcess({ path: CHROME, memoryMiB: 700 });
  const chromeTab = aProcess({ path: CHROME, memoryMiB: 600 });
  const other = aProcess({ path: 'C:\\Tools\\tiny.exe', memoryMiB: 200 });
  fake.processes.push(chrome, chromeTab, other);
  // Chrome's window ignores being asked to close.
  fake.windowed.set(chrome.id, 'ignores');
  await polls();
  expect((await send(example('close-app.json'))).status).toBe(200);
  expect(fake.closeRequests).toEqual([[chrome.id, chromeTab.id]]);
  expect(fake.kills).toEqual([]);
  // Asked again, by force: both its processes are ended, and nothing else.
  expect((await send(example('close-app-by-force.json'))).status).toBe(200);
  expect(fake.kills).toEqual([[chrome.id, chromeTab.id]]);
  expect(fake.processes).toContain(other);
  expect(fake.processes).not.toContain(chrome);
});

it('says so when an app has no window to ask, or has gone', async () => {
  const chrome = aProcess({ path: CHROME, memoryMiB: 1300 });
  fake.processes.push(chrome);
  await polls();
  // No window: nothing to ask to close.
  expect((await send(example('close-app.json'))).body).toMatchObject({
    type: 'error',
    message:
      'chrome has no window to ask to close. Press Force close to end it.',
  });
  expect(fake.kills).toEqual([]);
  // Gone meanwhile.
  fake.processes = fake.processes.filter((each) => each !== chrome);
  expect((await send(example('close-app-by-force.json'))).body).toMatchObject({
    type: 'error',
    message: "That app isn't running any more.",
  });
});

it('never closes a part of Windows', async () => {
  const dwm = aProcess({
    path: 'C:\\Windows\\System32\\dwm.exe',
    memoryMiB: 2000,
  });
  fake.processes.push(dwm);
  fake.windowed.set(dwm.id, 'closes');
  await polls();
  const asked = await send({
    type: 'closeApp',
    app: 'c:\\windows\\system32\\dwm.exe',
    force: true,
  });
  expect(asked.body).toMatchObject({ type: 'error' });
  expect(fake.kills).toEqual([]);
  expect(fake.closeRequests).toEqual([]);
  expect(fake.processes).toContain(dwm);
});
