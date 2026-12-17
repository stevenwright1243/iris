// Seam 2: the T3 Code part of the real Windows port, against a made-up T3
// Code: a temporary folder laid out as T3 Code's own (a `t3.cmd` that hands
// out the pass in `token.txt`, and the running server's details), and a
// server on this PC that answers as T3 Code 0.1.13 does. The user's real T3
// Code is never asked. Needs Windows (`cmd.exe` runs the made-up command).
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { t3Code } from './t3-code';

// What T3 Code's server answers with, cut down to three threads: one
// working and waiting on the user, one finished with a background task
// still going, and a helper thread that failed; and an entry that isn't a
// thread at all.
const SHELL = {
  schemaVersion: 2,
  threads: [
    {
      id: 't-port',
      projectId: 'project-iris',
      title: 'Hermit Purple page port',
      lineage: { parentThreadId: null, relationshipToParent: null },
      latestRunId: 'run-2',
      latestRunCompletedAt: null,
      blockedOnThreadWait: false,
      status: 'running',
      lastError: null,
      pendingRuntimeRequest: {
        id: 'request-7',
        kind: 'user_input',
        createdAt: '2026-12-03T11:02:43.176Z',
        blocking: true,
      },
      pendingBackgroundTasks: [],
    },
    {
      id: 't-lag',
      projectId: 'project-gone',
      title: 'Fix laggy back navigation',
      lineage: { parentThreadId: null, relationshipToParent: null },
      latestRunId: 'run-8',
      latestRunCompletedAt: '2026-12-03T10:56:51.646Z',
      blockedOnThreadWait: false,
      status: 'completed',
      lastError: null,
      pendingRuntimeRequest: null,
      pendingBackgroundTasks: [{ id: 'task-1' }],
    },
    {
      id: 't-helper',
      projectId: 'project-iris',
      title: 'Look for the bug',
      lineage: { parentThreadId: 't-port', relationshipToParent: 'subagent' },
      latestRunId: 'run-1',
      latestRunCompletedAt: '2026-12-03T10:41:28.432Z',
      blockedOnThreadWait: false,
      status: 'failed',
      lastError: 'API Error: overloaded',
      pendingRuntimeRequest: null,
      pendingBackgroundTasks: [],
    },
    'not a thread',
  ],
  projects: [{ id: 'project-iris', title: 'Iris' }],
};

// The made-up T3 Code: its folder, the pass its command hands out now, and
// each request its server was sent.
let t3Folder: string;
let server: http.Server;
let requests: { url: string; pass: string; protocol: string }[];
// What the server answers a request carrying the right pass with.
let answer: { status: number; body: unknown };

const setPass = (token: string) =>
  fs.writeFileSync(path.join(t3Folder, 'bin', 'token.txt'), `${token}\r\n`);

// How often the made-up command was asked for a pass, and with what.
const asked = () => {
  try {
    return fs
      .readFileSync(path.join(t3Folder, 'bin', 'asked.log'), 'utf8')
      .trim()
      .split(/\r?\n/);
  } catch {
    return [];
  }
};

const writeRuntime = (fields: object) =>
  fs.writeFileSync(
    path.join(t3Folder, 'userdata', 'server-runtime.json'),
    JSON.stringify({
      origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      startedAt: '2026-12-02T00:05:31.048Z',
      // A process that's surely running: this one.
      pid: process.pid,
      ...fields,
    }),
  );

beforeEach(async () => {
  // In this test's own temporary folder (test-data-folder.ts), so it's
  // deleted with it.
  t3Folder = path.join(process.env.IRIS_DATA_DIR!, 't3');
  fs.mkdirSync(path.join(t3Folder, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(t3Folder, 'userdata'));
  // `%~dp0`: the folder the .cmd file is in; `%*`: everything it was given.
  fs.writeFileSync(
    path.join(t3Folder, 'bin', 't3.cmd'),
    '@echo off\r\necho %*>>"%~dp0asked.log"\r\ntype "%~dp0token.txt"\r\n',
  );
  fs.writeFileSync(
    path.join(t3Folder, 'userdata', 'environment-id'),
    'env-1\n',
  );
  requests = [];
  answer = { status: 200, body: SHELL };
  server = http.createServer((request, response) => {
    const pass = request.headers.authorization ?? '';
    requests.push({
      url: request.url ?? '',
      pass,
      protocol: String(request.headers['x-t3-orchestration-protocol']),
    });
    const current = fs
      .readFileSync(path.join(t3Folder, 'bin', 'token.txt'), 'utf8')
      .trim();
    const { status, body } =
      pass === `Bearer ${current}` ? answer : { status: 401, body: {} };
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  setPass('pass-one');
  writeRuntime({});
});

afterEach(async () => {
  vi.useRealTimers();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('reading T3 Code’s threads', () => {
  it('gives each thread, reduced to what Iris uses', async () => {
    expect(await t3Code().readThreads(t3Folder)).toEqual({
      ok: true,
      threads: [
        {
          id: 't-port',
          title: 'Hermit Purple page port',
          project: 'Iris',
          status: 'running',
          runId: 'run-2',
          request: { id: 'request-7', at: '2026-12-03T11:02:43.176Z' },
          moreToCome: false,
          subagent: false,
          link: 'https://app.t3.codes/threads/env-1/t-port',
        },
        {
          id: 't-lag',
          title: 'Fix laggy back navigation',
          // Its project isn't among T3 Code's.
          project: '',
          status: 'completed',
          runId: 'run-8',
          endedAt: '2026-12-03T10:56:51.646Z',
          moreToCome: true,
          subagent: false,
          link: 'https://app.t3.codes/threads/env-1/t-lag',
        },
        {
          id: 't-helper',
          title: 'Look for the bug',
          project: 'Iris',
          status: 'failed',
          runId: 'run-1',
          endedAt: '2026-12-03T10:41:28.432Z',
          error: 'API Error: overloaded',
          moreToCome: false,
          subagent: true,
          startedBy: 't-port',
          link: 'https://app.t3.codes/threads/env-1/t-helper',
        },
      ],
    });
  });

  it('gives a request only when it’s the user’s to answer, now', async () => {
    const [port, , helper] = SHELL.threads as Record<string, unknown>[];
    // Each thread by name, the request it has, and how it stands.
    const asking = (
      id: string,
      thread: object | undefined,
      request: object,
      fields: object = {},
    ) => ({
      ...thread,
      id,
      pendingRuntimeRequest: {
        id: `request-${id}`,
        createdAt: '2026-12-11T09:36:59.101Z',
        blocking: true,
        ...request,
      },
      ...fields,
    });
    const working = { status: 'running', activityRunStatus: 'running' };
    answer.body = {
      ...SHELL,
      threads: [
        asking('approval', port, { kind: 'command' }),
        asking('signing-in', port, { kind: 'auth_refresh' }),
        asking(
          'left-open',
          port,
          { kind: 'user_input', blocking: false },
          {
            status: 'queued',
          },
        ),
        asking('moved-on', port, { kind: 'user_input', blocking: false }),
        asking('helper-approval', helper, { kind: 'command' }, working),
        asking('helper-question', helper, { kind: 'user_input' }, working),
        asking(
          'helper-secret',
          helper,
          { kind: 'user_input', userOnly: true },
          working,
        ),
        asking(
          'helper-ended',
          helper,
          { kind: 'command' },
          {
            activityRunStatus: null,
          },
        ),
      ],
    };
    const read = await t3Code().readThreads(t3Folder);
    if (!read.ok) throw new Error(read.problem);
    expect(
      read.threads.filter((thread) => thread.request).map(({ id }) => id),
    ).toEqual(['approval', 'left-open', 'helper-approval', 'helper-secret']);
  });

  it('says which threads the user has settled', async () => {
    answer.body = {
      ...SHELL,
      threads: [
        { ...(SHELL.threads[1] as object), settledOverride: 'settled' },
        { ...(SHELL.threads[1] as object), settledOverride: null },
      ],
    };
    const read = await t3Code().readThreads(t3Folder);
    if (!read.ok) throw new Error(read.problem);
    expect(read.threads.map(({ settled }) => settled)).toEqual([
      true,
      undefined,
    ]);
  });

  it('asks for a read-only pass once, and uses it for every read', async () => {
    const t3 = t3Code();
    await t3.readThreads(t3Folder);
    await t3.readThreads(t3Folder);
    expect(asked()).toEqual([
      'auth session issue --scope orchestration:read --ttl 24h --label "Iris thread watch" --token-only',
    ]);
    expect(requests).toEqual([
      {
        url: '/api/orchestration/shell?omitIdleSubagents=1&omitOlderSettled=1',
        pass: 'Bearer pass-one',
        protocol: '2',
      },
      {
        url: '/api/orchestration/shell?omitIdleSubagents=1&omitOlderSettled=1',
        pass: 'Bearer pass-one',
        protocol: '2',
      },
    ]);
  });

  it('asks for a new pass when T3 Code turns the old one down, at most once a minute', async () => {
    // Only the clock is stood in for, so "a minute later" needs no waiting.
    vi.useFakeTimers({ toFake: ['Date'] });
    const t3 = t3Code();
    await t3.readThreads(t3Folder);
    // T3 Code ends the pass (it hands out another from now on).
    setPass('pass-two');
    expect(await t3.readThreads(t3Folder)).toEqual({
      ok: false,
      problem: "T3 Code turned down Iris's read-only pass (HTTP 401).",
    });
    expect(asked()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 61_000);
    expect(await t3.readThreads(t3Folder)).toMatchObject({ ok: true });
    expect(asked()).toHaveLength(2);
    expect(requests.at(-1)?.pass).toBe('Bearer pass-two');
  });

  it('asks for a new pass when T3 Code has been started again', async () => {
    const t3 = t3Code();
    await t3.readThreads(t3Folder);
    writeRuntime({ startedAt: '2026-12-03T12:00:00.000Z' });
    expect(await t3.readThreads(t3Folder)).toMatchObject({ ok: true });
    expect(asked()).toHaveLength(2);
  });

  it('says T3 Code isn’t running when it has left no details, or its process has gone', async () => {
    const notRunning = {
      ok: false,
      problem: `T3 Code isn't running on the PC (Iris looks for it in ${t3Folder}).`,
    };
    // A process id nothing has: far above any Windows gives out.
    writeRuntime({ pid: 4_000_000_000 });
    expect(await t3Code().readThreads(t3Folder)).toEqual(notRunning);
    fs.rmSync(path.join(t3Folder, 'userdata', 'server-runtime.json'));
    expect(await t3Code().readThreads(t3Folder)).toEqual(notRunning);
    expect(
      await t3Code().readThreads(path.join(t3Folder, 'nowhere')),
    ).toMatchObject({ ok: false });
    // Never asked for a pass, nor sent one.
    expect(asked()).toEqual([]);
    expect(requests).toEqual([]);
  });

  it('says T3 Code isn’t running when nothing answers at its address', async () => {
    const t3 = t3Code();
    await t3.readThreads(t3Folder);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(await t3.readThreads(t3Folder)).toEqual({
      ok: false,
      problem: `T3 Code isn't running on the PC (Iris looks for it in ${t3Folder}).`,
    });
    // Listening again, for `afterEach` to close.
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve()),
    );
  });

  it('never sends its pass to an address that isn’t this PC', async () => {
    writeRuntime({ origin: 'http://198.51.100.7:3773' });
    expect(await t3Code().readThreads(t3Folder)).toEqual({
      ok: false,
      problem:
        "T3 Code says its address is http://198.51.100.7:3773, which isn't this PC, so Iris won't send its pass there.",
    });
    expect(asked()).toEqual([]);
  });

  it('says so when T3 Code’s command is missing or gives no pass', async () => {
    fs.writeFileSync(path.join(t3Folder, 'bin', 'token.txt'), '');
    expect(await t3Code().readThreads(t3Folder)).toEqual({
      ok: false,
      problem:
        "T3 Code wouldn't give Iris a read-only pass to its threads (its `t3 auth session issue` command failed). Iris asks again in a minute.",
    });
    fs.rmSync(path.join(t3Folder, 'bin', 't3.cmd'));
    expect(await t3Code().readThreads(t3Folder)).toEqual({
      ok: false,
      problem: `T3 Code's command isn't where Iris looks for it (${path.join(t3Folder, 'bin', 't3.cmd')}), so Iris can't ask it for its threads.`,
    });
    expect(requests).toEqual([]);
  });

  it('says so when T3 Code answers with something it can’t read', async () => {
    const t3 = t3Code();
    answer = { status: 400, body: {} };
    expect(await t3.readThreads(t3Folder)).toEqual({
      ok: false,
      problem:
        "T3 Code answered Iris's question about its threads with HTTP 400. It may have been updated to something this Iris doesn't know.",
    });
    answer = { status: 200, body: { threads: 'none' } };
    expect(await t3.readThreads(t3Folder)).toEqual({
      ok: false,
      problem:
        "T3 Code's answer about its threads isn't one this Iris can read. It may have been updated to something this Iris doesn't know.",
    });
  });
});

describe('settling a T3 Code thread', () => {
  // The made-up server's WebSocket (`/ws`), each request sent over it, and
  // how it answers one, as T3 Code 0.1.13's code does.
  let sockets: WebSocketServer;
  let sent: { id: string }[];
  let reply: (request: { id: string }) => unknown;

  beforeEach(() => {
    sent = [];
    reply = (request) => ({
      _tag: 'Exit',
      requestId: request.id,
      exit: { _tag: 'Success', value: { sequence: 7 } },
    });
    sockets = new WebSocketServer({ noServer: true });
    server.on('upgrade', (request, socket, head) => {
      const current = fs
        .readFileSync(path.join(t3Folder, 'bin', 'token.txt'), 'utf8')
        .trim();
      if (
        request.url !== '/ws?orchestrationProtocol=2' ||
        request.headers.authorization !== `Bearer ${current}`
      ) {
        socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
        return;
      }
      sockets.handleUpgrade(request, socket, head, (client) =>
        client.on('message', (data) => {
          const got = JSON.parse(String(data)) as { id: string };
          sent.push(got);
          // With a Pong first, as T3 Code sends every 20 s.
          client.send(JSON.stringify([{ _tag: 'Pong' }, reply(got)]));
        }),
      );
    });
  });

  afterEach(() => sockets.close());

  it('reads the provider catalog with the read pass and drops unrelated config', async () => {
    reply = ({ id }) => ({
      _tag: 'Exit',
      requestId: id,
      exit: {
        _tag: 'Success',
        value: {
          settings: { secret: 'private' },
          providers: [
            {
              instanceId: 'demo',
              auth: { status: 'authenticated', email: 'private' },
              models: [],
            },
          ],
        },
      },
    });
    const result = await t3Code().readProviders(t3Folder);
    expect(result).toMatchObject([{ instanceId: 'demo', authenticated: true }]);
    expect(JSON.stringify(result)).not.toContain('private');
    expect(sent).toMatchObject([{ tag: 'server.getConfig', payload: {} }]);
    expect(asked()[0]).toContain('orchestration:read');
  });

  it('sends T3 Code’s Settle with a short-lived pass that can', async () => {
    expect(await t3Code().settleThread(t3Folder, 't-lag')).toEqual({
      ok: true,
    });
    expect(sent).toEqual([
      {
        _tag: 'Request',
        id: '1',
        tag: 'orchestration.dispatchCommand',
        payload: {
          type: 'thread.settle',
          commandId: expect.stringMatching(/^iris:[\w-]+$/),
          threadId: 't-lag',
        },
        headers: [],
      },
    ]);
    expect(asked()).toEqual([
      'auth session issue --scope orchestration:operate --ttl 5m --label "Iris settle" --token-only',
    ]);
  });

  it('says why when T3 Code won’t, in its words', async () => {
    reply = (request) => ({
      _tag: 'Exit',
      requestId: request.id,
      exit: {
        _tag: 'Failure',
        cause: {
          _tag: 'Fail',
          error: {
            _tag: 'OrchestrationV2DispatchCommandError',
            commandType: 'thread.settle',
            message: 'Thread t-port is still running. Stop it before settling.',
          },
        },
      },
    });
    expect(await t3Code().settleThread(t3Folder, 't-port')).toEqual({
      ok: false,
      problem:
        "T3 Code wouldn't settle the thread: Thread t-port is still running. Stop it before settling.",
    });
  });

  it('says so when T3 Code turns its pass down, or isn’t running', async () => {
    // A command that hands out a pass the server doesn't take.
    fs.writeFileSync(
      path.join(t3Folder, 'bin', 't3.cmd'),
      '@echo off\r\necho not-the-pass\r\n',
    );
    expect(await t3Code().settleThread(t3Folder, 't-lag')).toEqual({
      ok: false,
      problem:
        "T3 Code turned down Iris's pass to settle the thread (HTTP 401).",
    });
    fs.rmSync(path.join(t3Folder, 'userdata', 'server-runtime.json'));
    expect(await t3Code().settleThread(t3Folder, 't-lag')).toEqual({
      ok: false,
      problem: `T3 Code isn't running on the PC (Iris looks for it in ${t3Folder}).`,
    });
    expect(sent).toEqual([]);
  });

  it('puts a message into a working thread’s turn, as T3 Code’s steer', async () => {
    expect(
      await t3Code().messageThread(
        t3Folder,
        { id: 't-port', runId: 'run-2' },
        'Please pause.',
      ),
    ).toEqual({ ok: true });
    expect(sent).toEqual([
      {
        _tag: 'Request',
        id: '1',
        tag: 'orchestration.dispatchCommand',
        payload: {
          type: 'message.dispatch',
          commandId: expect.stringMatching(/^iris:[\w-]+$/),
          createdBy: 'user',
          creationSource: 'web',
          threadId: 't-port',
          messageId: expect.stringMatching(/^[\w-]+$/),
          text: 'Please pause.',
          attachments: [],
          deliveryIntent: 'steer',
          dispatchMode: { type: 'steer_active', targetRunId: 'run-2' },
        },
        headers: [],
      },
    ]);
    expect(asked()).toEqual([
      'auth session issue --scope orchestration:operate --ttl 5m --label "Iris pause request" --token-only',
    ]);
    // And why not, in T3 Code's words, when it won't.
    reply = (request) => ({
      _tag: 'Exit',
      requestId: request.id,
      exit: {
        _tag: 'Failure',
        cause: { _tag: 'Fail', error: { message: 'Run run-2 has ended.' } },
      },
    });
    expect(
      await t3Code().messageThread(
        t3Folder,
        { id: 't-port', runId: 'run-2' },
        'Please pause.',
      ),
    ).toEqual({
      ok: false,
      problem:
        "T3 Code wouldn't pass Iris's message on to the thread: Run run-2 has ended.",
    });
  });
});

describe("reading a T3 Code thread's latest messages", () => {
  // The made-up command answers anything with what's in `shown.json`.
  const answerWith = (shown: string) => {
    fs.writeFileSync(path.join(t3Folder, 'bin', 'shown.json'), shown);
    fs.writeFileSync(
      path.join(t3Folder, 'bin', 't3.cmd'),
      '@echo off\r\necho %*>>"%~dp0asked.log"\r\ntype "%~dp0shown.json"\r\n',
    );
  };

  it("asks T3 Code's command, and keeps each message's role and text", async () => {
    answerWith(
      JSON.stringify({
        thread: { threadId: 't-port', status: 'running' },
        messages: [
          { role: 'user', runId: 'run-2', text: 'Render the clips.' },
          { role: 'assistant', runId: 'run-2', text: 'Queued clip 4 of 6.' },
          'not a message',
        ],
      }),
    );
    expect(await t3Code().threadMessages(t3Folder, 't-port', 3)).toEqual([
      { role: 'user', text: 'Render the clips.' },
      { role: 'assistant', text: 'Queued clip 4 of 6.' },
    ]);
    expect(asked()).toEqual(['thread show "t-port" --messages 3 --json']);
  });

  it("gives none when the answer can't be read, or the id isn't one of T3 Code's", async () => {
    answerWith('T3 Code has moved or been removed.');
    expect(
      await t3Code().threadMessages(t3Folder, 't-port', 3),
    ).toBeUndefined();
    // An id that could break out of the command line is never run.
    expect(
      await t3Code().threadMessages(t3Folder, 't" & echo hacked & "', 3),
    ).toBeUndefined();
    expect(asked()).toHaveLength(1);
  });
});
