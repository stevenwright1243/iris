// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests cover the thread watch: turning it on and off, and what the full
// state says of T3 Code's threads, which the fake Windows port makes up.
// The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ActiveThread, FullState } from './contract';
import type { T3Thread } from './windows-port';
import {
  example,
  fake,
  openLive,
  PHONE,
  PROJECTS,
  restart,
  send,
  shortcutsIn,
  threadLooks,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

// A thread in T3 Code, working unless a test says otherwise.
const aThread = (id: string, fields: Partial<T3Thread> = {}): T3Thread => ({
  id,
  title: id,
  project: 'Iris',
  status: 'running',
  moreToCome: false,
  subagent: false,
  link: `https://app.t3.codes/threads/env-1/${id}`,
  ...fields,
});

// Two threads that keep working throughout.
const T_A = aThread('t-a', {
  title: 'Install the Basalt model',
  project: 'basalt test',
});
const T_B = aThread('t-b', { title: 'T3 row on the home screen' });

// The threads as they are when the watch is turned on: five working (one
// a helper), one that finished long ago, and one the user stopped.
const AT_FIRST = [
  aThread('t-port', { title: 'Hermit Purple page port' }),
  aThread('t-lag', { title: 'Fix laggy back navigation' }),
  aThread('t-notepad', { title: 'Type Hello in Notepad', project: '' }),
  T_A,
  T_B,
  aThread('t-helper', { subagent: true }),
  aThread('t-old', {
    status: 'completed',
    runId: 'run-1',
    endedAt: '2026-11-30T09:00:00.000Z',
  }),
  aThread('t-stopped', { status: 'interrupted', runId: 'run-2' }),
];

// The same threads behind the contract's thread watch example: one now
// waits on the user, one has finished, one has failed, and the helper has
// finished too.
const LATER = [
  aThread('t-port', {
    title: 'Hermit Purple page port',
    request: { id: 'request-7', at: '2026-12-03T11:02:43.176Z' },
  }),
  aThread('t-lag', {
    title: 'Fix laggy back navigation',
    status: 'completed',
    runId: 'run-8',
    endedAt: '2026-12-03T10:56:51.646Z',
  }),
  {
    ...aThread('t-notepad', {
      title: 'Type Hello in Notepad',
      project: '',
      status: 'failed',
      runId: 'run-9',
      endedAt: '2026-12-03T10:41:28.432Z',
      error:
        "\n  This thread's workspace folder no longer exists or is not a directory: C:\\AI\\gone.  \nRestore the folder at this path before retrying.",
    }),
    link: undefined,
  },
  T_A,
  T_B,
  aThread('t-helper', {
    subagent: true,
    status: 'completed',
    runId: 'run-3',
    endedAt: '2026-12-03T10:50:00.000Z',
  }),
  AT_FIRST[6]!,
  AT_FIRST[7]!,
];

// What the full state says of the thread watch now.
const threadWatchNow = async () => {
  const response = await fetch(url('/state'));
  return ((await response.json()) as FullState).threadWatch;
};

// Turns the watch on with `threads` as T3 Code's, and waits for its first
// look at them.
const turnOnWith = async (threads: T3Thread[]) => {
  fake.threads = { ok: true, threads };
  const answer = await send({ type: 'setThreadWatch', on: true });
  await threadLooks();
  return answer;
};

const exampleWatch = (name: string) => (example(name) as FullState).threadWatch;

// How the full state lists a thread that's working or waiting.
const listed = (thread: T3Thread, what: ActiveThread['what']) => ({
  threadId: thread.id,
  title: thread.title,
  project: thread.project,
  what,
  ...(thread.link && { link: thread.link }),
});

// What the full state lists at first: the five working, not the helper.
const FIRST_ACTIVE = AT_FIRST.slice(0, 5).map((thread) =>
  listed(thread, 'working'),
);

// What it lists once the threads are as in LATER (as in the example).
const exampleActive = () => {
  const watch = exampleWatch('full-state-threads.json');
  if (!watch.on) throw new Error('the example is off');
  return watch.active;
};

describe('the thread watch', () => {
  it('is off until turned on, and then never asks T3 Code anything', async () => {
    expect(await threadWatchNow()).toEqual({ on: false });
    // Long enough for several looks, had it been on.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.threadReads).toEqual([]);
  });

  it('turns on with the example command, and is saved', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: PROJECTS,
      shortcuts: shortcutsIn(fake.folder),
      t3Folder: 'C:\\Iris-test\\t3',
    });
    await restart();
    fake.threads = { ok: true, threads: AT_FIRST };
    const { status, body } = await send(example('set-thread-watch.json'));
    expect(status).toBe(200);
    // Answered at once, before T3 Code has been read.
    expect((body as FullState).threadWatch).toEqual({
      on: true,
      working: 0,
      waiting: 0,
      active: [],
      news: [],
    });
    await threadLooks();
    // Nothing is news that stood as it does when the watch was turned on;
    // the helper thread isn't counted.
    expect(await threadWatchNow()).toEqual({
      on: true,
      working: 5,
      waiting: 0,
      active: FIRST_ACTIVE,
      news: [],
    });
    expect(fake.threadReads[0]).toBe('C:\\Iris-test\\t3');
    const saved = JSON.parse(
      fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
    ) as { threadWatch: unknown; projects: unknown[] };
    expect(saved.threadWatch).toBe(true);
    // The rest of the file is as it was.
    expect(saved.projects).toEqual(PROJECTS);
  });

  it('is on from the start when the settings say so', async () => {
    writeSettings({ allowedPhone: PHONE, threadWatch: true });
    fake.threads = { ok: true, threads: AT_FIRST };
    await restart();
    await threadLooks();
    expect(await threadWatchNow()).toEqual({
      on: true,
      working: 5,
      waiting: 0,
      active: FIRST_ACTIVE,
      news: [],
    });
  });

  it('gives as news each thread that has finished, failed or begun waiting on the user', async () => {
    await turnOnWith(AT_FIRST);
    fake.threads = { ok: true, threads: LATER };
    await threadLooks(2);
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(example('full-state-threads.json'));
  });

  it('sends the news on the live WebSocket, once two looks running agree', async () => {
    await turnOnWith(AT_FIRST);
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    fake.threads = { ok: true, threads: LATER };
    // The first look after the change: the counts, but no news yet, as a
    // thread seen finished once may be going straight on to its next turn.
    expect(((await live.next()) as FullState).threadWatch).toEqual({
      on: true,
      working: 2,
      waiting: 1,
      active: exampleActive(),
      news: [],
    });
    // The second look says the same: now it's news.
    expect(await live.next()).toEqual(example('full-state-threads.json'));
    live.socket.close();
  });

  it('never calls a thread finished that went straight on to its next turn', async () => {
    await turnOnWith(AT_FIRST);
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    // Each read of the threads finds t-a finished with another run, as if
    // each look fell between two of its turns.
    let run = 5;
    const finishedAgain = () => ({
      ok: true as const,
      threads: [
        aThread('t-a', {
          status: 'completed',
          runId: `run-${run++}`,
          endedAt: '2026-12-03T11:10:00.000Z',
        }),
      ],
    });
    fake.threads = finishedAgain;
    expect(((await live.next()) as FullState).threadWatch).toEqual({
      on: true,
      working: 0,
      waiting: 0,
      active: [],
      news: [],
    });
    await threadLooks(3);
    expect(await threadWatchNow()).toMatchObject({ news: [] });
    // Once it stays finished, it's news.
    fake.threads = finishedAgain();
    await threadLooks(2);
    expect(await threadWatchNow()).toMatchObject({
      news: [{ threadId: 't-a', what: 'finished' }],
    });
    live.socket.close();
  });

  it('takes a thread out of the news when it works again', async () => {
    await turnOnWith(AT_FIRST);
    fake.threads = { ok: true, threads: LATER };
    await threadLooks(2);
    // The user answers the one that waited, and sends the finished one a
    // new message.
    fake.threads = {
      ok: true,
      threads: LATER.map((thread) =>
        thread.id === 't-port' || thread.id === 't-lag'
          ? aThread(thread.id)
          : thread,
      ),
    };
    await threadLooks(2);
    expect(await threadWatchNow()).toMatchObject({
      working: 4,
      waiting: 0,
      news: [{ threadId: 't-notepad' }],
    });
  });

  it('counts a thread with more to come as working, not finished', async () => {
    await turnOnWith(AT_FIRST);
    fake.threads = {
      ok: true,
      threads: [
        aThread('t-a', {
          status: 'completed',
          runId: 'run-5',
          endedAt: '2026-12-03T11:10:00.000Z',
          moreToCome: true,
        }),
      ],
    };
    await threadLooks(2);
    expect(await threadWatchNow()).toEqual({
      on: true,
      working: 1,
      waiting: 0,
      active: [listed(aThread('t-a'), 'working')],
      news: [],
    });
  });

  it("says why T3 Code's threads can't be read, beside what was last read", async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: PROJECTS,
      shortcuts: shortcutsIn(fake.folder),
      threadWatch: true,
    });
    const problem = exampleWatch('full-state-threads-problem.json');
    if (!problem.on || !problem.problem) throw new Error('no problem in it');
    fake.threads = { ok: false, problem: problem.problem };
    await restart();
    await threadLooks();
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(
      example('full-state-threads-problem.json'),
    );
    // Read, then unreadable: the news stays, with the problem.
    fake.threads = { ok: true, threads: AT_FIRST };
    await threadLooks();
    fake.threads = { ok: true, threads: LATER };
    await threadLooks(2);
    fake.threads = { ok: false, problem: problem.problem };
    await threadLooks();
    expect(await threadWatchNow()).toEqual({
      ...exampleWatch('full-state-threads.json'),
      problem: problem.problem,
    });
    // Readable again: the problem goes.
    fake.threads = { ok: true, threads: LATER };
    await threadLooks(2);
    expect(await threadWatchNow()).toEqual(
      exampleWatch('full-state-threads.json'),
    );
  });

  it('turns off, stops asking T3 Code, and starts afresh when turned on again', async () => {
    await turnOnWith(AT_FIRST);
    fake.threads = { ok: true, threads: LATER };
    await threadLooks(2);
    const { status, body } = await send({ type: 'setThreadWatch', on: false });
    expect(status).toBe(200);
    expect((body as FullState).threadWatch).toEqual({ on: false });
    // A read already begun may still come in; after that, none.
    await new Promise((resolve) => setTimeout(resolve, 30));
    const reads = fake.threadReads.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fake.threadReads.length).toBe(reads);
    expect(await threadWatchNow()).toEqual({ on: false });
    // On again: what was news before isn't news now.
    await send({ type: 'setThreadWatch', on: true });
    await threadLooks(2);
    expect(await threadWatchNow()).toEqual({
      on: true,
      working: 2,
      waiting: 1,
      active: exampleActive(),
      news: [],
    });
  });

  it("refuses a command that doesn't say on or off", async () => {
    const { status } = await send({ type: 'setThreadWatch', on: 'yes' });
    expect(status).toBe(400);
    expect(await threadWatchNow()).toEqual({ on: false });
  });
});

describe('settling a T3 Code thread from the phone', () => {
  it('asks T3 Code to settle it, in the folder set, and answers with the full state', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: PROJECTS,
      t3Folder: 'C:\\Iris-test\\t3',
    });
    await restart();
    const { status, body } = await send(example('settle-thread.json'));
    expect(status).toBe(200);
    expect((body as FullState).type).toBe('fullState');
    expect(fake.settles).toEqual([
      { t3Folder: 'C:\\Iris-test\\t3', threadId: 't-lag' },
    ]);
  });

  it('says why when T3 Code won’t, in its own words', async () => {
    const refused = example('settle-failed.json') as { message: string };
    fake.settled = { ok: false, problem: refused.message };
    const { status, body } = await send(example('settle-thread.json'));
    expect(status).toBe(409);
    expect(body).toEqual(example('settle-failed.json'));
  });

  it('refuses a command with no thread', async () => {
    const { status } = await send({ type: 'settleThread', threadId: '' });
    expect(status).toBe(400);
    expect(fake.settles).toEqual([]);
  });
});
