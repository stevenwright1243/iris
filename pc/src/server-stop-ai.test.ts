// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests cover Stop AI (was Dump VRAM): one tap stops every AI engine in the
// stack file and says what came back. The engines are tiny web servers made
// here, answering as Basalt, llama.cpp and ComfyUI do. The setup is in
// test-server.ts.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  aProcess,
  example,
  fake,
  openLive,
  PHONE,
  polls,
  restart,
  send,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

// A made-up engine's web server: answers each path with what `answers` has
// for it now (a test changes it as the engine's state changes), else 404.
const servers: http.Server[] = [];
const engineServer = async (answers: Record<string, unknown>) => {
  const server = http.createServer((request, response) => {
    const answer = answers[request.url ?? ''];
    response.writeHead(answer === undefined ? 404 : 200, {
      'content-type': 'application/json',
    });
    response.end(JSON.stringify(answer ?? {}));
  });
  servers.push(server);
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

// An engine in the stack file, in a made-up folder, answering at `at`.
const engine = (
  id: string,
  name: string,
  at: string,
  busy: { how: string; path: string },
  fields: object = {},
) => ({
  id,
  name,
  host: 'hyte',
  folder: `C:\\Iris-test\\${id}`,
  start: `start-${id}`,
  port: Number(new URL(at).port),
  url: at,
  health: { url: `${at}/health` },
  running: { processes: `C:\\Iris-test\\${id}` },
  device: 'gpu',
  busy: { how: busy.how, url: `${at}${busy.path}` },
  ...fields,
});

// A process running under an engine's (or app's) folder.
const runningIn = (id: string) =>
  aProcess({ path: `C:\\Iris-test\\${id}\\${id}.exe` });

// The stack: Basalt (with its stop command), llama.cpp CPU and ComfyUI
// (stopped the way a project is), and SillyTavern, a front end; and the
// Stop AI shortcut.
const useStack = async (answers: {
  basalt?: Record<string, unknown>;
  llama?: Record<string, unknown>;
  comfyui?: Record<string, unknown>;
}) => {
  const basalt = await engineServer(answers.basalt ?? {});
  const llama = await engineServer(answers.llama ?? {});
  const comfyui = await engineServer(answers.comfyui ?? {});
  fs.writeFileSync(
    path.join(fake.folder, 'stack.json'),
    JSON.stringify({
      version: 1,
      hosts: [],
      engines: [
        engine(
          'basalt',
          'Basalt',
          basalt,
          { how: 'basalt-status', path: '/status' },
          { stop: 'stop-basalt' },
        ),
        engine(
          'llama-cpu',
          'llama.cpp CPU',
          llama,
          { how: 'llama-slots', path: '/slots' },
          { device: 'cpu' },
        ),
        engine('comfyui', 'ComfyUI', comfyui, {
          how: 'comfyui-queue',
          path: '/queue',
        }),
      ],
      frontEnds: [
        {
          id: 'sillytavern',
          name: 'SillyTavern',
          kind: 'app',
          folder: 'C:\\Iris-test\\sillytavern',
          start: 'Start.bat',
          uses: ['basalt'],
        },
      ],
    }),
  );
  writeSettings({
    allowedPhone: PHONE,
    shortcuts: [
      {
        id: 'stop-ai',
        name: 'Stop AI',
        kind: 'action',
        folder: fake.folder,
        builtIn: 'stopAi',
      },
    ],
  });
  await restart();
};

// The Stop AI shortcut as the full state shows it.
const stopAiNow = async () => {
  await polls();
  const state = (await (await fetch(url('/state'))).json()) as {
    shortcuts: {
      id: string;
      state: string;
      askFirst?: string;
      outcome?: { ok: boolean; text: string };
    }[];
  };
  return state.shortcuts.find(({ id }) => id === 'stop-ai')!;
};

// Resolves once `check` says yes, trying at most 200 times.
const waitFor = async (check: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('never happened');
};

const GIB = 1024;

it('stops every running engine, but no front end, and says what came back', async () => {
  await useStack({});
  const basaltProcess = runningIn('basalt');
  const llamaProcess = runningIn('llama-cpu');
  const tavernProcess = runningIn('sillytavern');
  fake.processes.push(basaltProcess, llamaProcess, tavernProcess);
  fake.memory = {
    ramUsedMiB: 80 * GIB,
    ramTotalMiB: 94 * GIB,
    gpuUsedMiB: 24 * GIB,
    gpuTotalMiB: 32 * GIB,
  };
  await polls();
  await send({ type: 'shortcut', shortcutId: 'stop-ai', do: 'run' });
  // Basalt by its own stop command; llama.cpp the way a project is stopped
  // (it has no window, so it's ended at once); ComfyUI isn't running.
  await waitFor(() => fake.starts.length === 1);
  expect(fake.starts[0]).toMatchObject({
    command: 'stop-basalt',
    folder: 'C:\\Iris-test\\basalt',
  });
  await waitFor(() => fake.kills.flat().includes(llamaProcess.id));
  expect(await stopAiNow()).toMatchObject({ state: 'busy' });
  fake.processes = fake.processes.filter((each) => each !== basaltProcess);
  fake.memory = {
    ramUsedMiB: 30 * GIB,
    ramTotalMiB: 94 * GIB,
    gpuUsedMiB: 4 * GIB,
    gpuTotalMiB: 32 * GIB,
  };
  fake.starts[0]!.exit(0);
  await waitFor(async () => (await stopAiNow()).state !== 'busy');
  expect(await stopAiNow()).toMatchObject({
    state: 'off',
    outcome: {
      ok: true,
      text: 'Stopped Basalt and llama.cpp CPU: 20.0 GB of GPU memory and 50.0 GB of RAM back.',
    },
  });
  expect(fake.kills.flat()).not.toContain(tavernProcess.id);
  expect(fake.closeRequests.flat()).not.toContain(tavernProcess.id);
});

it('says so when no engine is running', async () => {
  await useStack({});
  await send({ type: 'shortcut', shortcutId: 'stop-ai', do: 'run' });
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect(await stopAiNow()).toMatchObject({
    outcome: { ok: true, text: 'No AI engine was running.' },
  });
  expect(fake.starts).toEqual([]);
});

it('gracefully, stops each engine once it is idle', async () => {
  const answers = {
    comfyui: {
      '/queue': { queue_running: [[1, 'a-job']], queue_pending: [] } as object,
    },
    llama: { '/slots': [{ id: 0, is_processing: false }] },
  };
  await useStack(answers);
  const llamaProcess = runningIn('llama-cpu');
  const comfyProcess = runningIn('comfyui');
  fake.processes.push(llamaProcess, comfyProcess);
  await polls();
  await send(example('shortcut-when-idle.json'));
  // llama.cpp is idle: stopped at once; ComfyUI is left to finish.
  await waitFor(() => fake.kills.flat().includes(llamaProcess.id));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fake.kills.flat()).not.toContain(comfyProcess.id);
  answers.comfyui['/queue'] = { queue_running: [], queue_pending: [] };
  await waitFor(() => fake.kills.flat().includes(comfyProcess.id));
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: true,
    text: expect.stringMatching(/^Stopped llama\.cpp CPU and ComfyUI: /),
  });
});

it('gracefully, leaves an engine still working after the wait', async () => {
  await useStack({
    comfyui: { '/queue': { queue_running: [[1, 'a-job']], queue_pending: [] } },
  });
  const comfyProcess = runningIn('comfyui');
  fake.processes.push(comfyProcess);
  await polls();
  await send(example('shortcut-when-idle.json'));
  // The tests wait 2 seconds where the app waits an hour.
  await waitFor(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return (await stopAiNow()).outcome !== undefined;
  });
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: false,
    text: expect.stringContaining('ComfyUI was still working after'),
  });
  expect(fake.kills.flat()).not.toContain(comfyProcess.id);
});

it('asks first, while a phone watches, when an engine is working', async () => {
  const comfyQueue = { queue_running: [[1, 'a-job']], queue_pending: [] };
  const answers = {
    comfyui: { '/queue': comfyQueue },
    llama: { '/slots': [{ id: 0, is_processing: true }] },
    basalt: { '/status': { busy: false, queued: 0 } },
  };
  await useStack(answers);
  fake.processes.push(
    runningIn('basalt'),
    runningIn('llama-cpu'),
    runningIn('comfyui'),
  );
  const live = await openLive();
  await waitFor(async () => (await stopAiNow()).askFirst !== undefined);
  // As the contract's example has it.
  const shown = (
    example('full-state-ask-first.json') as { shortcuts: { id: string }[] }
  ).shortcuts.find(({ id }) => id === 'stop-ai');
  expect(await stopAiNow()).toEqual(shown);
  // Both done: nothing to ask.
  answers.comfyui['/queue'] = { queue_running: [], queue_pending: [] };
  answers.llama['/slots'] = [{ id: 0, is_processing: false }];
  await waitFor(async () => (await stopAiNow()).askFirst === undefined);
  if (live.status === 'open') live.socket.close();
});
