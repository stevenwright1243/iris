// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests start a project from the phone. The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ProcessInfo } from './windows-port';
import {
  aProcess,
  example,
  fake,
  openLive,
  PHONE,
  polls,
  projectNow,
  PROJECTS,
  restart,
  send,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

describe('starting a project', () => {
  it('is refused for a project the PC app doesn’t have', async () => {
    expect(await send({ type: 'start', projectId: 'p-gone' })).toEqual({
      status: 404,
      body: example('unknown-project.json'),
    });
    expect(fake.starts).toEqual([]);
  });

  for (const [what, body] of [
    ['not JSON', 'start please'],
    ['a command this version doesn’t know', { type: 'reboot' }],
    ['a start with no project', { type: 'start' }],
  ] as const) {
    it(`is refused for ${what}`, async () => {
      expect(await send(body)).toEqual({
        status: 400,
        body: example('bad-request.json'),
      });
    });
  }

  it('answers with the project starting, after telling every connection', async () => {
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    const answer = await send(example('start.json'));
    const hermit = {
      id: 'p-hermit-purple',
      name: 'Hermit Purple',
      folder: 'C:\\AI\\hermit-purple',
      command: 'npm run dev',
      order: 1,
      state: 'starting',
    };
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ projects: [{}, hermit] });
    // The push came first: the phone app may see either.
    expect(await live.next()).toEqual(answer.body);
    expect(fake.starts).toMatchObject([
      {
        command: 'npm run dev',
        folder: 'C:\\AI\\hermit-purple',
        logFile: path.join(fake.folder, 'logs', 'p-hermit-purple.log'),
      },
    ]);
    live.socket.close();
  });

  // Hermit Purple's state (and failure, if any) once Iris core has looked at
  // the process list again.
  const hermit = () => projectNow('Hermit Purple');

  // Starts Hermit Purple; resolves with the start the fake port recorded.
  const startHermit = async () => {
    const answer = await send(example('start.json'));
    expect(answer.status).toBe(200);
    return fake.starts.at(-1)!;
  };

  // A process of a started tree: `parentId` and a creation time after now.
  const child = (parentId: number, fields: Partial<ProcessInfo> = {}) =>
    aProcess({ parentId, created: Date.now(), ...fields });

  it('is running once its started tree is seen, whatever its command line', async () => {
    const start = await startHermit();
    expect(await hermit()).toEqual({ state: 'starting' });
    // `cmd.exe /c npm run dev`, then a script named only relative to the
    // folder: neither names the folder, but both are its tree.
    const root = child(4, {
      id: start.id,
      commandLine: 'cmd.exe /d /s /c "npm run dev"',
    });
    fake.processes = [
      ...fake.processes,
      root,
      child(root.id, { commandLine: 'node .\\server.js' }),
    ];
    expect(await hermit()).toEqual({ state: 'running' });
  });

  it('stays running after its cmd.exe ends, while what it started runs on', async () => {
    const start = await startHermit();
    const server = child(start.id, { commandLine: 'node .\\server.js' });
    fake.processes = [...fake.processes, server, child(server.id)];
    expect(await hermit()).toEqual({ state: 'running' });
    // The cmd.exe is gone (it was never in the list here); its child names it.
    expect(await hermit()).toEqual({ state: 'running' });
    fake.processes = fake.processes.filter((each) => each !== server);
    expect(await hermit()).toEqual({ state: 'running' });
  });

  it('doesn’t count a process that had the same id before the start', async () => {
    const start = await startHermit();
    // An older process Windows had given the same id (it can't really be
    // both; the creation time tells them apart), and its child.
    const older = aProcess({ id: start.id, created: Date.now() - 60_000 });
    fake.processes = [
      ...fake.processes,
      older,
      aProcess({ parentId: older.id, created: Date.now() - 50_000 }),
    ];
    expect(await hermit()).toEqual({ state: 'starting' });
  });

  it('doesn’t count a process given its cmd.exe’s id long after that ended', async () => {
    // Only `Date` is made fake, so the clock can jump; timers stay real.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const start = await startHermit();
      const root = child(4, { id: start.id });
      const server = child(root.id);
      fake.processes = [...fake.processes, root, server];
      expect(await hermit()).toEqual({ state: 'running' });
      // The cmd.exe ends; what it started runs on for hours.
      start.exit(0);
      fake.processes = fake.processes.filter((each) => each !== root);
      expect(await hermit()).toEqual({ state: 'running' });
      vi.setSystemTime(Date.now() + 3 * 60 * 60_000);
      expect(await hermit()).toEqual({ state: 'running' });
      // Windows gives the cmd.exe's id to something new; the server ends.
      fake.processes = [
        ...fake.processes.filter((each) => each !== server),
        child(4, { id: start.id }),
      ];
      expect(await hermit()).toEqual({ state: 'stopped' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps each log file in the logs folder, whatever the project’s id', async () => {
    // Ids typed by hand: a device name Windows reserves, and path parts.
    const ids = ['CON', 'nul', 'a/..\\..\\b'];
    writeSettings({
      allowedPhone: PHONE,
      projects: ids.map((id, order) => ({
        id,
        name: id,
        folder: 'C:\\x',
        command: 'x',
        order,
      })),
    });
    await restart();
    for (const projectId of ids) {
      await send({ type: 'start', projectId });
    }
    expect(
      fake.starts.map((start) => path.relative(fake.folder, start.logFile)),
    ).toEqual(['logs\\_CON.log', 'logs\\_nul.log', 'logs\\a_.._.._b.log']);
  });

  it('is refused while the project is running or starting', async () => {
    expect(await send({ type: 'start', projectId: 'p-mobile-novels' })).toEqual(
      { status: 409, body: example('already-running.json') },
    );
    await startHermit();
    expect(await send(example('start.json'))).toEqual({
      status: 409,
      body: example('already-running.json'),
    });
    expect(fake.starts).toHaveLength(1);
  });

  it('fails, with the exit code, when the command stops straight away', async () => {
    const start = await startHermit();
    start.exit(1);
    expect(await hermit()).toEqual({
      state: 'failed',
      failure:
        "It stopped straight away (exit code 1). What it printed is in logs\\p-hermit-purple.log in the PC app's data folder.",
    });
    // It stays failed, and can be started again.
    expect(await hermit()).toMatchObject({ state: 'failed' });
    await startHermit();
    expect(await hermit()).toEqual({ state: 'starting' });
  });

  it('fails when the command ends at once without error, having run nothing', async () => {
    const start = await startHermit();
    start.exit(0);
    expect(await hermit()).toMatchObject({
      state: 'failed',
      failure: expect.stringMatching(
        /^It stopped straight away \(exit code 0\)/,
      ),
    });
  });

  it('is stopped, not failed, when it ran and then ended without error', async () => {
    const start = await startHermit();
    const root = child(4, { id: start.id });
    fake.processes = [...fake.processes, root];
    expect(await hermit()).toEqual({ state: 'running' });
    start.exit(0);
    fake.processes = fake.processes.filter((each) => each !== root);
    expect(await hermit()).toEqual({ state: 'stopped' });
  });

  it('is stopped when it ran past the start window and then ended, whatever the code', async () => {
    fake.startWindowMs = 50;
    await restart();
    const start = await startHermit();
    const root = child(4, { id: start.id });
    fake.processes = [...fake.processes, root];
    expect(await hermit()).toEqual({ state: 'running' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    start.exit(1);
    fake.processes = fake.processes.filter((each) => each !== root);
    expect(await hermit()).toEqual({ state: 'stopped' });
  });

  it('fails when nothing of it is seen within the start window', async () => {
    fake.startWindowMs = 50;
    await restart();
    await startHermit();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await hermit()).toEqual({
      state: 'failed',
      failure:
        "It wasn't seen running within 0 seconds. What it printed is in logs\\p-hermit-purple.log in the PC app's data folder.",
    });
  });

  it('fails, with the reason, when the command can’t be started at all', async () => {
    fake.startFailure = 'The folder C:\\AI\\hermit-purple isn’t there.';
    const answer = await send(example('start.json'));
    expect(answer.body).toMatchObject({
      projects: [
        {},
        {
          state: 'failed',
          failure: 'The folder C:\\AI\\hermit-purple isn’t there.',
        },
      ],
    });
  });

  it('is running when its folder’s rules see it, even after a failed start', async () => {
    const start = await startHermit();
    start.exit(1);
    expect(await hermit()).toMatchObject({ state: 'failed' });
    // Started another way (in a terminal) after all.
    fake.processes = [
      ...fake.processes,
      aProcess({ path: 'C:\\AI\\hermit-purple\\app.exe' }),
    ];
    expect(await hermit()).toEqual({ state: 'running' });
  });

  it('shows every state in one full state, as the contract’s example does', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: [
        ...PROJECTS,
        {
          id: 'p-serplora',
          name: 'serplora',
          folder: 'C:\\AI\\serplora',
          command: 'npm run dev',
          order: 2,
        },
        {
          id: 'p-basalt',
          name: 'basalt',
          folder: 'C:\\AI\\basalt',
          command: 'npm strat',
          order: 3,
        },
        {
          id: 'p-vid-edit',
          name: 'vid-edit',
          folder: 'C:\\AI\\vid-edit',
          command: 'npm start',
          order: 4,
        },
      ],
      // A shortcut in each state, made below: busy, unknown (its check
      // hangs), and two whose taps have outcomes.
      shortcuts: [
        {
          id: 'rgb',
          name: 'Quick RGB',
          kind: 'switch',
          folder: fake.folder,
          on: 'rgb fast-on',
          off: 'rgb fast-off',
          isOn: { commandLine: 'rgb\\.pyw"?\\s+run' },
        },
        {
          id: 'lg',
          name: 'LG monitor',
          kind: 'switch',
          folder: fake.folder,
          on: 'rgb lg',
          off: 'rgb lg',
          isOn: { command: 'lg-is-on' },
        },
        {
          id: 'comfyui',
          name: 'ComfyUI',
          kind: 'app',
          folder: 'C:\\Iris-test\\comfyui',
          open: 'start-comfyui.bat',
        },
        {
          id: 'vram',
          name: 'Dump VRAM',
          kind: 'action',
          folder: fake.folder,
          run: 'dump-vram',
        },
      ],
    });
    fake.checks.set('lg-is-on', null);
    // vid-edit runs, with a window that won't close: it stays stopping
    // while its stop waits.
    const vidEdit = aProcess({ path: 'C:\\AI\\vid-edit\\app.exe' });
    fake.processes = [...fake.processes, vidEdit];
    fake.windowed.set(vidEdit.id, 'ignores');
    await restart();
    await polls();
    await send({ type: 'start', projectId: 'p-serplora' });
    await send({ type: 'start', projectId: 'p-basalt' });
    fake.starts.at(-1)!.exit(1);
    await polls();
    await send({ type: 'stop', projectId: 'p-vid-edit' });
    // Quick RGB's command still runs; ComfyUI's launcher fails; Dump VRAM's
    // script ends saying what it freed.
    await send({ type: 'shortcut', shortcutId: 'rgb', do: 'on' });
    await send({ type: 'shortcut', shortcutId: 'comfyui', do: 'open' });
    fake.starts.at(-1)!.exit(1);
    await send({ type: 'shortcut', shortcutId: 'vram', do: 'run' });
    const vram = fake.starts.at(-1)!;
    // What the real port would have made, and the script printed.
    fs.mkdirSync(path.dirname(vram.logFile), { recursive: true });
    fs.writeFileSync(
      vram.logFile,
      'Unloading...\r\nFreed 18.4 GB of VRAM.\r\n',
    );
    vram.exit(0);
    await polls(2);
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(
      example('full-state-every-state.json'),
    );
  });
});
