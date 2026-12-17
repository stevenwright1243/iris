// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests cover Stop AI (was Dump VRAM): one tap stops every AI engine in the
// stack file and says what came back. The engines are tiny web servers
// (`fakeEngine`), answering as Basalt, llama.cpp and ComfyUI do. The setup
// is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import {
  aProcess,
  example,
  fake,
  fakeEngine,
  openLive,
  PHONE,
  polls,
  restart,
  send,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';
import type { T3Thread } from './windows-port';

useServerHarness();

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
  const basalt = await fakeEngine(answers.basalt ?? {});
  const llama = await fakeEngine(answers.llama ?? {});
  const comfyui = await fakeEngine(answers.comfyui ?? {});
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
          {
            stop: 'stop-basalt',
            holdsGpu: { how: 'basalt-models', url: `${basalt}/v1/models` },
          },
        ),
        engine(
          'llama-cpu',
          'llama.cpp CPU',
          llama,
          { how: 'llama-slots', path: '/slots' },
          { device: 'cpu' },
        ),
        engine(
          'comfyui',
          'ComfyUI',
          comfyui,
          { how: 'comfyui-queue', path: '/queue' },
          {
            holdsGpu: {
              how: 'comfyui',
              queueUrl: `${comfyui}/queue`,
              statsUrl: `${comfyui}/system_stats`,
            },
          },
        ),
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
      // The stack's engines and its app, each given a place in the grid.
      { stack: 'basalt' },
      { stack: 'llama-cpu' },
      { stack: 'comfyui' },
      { stack: 'sillytavern' },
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

it('says so when an engine is still running after its stop', async () => {
  await useStack({});
  fake.processes.push(runningIn('basalt'));
  await polls();
  await send({ type: 'shortcut', shortcutId: 'stop-ai', do: 'run' });
  await waitFor(() => fake.starts.length === 1);
  // Its stop command ends, but Basalt doesn't.
  fake.starts[0]!.exit(0);
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: false,
    text: expect.stringContaining('Basalt is still running'),
  });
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

it("gracefully, waits on an engine that doesn't answer", async () => {
  // llama.cpp gives no answer about its slots (too loaded, or stuck): it
  // may be the one mid-answer, so it's waited on like one working.
  const answers: { llama: Record<string, unknown> } = {
    llama: { '/slots': [{}] },
  };
  await useStack(answers);
  const llamaProcess = runningIn('llama-cpu');
  fake.processes.push(llamaProcess);
  await polls();
  await send(example('shortcut-when-idle.json'));
  // Long enough to be asked several times, and well short of the tests'
  // 2 seconds' wait (the app's hour), on a slow machine too.
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(fake.kills.flat()).not.toContain(llamaProcess.id);
  // It answers again, idle: stopped.
  answers.llama['/slots'] = [{ id: 0, is_processing: false }];
  await waitFor(() => fake.kills.flat().includes(llamaProcess.id));
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: true,
    text: expect.stringMatching(/^Stopped llama\.cpp CPU: /),
  });
});

it('gracefully, leaves an engine that never answers, and says so', async () => {
  await useStack({ llama: {} });
  const llamaProcess = runningIn('llama-cpu');
  fake.processes.push(llamaProcess);
  await polls();
  await send(example('shortcut-when-idle.json'));
  // The tests wait 2 seconds where the app waits an hour.
  await waitFor(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return (await stopAiNow()).outcome !== undefined;
  });
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: false,
    text: expect.stringContaining("llama.cpp CPU hadn't answered after"),
  });
  expect(fake.kills.flat()).not.toContain(llamaProcess.id);
});

it('shows what the AI holds, while a phone watches', async () => {
  const ready = { '/health': { status: 'ok' } };
  await useStack({
    basalt: {
      ...ready,
      '/status': { busy: false, queued: 0 },
      '/v1/models': {
        data: [
          { id: 'qwen38-27b', status: { value: 'loaded' } },
          { id: 'hemmingway-1', status: { value: 'unloaded' } },
        ],
      },
    },
    llama: { ...ready, '/slots': [{ id: 0, is_processing: true }] },
    comfyui: {
      ...ready,
      '/queue': { queue_running: [[1, 'a-job']], queue_pending: [] },
      // 17.2 GB held by PyTorch.
      '/system_stats': { devices: [{ torch_vram_total: 18_468_359_782 }] },
    },
  });
  fake.processes.push(
    aProcess({ path: 'C:\\Iris-test\\basalt\\basalt.exe', memoryMiB: 2048 }),
    aProcess({
      path: 'C:\\Iris-test\\llama-cpu\\llama-server.exe',
      memoryMiB: 50_000,
    }),
    aProcess({ path: 'C:\\Iris-test\\llama-cpu\\helper.exe', memoryMiB: 483 }),
    aProcess({ path: 'C:\\Iris-test\\comfyui\\python.exe', memoryMiB: 4000 }),
    aProcess({
      path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      memoryMiB: 1500,
    }),
  );
  fake.memory = {
    ramUsedMiB: 81_920,
    ramTotalMiB: 96_256,
    gpuUsedMiB: 28_672,
    gpuTotalMiB: 32_768,
  };
  fake.cpuPercent = 35;
  fake.runRouter = async () => ({
    jobs: [
      {
        engine: 'comfyui',
        owner: 'Studio',
        project: 'Trailer',
        workload: 'Render clip',
        ramMiB: 4096,
        gpu: '5090',
        threadId: 'private',
        runId: 'private',
      },
    ],
    conflict: 'GPU reserved by Studio',
    reported: 'Demo · llama-cpu reported example.gguf',
  });
  // Nothing of it until a phone watches.
  expect(await (await fetch(url('/state'))).json()).not.toHaveProperty(
    'resources',
  );
  const live = await openLive();
  const expected = example('full-state-resources.json');
  await waitFor(async () => {
    await polls();
    const now = await (await fetch(url('/state'))).json();
    return JSON.stringify(now) === JSON.stringify(expected);
  });
  if (live.status === 'open') live.socket.close();
});

it('keeps watching after a look that fails', async () => {
  await useStack({ basalt: { '/status': { busy: false, queued: 0 } } });
  fake.processes.push(runningIn('basalt'));
  fake.memoryFails = true;
  const live = await openLive();
  // A few looks fail: nothing of the AI is shown, and nothing breaks.
  const resources = async () => {
    await polls();
    return (
      (await (await fetch(url('/state'))).json()) as { resources?: object }
    ).resources;
  };
  await polls(3);
  expect(await resources()).toBeUndefined();
  // The memory reads again: the next look shows it.
  fake.memoryFails = false;
  await waitFor(async () => (await resources()) !== undefined);
  if (live.status === 'open') live.socket.close();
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
  // As the contract's example has it, once the engines have been asked.
  const shown = (
    example('full-state-ask-first.json') as {
      shortcuts: { id: string; askFirst?: string }[];
    }
  ).shortcuts.find(({ id }) => id === 'stop-ai')!;
  await waitFor(async () => (await stopAiNow()).askFirst === shown.askFirst);
  expect(await stopAiNow()).toEqual(shown);
  // Both done: nothing to ask.
  answers.comfyui['/queue'] = { queue_running: [], queue_pending: [] };
  answers.llama['/slots'] = [{ id: 0, is_processing: false }];
  await waitFor(async () => (await stopAiNow()).askFirst === undefined);
  if (live.status === 'open') live.socket.close();
});

it('asks first until the running engines have been asked', async () => {
  // Nothing running: nothing to ask about.
  await useStack({
    basalt: { '/status': { busy: false, queued: 0 } },
    comfyui: { '/queue': { queue_running: [], queue_pending: [] } },
  });
  expect((await stopAiNow()).askFirst).toBeUndefined();
  // Engines running, and no phone has had them asked yet: a tap could cut
  // short work Iris doesn't know of, so Stop AI asks first.
  fake.processes.push(runningIn('basalt'), runningIn('comfyui'));
  expect((await stopAiNow()).askFirst).toBe(
    "Iris hasn't checked yet whether Basalt and ComfyUI are working.",
  );
  // A phone connects, they're asked, and neither is working: no question.
  const live = await openLive();
  await waitFor(async () => (await stopAiNow()).askFirst === undefined);
  if (live.status === 'open') live.socket.close();
});

// A thread in T3 Code, working (ticket 06: threads asked to pause).
const aThread = (id: string, title: string, fields: Partial<T3Thread> = {}) =>
  ({
    id,
    title,
    project: 'a project',
    status: 'running',
    runId: `run-of-${id}`,
    moreToCome: false,
    subagent: false,
    ...fields,
  }) satisfies T3Thread;

it('gracefully, asks the threads using the engines to pause, and waits for them', async () => {
  const answers = {
    comfyui: { '/queue': { queue_running: [], queue_pending: [] } as object },
  };
  await useStack(answers);
  const comfyProcess = runningIn('comfyui');
  fake.processes.push(comfyProcess);
  // Two threads at work: one renders with ComfyUI, one runs unit tests. A
  // helper thread another started is never asked.
  const renders = aThread('t-renders', 'Render the trailer');
  const tests = aThread('t-tests', 'Fix the unit tests');
  const helper = aThread('t-helper', 'A helper', { subagent: true });
  let threads = [renders, tests, helper];
  fake.threads = () => ({ ok: true, threads });
  fake.runRouter = async () => ({
    jobs:
      threads[0]?.status === 'running'
        ? [
            {
              engine: 'comfyui',
              owner: 'renderer',
              project: 'demo',
              workload: 'clip',
              ramMiB: 256,
              threadId: renders.id,
              runId: renders.runId,
            },
            {
              engine: 'basalt',
              owner: 'other',
              project: 'demo',
              workload: 'other',
              ramMiB: 256,
              threadId: tests.id,
              runId: tests.runId,
            },
          ]
        : [],
  });
  Object.defineProperty(fake.threadMessages, renders.id, {
    get: () => {
      throw new Error('No transcripts');
    },
  });
  await polls();
  await send(example('shortcut-when-idle.json'));
  await waitFor(() => fake.threadsMessaged.length > 0);
  expect(fake.threadsMessaged).toHaveLength(1);
  expect(fake.threadsMessaged[0]).toMatchObject({
    threadId: 't-renders',
    runId: 'run-of-t-renders',
    text: expect.stringMatching(/Iris.*ComfyUI/s),
  });
  // ComfyUI is idle already, but the thread asked is still on its step:
  // nothing is stopped yet.
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(fake.kills.flat()).not.toContain(comfyProcess.id);
  // It finishes its step: now the engine goes.
  threads = [{ ...renders, status: 'completed' }, tests, helper];
  await waitFor(() => fake.kills.flat().includes(comfyProcess.id));
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: true,
    text: expect.stringMatching(
      /^Asked 1 thread to pause \(Render the trailer\)\. Stopped ComfyUI: /,
    ),
  });
});

it('ignores stale run ownership and waits for release', async () => {
  await useStack({
    comfyui: { '/queue': { queue_running: [], queue_pending: [] } },
  });
  const comfyProcess = runningIn('comfyui');
  fake.processes.push(comfyProcess);
  fake.threads = { ok: true, threads: [aThread('t-renders', 'Render it')] };
  let reads = 0;
  fake.runRouter = async () => ({
    jobs:
      ++reads < 3
        ? [
            {
              engine: 'comfyui',
              owner: 'renderer',
              project: 'demo',
              workload: 'clip',
              ramMiB: 256,
              threadId: 't-renders',
              runId: 'old',
            },
          ]
        : [],
  });
  await polls();
  await send(example('shortcut-when-idle.json'));
  await waitFor(() => fake.kills.flat().includes(comfyProcess.id));
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect(fake.threadsMessaged).toEqual([]);
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: true,
    text: expect.stringMatching(/^No matching T3 run.* Stopped ComfyUI: /),
  });
});

it('asks no thread with no thread at work or on Stop now', async () => {
  await useStack({
    comfyui: { '/queue': { queue_running: [], queue_pending: [] } },
  });
  const comfyProcess = runningIn('comfyui');
  fake.processes.push(comfyProcess);

  // Stop now, with a thread at work: nobody is asked anything.
  fake.threads = { ok: true, threads: [aThread('t-renders', 'Render it')] };
  await polls();
  await send({ type: 'shortcut', shortcutId: 'stop-ai', do: 'run' });
  await waitFor(() => fake.kills.flat().includes(comfyProcess.id));
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);

  expect(fake.threadsMessaged).toEqual([]);
  // Gracefully, with no thread at work (one finished, one waiting on the
  // user): no pause requests.
  fake.processes.push(runningIn('comfyui'));
  fake.threads = {
    ok: true,
    threads: [
      aThread('t-done', 'Done', { status: 'completed' }),
      aThread('t-asks', 'Asks', { request: { id: 'r', at: 'now' } }),
    ],
  };
  await polls();
  await send(example('shortcut-when-idle.json'));
  await waitFor(
    async () =>
      (await stopAiNow()).outcome?.text.startsWith('Stopped ComfyUI') === true,
  );
});

it('leaves an idle engine running when reservation ownership cannot be checked', async () => {
  await useStack({
    comfyui: { '/queue': { queue_running: [], queue_pending: [] } },
  });
  const process = runningIn('comfyui');
  fake.processes.push(process);
  fake.runRouter = async () => ({ jobs: [{}] });
  await polls();
  await send(example('shortcut-when-idle.json'));
  await waitFor(async () => (await stopAiNow()).outcome !== undefined);
  expect((await stopAiNow()).outcome).toMatchObject({
    ok: false,
    text: expect.stringContaining('Could not check reservations'),
  });
  expect(fake.kills.flat()).not.toContain(process.id);
});
