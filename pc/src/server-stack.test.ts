// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests cover the AI stack file (`C:\AI\ai-stack\stack.json` on the PC; here
// one in the test's data folder): its engines and apps become shortcuts. The
// setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
  aProcess,
  example,
  fake,
  fakeEngine,
  PHONE,
  polls,
  PROJECTS,
  restart,
  send,
  settingsWindow,
  shortcutsIn,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

// One shortcut as the full state shows it (undefined if it isn't there),
// once Iris core has looked again.
const shortcutNow = async (id: string) => {
  await polls();
  const response = await fetch(url('/state'));
  const state = (await response.json()) as {
    shortcuts: { id: string; name: string; state: string }[];
  };
  const found = state.shortcuts.find((each) => each.id === id);
  if (!found) return undefined;
  const { id: _id, ...shown } = found;
  return shown;
};

// Resolves once `check` says yes, trying at most 200 times.
const waitFor = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('never happened');
};

// The shortcuts' ids, in the full state's order.
const shortcutIds = async () => {
  await polls();
  const response = await fetch(url('/state'));
  const state = (await response.json()) as { shortcuts: { id: string }[] };
  return state.shortcuts.map(({ id }) => id);
};

// An engine in the stack file, as the real one lists llama.cpp CPU (a path
// no PC has, so nothing real runs).
const LLAMA = {
  id: 'llama-cpu',
  name: 'llama.cpp CPU',
  job: 'The always-available agent model.',
  host: 'hyte',
  folder: 'C:\\Iris-test\\llama.cpp-cpu',
  start: 'start-llama-cpu.cmd',
  port: 8291,
  url: 'http://127.0.0.1:8291',
  health: { url: 'http://127.0.0.1:8291/health' },
  running: { processes: 'C:\\Iris-test\\llama.cpp-cpu' },
  device: 'cpu',
};

// Writes the stack file into the test's data folder, with these engines
// and front ends.
const writeStack = (engines: object[], frontEnds: object[] = []) =>
  fs.writeFileSync(
    path.join(fake.folder, 'stack.json'),
    JSON.stringify({ version: 1, hosts: [], engines, frontEnds }),
  );

// Writes the settings with their usual three shortcuts, in a `list` that
// also gives places to stack entries: `{ stack: '<id>' }`. (Autopilot,
// Basalt and Dump VRAM are `own[0]`, `own[1]` and `own[2]`.)
const listShortcuts = (list: (own: object[]) => object[]) =>
  writeSettings({
    allowedPhone: PHONE,
    projects: PROJECTS,
    shortcuts: list(shortcutsIn(fake.folder)),
  });
// The usual three, then these stack entries.
const nameInList = (...ids: string[]) =>
  listShortcuts((own) => [...own, ...ids.map((stack) => ({ stack }))]);

it('shows an engine the shortcut list names, opened by its start command', async () => {
  writeStack([LLAMA]);
  nameInList('llama-cpu');
  await restart();
  expect(await shortcutNow('llama-cpu')).toEqual({
    name: 'llama.cpp CPU',
    kind: 'app',
    state: 'off',
  });
  await send({ type: 'shortcut', shortcutId: 'llama-cpu', do: 'open' });
  expect(fake.starts).toMatchObject([
    { command: 'start-llama-cpu.cmd', folder: 'C:\\Iris-test\\llama.cpp-cpu' },
  ]);
  expect(await shortcutIds()).toEqual([
    'autopilot',
    'basalt',
    'vram',
    'llama-cpu',
  ]);
});

// A front end of the stack that's an app.
const SILLYTAVERN = {
  id: 'sillytavern',
  name: 'SillyTavern',
  kind: 'app',
  folder: 'C:\\Iris-test\\SillyTavern',
  start: 'Start.bat',
  uses: ['basalt'],
};

it('shows nothing of the stack file that the shortcut list does not name', async () => {
  // An engine with the id of one of the list's own shortcuts, another
  // engine, and an app: none is named.
  writeStack(
    [
      { ...LLAMA, id: 'basalt', name: 'Basalt', start: 'start-basalt.ps1' },
      LLAMA,
    ],
    [SILLYTAVERN],
  );
  await restart();
  expect(await shortcutIds()).toEqual(['autopilot', 'basalt', 'vram']);
  // The list's own Basalt is the one shown: the stack's doesn't take its
  // place.
  await send({ type: 'shortcut', shortcutId: 'basalt', do: 'open' });
  expect(fake.starts).toMatchObject([{ command: 'open-basalt' }]);
});

it('puts each stack entry where the shortcut list names it', async () => {
  writeStack([LLAMA], [SILLYTAVERN]);
  listShortcuts(([autopilot, basalt, vram]) => [
    { stack: 'sillytavern' },
    autopilot!,
    basalt!,
    { stack: 'llama-cpu' },
    vram!,
  ]);
  await restart();
  expect(await shortcutIds()).toEqual([
    'sillytavern',
    'autopilot',
    'basalt',
    'llama-cpu',
    'vram',
  ]);
});

it("shows nothing for a name the stack file can't give a shortcut", async () => {
  writeStack(
    [{ ...LLAMA, planned: true }],
    [
      SILLYTAVERN,
      { id: 'opencode', name: 'OpenCode', kind: 'agent', uses: [] },
      { id: 'novella-app', name: 'Novella', kind: 'app', planned: true },
    ],
  );
  // Named: a planned engine, an app, an agent (no app to open), a planned
  // app, one the file hasn't at all, and the app a second time.
  nameInList(
    'llama-cpu',
    'sillytavern',
    'opencode',
    'novella-app',
    'no-such',
    'sillytavern',
  );
  await restart();
  expect(await shortcutIds()).toEqual([
    'autopilot',
    'basalt',
    'vram',
    'sillytavern',
  ]);
  // And says which, where the settings window lists what can't be used.
  expect(settingsWindow().unusableEntries()).toEqual([
    `shortcut 9 ("sillytavern") can't be used: the same id as an earlier shortcut`,
    `shortcut "llama-cpu" can't be shown: the AI stack file has no entry with that id that Iris can use`,
    `shortcut "opencode" can't be shown: the AI stack file has no entry with that id that Iris can use`,
    `shortcut "novella-app" can't be shown: the AI stack file has no entry with that id that Iris can use`,
    `shortcut "no-such" can't be shown: the AI stack file has no entry with that id that Iris can use`,
  ]);
});

it("finds an icon named by a relative path in the stack file's folder", async () => {
  fs.writeFileSync(path.join(fake.folder, 'llama.png'), 'made-up png');
  writeStack([{ ...LLAMA, icon: 'llama.png' }]);
  nameInList('llama-cpu');
  await restart();
  expect(await shortcutNow('llama-cpu')).toMatchObject({
    icon: expect.any(String),
  });
  const icon = await fetch(url('/shortcuts/llama-cpu/icon'));
  expect(await icon.text()).toBe('made-up png');
});

it('shows Starting while running until its health check answers', async () => {
  const answers: Record<string, unknown> = {};
  const at = await fakeEngine(answers);
  writeStack([{ ...LLAMA, url: at, health: { url: `${at}/health` } }]);
  nameInList('llama-cpu');
  await restart();
  fake.processes.push(
    aProcess({ path: 'C:\\Iris-test\\llama.cpp-cpu\\llama-server.exe' }),
  );
  await waitFor(
    async () => (await shortcutNow('llama-cpu'))?.state === 'starting',
  );
  // As the contract's example has it.
  const { id: _id, ...shown } = (
    example('full-state-starting.json') as { shortcuts: { id: string }[] }
  ).shortcuts[0]!;
  expect(await shortcutNow('llama-cpu')).toEqual(shown);
  answers['/health'] = { status: 'ok' };
  await waitFor(async () => (await shortcutNow('llama-cpu'))?.state === 'on');
  // Stopped and started again: Starting again until it answers.
  fake.processes = fake.processes.filter(
    ({ path: file }) => !file?.startsWith('C:\\Iris-test\\llama.cpp-cpu'),
  );
  await waitFor(async () => (await shortcutNow('llama-cpu'))?.state === 'off');
  delete answers['/health'];
  fake.processes.push(
    aProcess({ path: 'C:\\Iris-test\\llama.cpp-cpu\\llama-server.exe' }),
  );
  await waitFor(
    async () => (await shortcutNow('llama-cpu'))?.state === 'starting',
  );
});

it('follows the stack file as it changes, keeping the last whole one', async () => {
  writeStack([LLAMA]);
  nameInList('llama-cpu');
  await restart();
  expect(await shortcutNow('llama-cpu')).toBeDefined();
  writeStack([{ ...LLAMA, name: 'Qwen on the CPU' }]);
  await waitFor(
    async () => (await shortcutNow('llama-cpu'))?.name === 'Qwen on the CPU',
  );
  // Caught mid-write: what was read stays.
  fs.writeFileSync(path.join(fake.folder, 'stack.json'), '{"engines": [');
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(await shortcutNow('llama-cpu')).toMatchObject({
    name: 'Qwen on the CPU',
  });
  fs.rmSync(path.join(fake.folder, 'stack.json'));
  await waitFor(async () => (await shortcutNow('llama-cpu')) === undefined);
});
