// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests stop a project from the phone. The setup is in test-server.ts.
import { describe, expect, it } from 'vitest';
import {
  aProcess,
  ELSEWHERE,
  example,
  fake,
  NOVELS_SERVER,
  openLive,
  polls,
  projectNow,
  send,
  restart,
  useServerHarness,
  waitUntilShows,
} from './test-server';

useServerHarness();

describe('stopping a project', () => {
  it('is refused for a project that isn’t running', async () => {
    expect(await send({ type: 'stop', projectId: 'p-hermit-purple' })).toEqual({
      status: 409,
      body: example('not-running.json'),
    });
    expect(await send({ type: 'stop', projectId: 'p-gone' })).toEqual({
      status: 404,
      body: example('unknown-project.json'),
    });
    expect([fake.closeRequests, fake.kills]).toEqual([[], []]);
  });

  // mobile novels' state once Iris core has looked again.
  const novels = async () => (await projectNow('mobile novels')).state;
  const novelsBecomes = (state: string) =>
    waitUntilShows('mobile novels', state);

  // An Electron app in mobile novels' folder, its window shown.
  const novelsApp = () =>
    aProcess({
      path: 'C:\\AI\\mobile-novels\\node_modules\\electron\\dist\\electron.exe',
    });

  it('asks its windows to close, and is stopped once they have, with nothing killed', async () => {
    const app = novelsApp();
    fake.processes = [app, ...ELSEWHERE];
    fake.windowed.set(app.id, 'closes');
    expect(await novels()).toBe('running');
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    const answer = await send(example('stop.json'));
    expect(answer.body).toMatchObject({
      projects: [{ name: 'mobile novels', state: 'stopping' }, {}],
    });
    // The push came first.
    expect(await live.next()).toEqual(answer.body);
    await novelsBecomes('stopped');
    expect(fake.closeRequests).toEqual([[app.id]]);
    expect(fake.kills).toEqual([]);
    live.socket.close();
  });

  it('ends it by force after the wait when its window doesn’t close', async () => {
    const app = novelsApp();
    fake.processes = [app, ...ELSEWHERE];
    fake.windowed.set(app.id, 'ignores');
    expect(await novels()).toBe('running');
    const asked = Date.now();
    await send(example('stop.json'));
    expect(await novels()).toBe('stopping');
    await novelsBecomes('stopped');
    expect(Date.now() - asked).toBeGreaterThanOrEqual(fake.stopWaitMs);
    expect([fake.closeRequests, fake.kills]).toEqual([[[app.id]], [[app.id]]]);
  });

  it('ends a windowless project by force at once', async () => {
    // A wait long enough that the test would fail if it were waited out.
    fake.stopWaitMs = 60_000;
    await restart();
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    await novelsBecomes('stopped');
    expect(fake.kills).toEqual([[NOVELS_SERVER.id]]);
  });

  it('never ends a process whose id Windows gave to another program meanwhile', async () => {
    const app = novelsApp();
    fake.processes = [app, ...ELSEWHERE];
    fake.windowed.set(app.id, 'ignores');
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    // While the stop waits, the app ends by itself, and its id goes to a
    // new, unrelated program.
    fake.processes = [
      ...ELSEWHERE,
      aProcess({
        id: app.id,
        created: Date.now(),
        path: 'C:\\Games\\game.exe',
      }),
    ];
    await novelsBecomes('stopped');
    expect(fake.kills).toEqual([]);
  });

  it('ends the tops of its trees first, then whatever survived or appeared', async () => {
    const app = novelsApp();
    const helper = aProcess({
      parentId: app.id,
      path: 'C:\\Windows\\helper.exe',
    });
    // A process of the folder whose parent has already gone.
    const orphan = aProcess({
      parentId: 99_999,
      commandLine: 'node C:\\AI\\mobile-novels\\watch.js',
    });
    fake.processes = [app, helper, orphan, ...ELSEWHERE];
    expect(await novels()).toBe('running');
    // As the first force ends, a watcher starts the server again.
    const respawned = aProcess({
      created: Date.now() + 1,
      commandLine: 'node C:\\AI\\mobile-novels\\server.js',
    });
    fake.afterKill = () => fake.processes.push(respawned);
    await send(example('stop.json'));
    await novelsBecomes('stopped');
    // The helper is below the app: it outlives the first pass.
    expect(fake.kills).toEqual([
      [app.id, orphan.id],
      [helper.id, respawned.id],
    ]);
  });

  it('is stopped, not failed, when Iris started it moments ago', async () => {
    const answer = await send({ type: 'start', projectId: 'p-hermit-purple' });
    expect(answer.status).toBe(200);
    const start = fake.starts.at(-1)!;
    const root = aProcess({ id: start.id, created: Date.now() });
    const server = aProcess({
      parentId: root.id,
      created: Date.now(),
      commandLine: 'node .\\server.js',
    });
    fake.processes = [...fake.processes, root, server];
    await polls(2);
    expect(
      await send({ type: 'stop', projectId: 'p-hermit-purple' }),
    ).toMatchObject({ status: 200 });
    start.exit(1);
    // Waiting for `stopped` also fails the test if it ends up `failed`.
    await waitUntilShows('Hermit Purple', 'stopped');
    expect(fake.kills).toEqual([[root.id], [server.id]]);
  });

  it('shows running again when something of it can’t be ended', async () => {
    fake.unkillable.add(NOVELS_SERVER.id);
    await send(example('stop.json'));
    await novelsBecomes('running');
    expect(fake.kills).toEqual([[NOVELS_SERVER.id], [NOVELS_SERVER.id]]);
  });

  it('never closes or ends the PC app itself, or what started it', async () => {
    // The PC app (here, this test's own process) and its parent both name
    // mobile novels' folder, as Iris would if added as a project; a server
    // of the project runs beside them.
    const created = Date.now() - 60_000;
    const parent = aProcess({
      id: process.ppid,
      created,
      commandLine: 'node C:\\AI\\mobile-novels\\node_modules\\.bin\\forge.js',
    });
    const pcApp = aProcess({
      id: process.pid,
      parentId: process.ppid,
      created: created + 1,
      path: 'C:\\AI\\mobile-novels\\node_modules\\electron\\dist\\electron.exe',
    });
    fake.processes = [parent, pcApp, NOVELS_SERVER, ...ELSEWHERE];
    fake.windowed.set(pcApp.id, 'closes');
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    // The server is ended; the PC app and its parent are left, so the
    // project still shows running.
    await novelsBecomes('running');
    expect(fake.closeRequests).toEqual([[NOVELS_SERVER.id]]);
    expect(fake.kills.flat()).toEqual([NOVELS_SERVER.id]);
  });

  it('refuses a start or a second stop while stopping', async () => {
    const app = novelsApp();
    fake.processes = [app, ...ELSEWHERE];
    fake.windowed.set(app.id, 'ignores');
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    expect(await send({ type: 'start', projectId: 'p-mobile-novels' })).toEqual(
      {
        status: 409,
        body: example('already-running.json'),
      },
    );
    expect(await send(example('stop.json'))).toEqual({
      status: 409,
      body: example('not-running.json'),
    });
  });
});
