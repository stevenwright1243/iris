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
    {
      id: CHROME_ID,
      name: 'chrome',
      ramMiB: 1300,
      gpuMiB: 300,
      oneTab: true,
    },
  ]);
  if (live.status === 'open') live.socket.close();
});

it("sends Chrome's tabs to OneTab, or says why not", async () => {
  expect((await send(example('one-tab.json'))).status).toBe(200);
  expect(fake.input).toEqual([{ oneTab: true }]);
  fake.oneTab = 'noShortcut';
  expect((await send(example('one-tab.json'))).body).toMatchObject({
    type: 'error',
    code: 'badCommand',
    message:
      'Chrome has no shortcut for OneTab\'s "Send all tabs from all windows". Set one at chrome://extensions/shortcuts.',
  });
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

// Microsoft's web view, which other apps draw their windows with: its
// processes run from one program of Microsoft's, whoever they belong to.
const WEB_VIEW =
  'C:\\Program Files (x86)\\Microsoft\\EdgeWebView\\Application\\msedgewebview2.exe';

it('counts an app’s web view processes as the app’s own', async () => {
  // Bambu Studio with a web view, which has one of its own below it.
  const bambu = aProcess({
    path: 'C:\\Program Files\\Bambu Studio\\bambu-studio.exe',
    memoryMiB: 600,
  });
  const view = aProcess({
    path: WEB_VIEW,
    parentId: bambu.id,
    memoryMiB: 500,
  });
  const below = aProcess({ path: WEB_VIEW, parentId: view.id, memoryMiB: 400 });
  // Windows Search's: hidden with it, as a part of Windows.
  const search = aProcess({
    path: 'C:\\Windows\\SystemApps\\Search\\SearchHost.exe',
    memoryMiB: 300,
  });
  const searchView = aProcess({
    path: WEB_VIEW,
    parentId: search.id,
    memoryMiB: 2000,
  });
  // One whose app has gone: listed on its own, so it can still be closed.
  const orphan = aProcess({
    path: WEB_VIEW,
    parentId: 999_999,
    memoryMiB: 1200,
  });
  fake.processes.push(bambu, view, below, search, searchView, orphan);
  fake.gpuByProcess = new Map([[view.id, 700]]);
  const live = await watch();
  expect(await appsNow()).toEqual([
    {
      id: 'c:\\program files\\bambu studio\\bambu-studio.exe',
      name: 'bambu-studio',
      ramMiB: 1500,
      gpuMiB: 700,
    },
    { id: WEB_VIEW.toLowerCase(), name: 'msedgewebview2', ramMiB: 1200 },
  ]);
  // Closing Bambu Studio by force ends its web views with it, and no
  // other app's.
  await send({
    type: 'closeApp',
    app: 'c:\\program files\\bambu studio\\bambu-studio.exe',
    force: true,
  });
  expect(fake.kills).toEqual([[bambu.id, view.id, below.id]]);
  expect(fake.processes).toContain(searchView);
  expect(fake.processes).toContain(orphan);
  if (live.status === 'open') live.socket.close();
});
