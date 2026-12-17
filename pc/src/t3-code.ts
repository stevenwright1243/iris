// The T3 Code part of the real Windows port: reading its threads from the
// T3 Code running on this PC.
//
// T3 Code's server answers on this PC only to a caller with a pass (a
// bearer token). Iris asks T3 Code's own command for one that can only read
// (`t3 auth session issue --scope orchestration:read`), keeps it in memory,
// never on disk, and sends it nowhere but that server on this PC. With it,
// one request (`GET /api/orchestration/shell`) gives every project's
// threads. T3 Code's command line has no such list: its `t3 thread list`
// takes one project at a time, and nothing lists the projects.
//
// Settling a thread (the user's Settle on the phone) needs a pass that can
// change threads (`orchestration:operate`): one is asked for each time,
// lasting five minutes, and used for one command, `thread.settle`, sent
// over T3 Code's WebSocket (`/ws`) as its apps send it. The command line
// has no Settle.
//
// The one message Iris ever writes into a thread (the request to pause
// before a graceful Stop AI, the user's choice, 2026-12-05) goes the same
// way, as `message.dispatch` steering the run under way: the command line's
// `thread send` reaches a busy thread only after its turn. A thread's
// latest messages (for the thread watch to
// see whether one that finished ended on a question) are read with the
// command line (`thread show`).
//
// Neither is a documented interface (T3 Code's own apps use them), so an
// update to T3 Code may change them: whatever goes wrong comes back as a
// problem in words for the user, never an exception. Found by trial against
// T3 Code 0.1.13 (2026-12-03); Settle read from its server's code
// (2026-12-04).
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocket } from 'ws';
import type {
  T3Thread,
  ThreadMessage,
  ThreadSettled,
  ThreadsRead,
  WindowsPort,
} from './windows-port';

// How long a pass lasts before T3 Code ends it by itself; Iris asks for a
// new one when it's turned down. Nothing ends one early, so each start of
// the PC app leaves one behind until then (in T3 Code's list of sessions,
// named as below).
const PASS_TTL = '24h';
const PASS_LABEL = 'Iris thread watch';

// How long to wait before asking for another pass after one couldn't be had
// or was turned down, so a T3 Code that keeps refusing isn't asked every few
// seconds (each asking starts T3 Code's command, and leaves a session).
const ASK_AGAIN_MS = 60_000;

// How long T3 Code's command and its server may take to answer.
const COMMAND_MS = 20_000;
const REQUEST_MS = 10_000;

const CMD = path.join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'cmd.exe',
);

// A pass, and the server it's for: T3 Code started again is another server.
interface Pass {
  origin: string;
  startedAt: string;
  token: string;
}

// What T3 Code's server writes about itself while it runs.
interface Runtime {
  origin: string;
  startedAt: string;
  pid: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined;

// A JSON file's contents, or undefined if it's missing or isn't JSON.
const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

// Whether a process with this id is running. (Signal 0 ends nothing: it
// only asks. Not being allowed to ask, EPERM, still means it's there.)
const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

// Whether an address is this PC's own (`localhost`, 127.0.0.1): the only
// place a pass is ever sent.
const isThisPc = (origin: string) => {
  try {
    const { protocol, hostname } = new URL(origin);
    return (
      protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)
    );
  } catch {
    return false;
  }
};

// What a pass is asked for with: what it may do (`scope`), how long it
// lasts and its name in T3 Code's list of sessions.
interface PassKind {
  scope: string;
  ttl: string;
  label: string;
}

// The pass the thread watch keeps: it can only read.
const READ_PASS: PassKind = {
  scope: 'orchestration:read',
  ttl: PASS_TTL,
  label: PASS_LABEL,
};

// The pass for settling a thread: it can change T3 Code's threads (start
// and message them too), so it's asked for only on the user's Settle, used
// once, never kept, and lasts five minutes.
const SETTLE_PASS: PassKind = {
  scope: 'orchestration:operate',
  ttl: '5m',
  label: 'Iris settle',
};

// The same kind of pass, for the one message Iris ever writes into a
// thread: the request to pause before a graceful Stop AI.
const PAUSE_PASS: PassKind = {
  scope: 'orchestration:operate',
  ttl: '5m',
  label: 'Iris pause request',
};

// Asks T3 Code's command for a pass; undefined if it gave none.
const askForPass = (t3Command: string, { scope, ttl, label }: PassKind) =>
  new Promise<string | undefined>((resolve) => {
    execFile(
      CMD,
      // As real-windows-port.ts starts a command: `/s /c "<command>"` takes
      // the outer quotes off and changes nothing else.
      [
        '/d',
        '/s',
        '/c',
        `""${t3Command}" auth session issue --scope ${scope} --ttl ${ttl} --label "${label}" --token-only"`,
      ],
      {
        windowsHide: true,
        windowsVerbatimArguments: true,
        timeout: COMMAND_MS,
      },
      (error, stdout) => {
        // The pass is the last line it prints: one word, no spaces.
        const token = stdout.trim().split(/\r?\n/).at(-1)?.trim();
        resolve(error || !token || /\s/.test(token) ? undefined : token);
      },
    );
  });

// Whether what a thread is asking for (`request`) is for the user to give,
// now: the rules T3 Code's own notifications go by (read from its server's
// code, 2026-12-11).
const isForUser = (
  thread: Record<string, unknown>,
  request: Record<string, unknown>,
  subagent: boolean,
): boolean => {
  // The agent's program signing in again by itself.
  if (request.kind === 'auth_refresh') {
    return false;
  }
  // `blocking` false: its run ended with the question still open (T3 Code
  // was restarted, say), so it waits on the user unless it's at work again.
  if (
    request.blocking === false &&
    ['preparing', 'starting', 'running'].includes(String(thread.status))
  ) {
    return false;
  }
  if (!subagent) {
    return true;
  }
  // A helper's question goes to the thread that started it, unless only the
  // user can answer it (`userOnly`: a password, say); its approvals are the
  // user's. One left by a helper that's no longer on a run is nobody's.
  return (
    (request.kind !== 'user_input' || request.userOnly === true) &&
    thread.activityRunStatus !== null
  );
};

// One thread as T3 Code's server gives it, reduced to what Iris uses;
// undefined for an entry that isn't a thread this version can read.
const threadFrom = (
  given: unknown,
  projects: ReadonlyMap<string, string>,
  environmentId: string | undefined,
): T3Thread | undefined => {
  if (!isObject(given)) {
    return undefined;
  }
  const id = textOf(given.id);
  const status = textOf(given.status);
  if (!id || !status) {
    return undefined;
  }
  const lineage = isObject(given.lineage) ? given.lineage : {};
  const subagent = lineage.relationshipToParent === 'subagent';
  const startedBy = textOf(lineage.parentThreadId);
  const request =
    isObject(given.pendingRuntimeRequest) &&
    isForUser(given, given.pendingRuntimeRequest, subagent)
      ? given.pendingRuntimeRequest
      : undefined;
  const requestId = request && textOf(request.id);
  const runId = textOf(given.latestRunId);
  const endedAt = textOf(given.latestRunCompletedAt);
  const error = textOf(given.lastError);
  return {
    id,
    title: textOf(given.title) ?? 'Untitled thread',
    project: projects.get(textOf(given.projectId) ?? '') ?? '',
    status,
    // `...(a && { b })`: adds the field only when there's a value for it.
    ...(runId && { runId }),
    ...(endedAt && { endedAt }),
    ...(error && { error }),
    ...(request &&
      requestId && {
        request: { id: requestId, at: textOf(request.createdAt) ?? '' },
      }),
    moreToCome:
      (Array.isArray(given.pendingBackgroundTasks) &&
        given.pendingBackgroundTasks.length > 0) ||
      given.blockedOnThreadWait === true,
    subagent,
    ...(subagent && startedBy && { startedBy }),
    ...(given.settledOverride === 'settled' && { settled: true as const }),
    ...(environmentId && {
      link: `https://app.t3.codes/threads/${environmentId}/${encodeURIComponent(id)}`,
    }),
  };
};

// The T3 Code server running on this PC, from what it writes about itself
// in its folder; or why there's none Iris will talk to, in words for the
// user.
const runningServer = (
  t3Folder: string,
): { runtime: Runtime; userdata: string } | { problem: string } => {
  const notRunning = {
    problem: `T3 Code isn't running on the PC (Iris looks for it in ${t3Folder}).`,
  };
  const userdata = path.join(t3Folder, 'userdata');
  const saved = readJson(path.join(userdata, 'server-runtime.json'));
  if (!isObject(saved)) {
    return notRunning;
  }
  const origin = textOf(saved.origin);
  const startedAt = textOf(saved.startedAt);
  const pid = saved.pid;
  // The file outlives a T3 Code that was ended by force: its process must
  // be there too, before a pass is asked for.
  if (!origin || !startedAt || typeof pid !== 'number' || !isRunning(pid)) {
    return notRunning;
  }
  if (!isThisPc(origin)) {
    return {
      problem: `T3 Code says its address is ${origin}, which isn't this PC, so Iris won't send its pass there.`,
    };
  }
  return { runtime: { origin, startedAt, pid }, userdata };
};

// The first `message` (words) found in T3 Code's account of a failure,
// however deep it's kept; undefined if there's none.
const messageIn = (value: unknown, depth = 0): string | undefined => {
  if (depth > 6 || typeof value !== 'object' || value === null) {
    return undefined;
  }
  if (
    !Array.isArray(value) &&
    textOf((value as { message?: unknown }).message)
  ) {
    return (value as { message: string }).message;
  }
  for (const inner of Object.values(value)) {
    const found = messageIn(inner, depth + 1);
    if (found) {
      return found;
    }
  }
  return undefined;
};

// What a command sent to T3 Code is for, in the words its problems are told
// in: "to settle the thread", "the thread may not be settled", "it settled
// the thread", "wouldn't settle the thread".
interface Task {
  to: string;
  mayNot: string;
  whether: string;
  wouldnt: string;
}

const SETTLE: Task = {
  to: 'settle the thread',
  mayNot: 'the thread may not be settled',
  whether: 'it settled the thread',
  wouldnt: "wouldn't settle the thread",
};

const ASK_TO_PAUSE: Task = {
  to: 'ask the thread to pause',
  mayNot: 'the thread may not have been asked to pause',
  whether: 'it passed the message on',
  wouldnt: "wouldn't pass Iris's message on to the thread",
};

// Sends one of T3 Code's own commands (Settle; a message into a thread's
// turn) over its WebSocket, as its apps do (one request in Effect RPC's
// JSON: `Request` out, `Exit` back), and says how it went. Never rejects.
const dispatchOver = (
  origin: string,
  token: string,
  command: Record<string, unknown>,
  task: Task,
) =>
  new Promise<ThreadSettled>((resolve) => {
    const address = new URL('/ws?orchestrationProtocol=2', origin);
    address.protocol = 'ws:';
    const socket = new WebSocket(address, {
      headers: { Authorization: `Bearer ${token}` },
    });
    let answered = false;
    // The first outcome wins; the connection is closed after it.
    const done = (outcome: ThreadSettled) => {
      if (answered) {
        return;
      }
      answered = true;
      clearTimeout(timer);
      socket.terminate();
      resolve(outcome);
    };
    const timer = setTimeout(
      () =>
        done({
          ok: false,
          problem: `T3 Code didn't answer in time, so ${task.mayNot}.`,
        }),
      REQUEST_MS,
    );
    // Turned down before it opened (a pass T3 Code wouldn't take).
    socket.on('unexpected-response', (request, response) => {
      request.destroy();
      done({
        ok: false,
        problem: `T3 Code turned down Iris's pass to ${task.to} (HTTP ${response.statusCode}).`,
      });
    });
    socket.on('error', (error) =>
      done({
        ok: false,
        problem: `Iris couldn't reach T3 Code to ${task.to}: ${error.message}`,
      }),
    );
    socket.on('close', () =>
      done({
        ok: false,
        problem: `T3 Code closed the connection before saying whether ${task.whether}.`,
      }),
    );
    socket.on('open', () =>
      socket.send(
        JSON.stringify({
          _tag: 'Request',
          id: '1',
          tag: 'orchestration.dispatchCommand',
          payload: { ...command, commandId: `iris:${randomUUID()}` },
          headers: [],
        }),
      ),
    );
    socket.on('message', (data) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(data));
      } catch {
        return;
      }
      // A message may also be a list of them; anything but the answer
      // (T3 Code's `Pong` every 20 s) is let pass.
      for (const message of Array.isArray(parsed) ? parsed : [parsed]) {
        if (
          !isObject(message) ||
          message._tag !== 'Exit' ||
          message.requestId !== '1'
        ) {
          continue;
        }
        const exit = isObject(message.exit) ? message.exit : {};
        done(
          exit._tag === 'Success'
            ? { ok: true }
            : {
                ok: false,
                problem: `T3 Code ${task.wouldnt}: ${messageIn(exit) ?? 'it didn’t say why'}`,
              },
        );
        return;
      }
    });
  });

/** The T3 Code part of the real Windows port; it keeps one pass in memory. */
export const t3Code = (): Pick<
  WindowsPort,
  | 'readProviders'
  | 'readThreads'
  | 'settleThread'
  | 'messageThread'
  | 'threadMessages'
> => {
  let pass: Pass | undefined;
  // When a pass was last asked for, and what was wrong if it didn't work.
  let lastAsked = 0;
  let lastProblem: string | undefined;

  // The pass for `runtime`'s server: the one kept, or a new one; or (as
  // `problem`) why there's none.
  const passFor = async (
    runtime: Runtime,
    t3Folder: string,
  ): Promise<{ token: string } | { problem: string }> => {
    if (
      pass &&
      pass.origin === runtime.origin &&
      pass.startedAt === runtime.startedAt
    ) {
      return pass;
    }
    pass = undefined;
    if (lastProblem && Date.now() - lastAsked < ASK_AGAIN_MS) {
      return { problem: lastProblem };
    }
    lastAsked = Date.now();
    const t3Command = path.join(t3Folder, 'bin', 't3.cmd');
    if (!fs.existsSync(t3Command)) {
      lastProblem = `T3 Code's command isn't where Iris looks for it (${t3Command}), so Iris can't ask it for its threads.`;
      return { problem: lastProblem };
    }
    const token = await askForPass(t3Command, READ_PASS);
    if (!token) {
      lastProblem =
        "T3 Code wouldn't give Iris a read-only pass to its threads (its `t3 auth session issue` command failed). Iris asks again in a minute.";
      return { problem: lastProblem };
    }
    lastProblem = undefined;
    pass = { origin: runtime.origin, startedAt: runtime.startedAt, token };
    return pass;
  };

  // Sends one command that changes a thread, with a pass asked for just
  // for it (`kind`), used once.
  const change = async (
    t3Folder: string,
    kind: PassKind,
    command: Record<string, unknown>,
    task: Task,
  ): Promise<ThreadSettled> => {
    const server = runningServer(t3Folder);
    if ('problem' in server) {
      return { ok: false, problem: server.problem };
    }
    const t3Command = path.join(t3Folder, 'bin', 't3.cmd');
    if (!fs.existsSync(t3Command)) {
      return {
        ok: false,
        problem: `T3 Code's command isn't where Iris looks for it (${t3Command}), so Iris can't ask it to ${task.to}.`,
      };
    }
    const token = await askForPass(t3Command, kind);
    if (!token) {
      return {
        ok: false,
        problem: `T3 Code wouldn't give Iris a pass to ${task.to} (its \`t3 auth session issue\` command failed).`,
      };
    }
    return dispatchOver(server.runtime.origin, token, command, task);
  };

  return {
    readProviders: async (folder) => {
      const server = runningServer(folder);
      if ('problem' in server) return;
      const held = await passFor(server.runtime, folder);
      if ('problem' in held) return;
      return readProviders(server.runtime.origin, held.token);
    },
    settleThread: (t3Folder, threadId) =>
      change(
        t3Folder,
        SETTLE_PASS,
        { type: 'thread.settle', threadId },
        SETTLE,
      ),
    // T3 Code's "steer": the message joins the run under way, as one the
    // user types into a busy thread does. The fields are those its own web
    // app sends (read from its server's code, and tried, 2026-12-05).
    messageThread: (t3Folder, thread, text) =>
      change(
        t3Folder,
        PAUSE_PASS,
        {
          type: 'message.dispatch',
          createdBy: 'user',
          creationSource: 'web',
          threadId: thread.id,
          messageId: randomUUID(),
          text,
          attachments: [],
          deliveryIntent: 'steer',
          dispatchMode: { type: 'steer_active', targetRunId: thread.runId },
        },
        ASK_TO_PAUSE,
      ),
    threadMessages: (t3Folder, threadId, count) =>
      new Promise<ThreadMessage[] | undefined>((resolve) => {
        const t3Command = path.join(t3Folder, 'bin', 't3.cmd');
        // The id goes into a command line: only one made of the characters
        // T3 Code's ids have is let through.
        if (!fs.existsSync(t3Command) || !/^[\w:.-]+$/.test(threadId)) {
          resolve(undefined);
          return;
        }
        execFile(
          CMD,
          [
            '/d',
            '/s',
            '/c',
            `""${t3Command}" thread show "${threadId}" --messages ${Math.floor(count)} --json"`,
          ],
          {
            windowsHide: true,
            windowsVerbatimArguments: true,
            timeout: COMMAND_MS,
            // A long message or three: more than the default 1 MB at times.
            maxBuffer: 16 * 1024 * 1024,
          },
          (error, stdout) => {
            if (error) {
              resolve(undefined);
              return;
            }
            try {
              const shown = JSON.parse(stdout) as { messages?: unknown };
              const messages = Array.isArray(shown.messages)
                ? shown.messages
                : [];
              resolve(
                messages.flatMap((each: unknown) =>
                  isObject(each) &&
                  typeof each.role === 'string' &&
                  typeof each.text === 'string'
                    ? [{ role: each.role, text: each.text }]
                    : [],
                ),
              );
            } catch {
              resolve(undefined);
            }
          },
        );
      }),
    readThreads: async (t3Folder): Promise<ThreadsRead> => {
      const notRunning = {
        ok: false as const,
        problem: `T3 Code isn't running on the PC (Iris looks for it in ${t3Folder}).`,
      };
      const server = runningServer(t3Folder);
      if ('problem' in server) {
        return { ok: false, problem: server.problem };
      }
      const { runtime, userdata } = server;
      const { origin } = runtime;
      try {
        // Twice at most: a pass turned down (T3 Code ended it) is dropped
        // and a new one asked for, once.
        for (let attempt = 0; attempt < 2; attempt++) {
          const held = await passFor(runtime, t3Folder);
          if ('problem' in held) {
            return { ok: false, problem: held.problem };
          }
          // Left out, to keep the answer small: helper threads that are
          // idle, and old threads the user has put away.
          const response = await fetch(
            new URL(
              '/api/orchestration/shell?omitIdleSubagents=1&omitOlderSettled=1',
              origin,
            ),
            {
              headers: {
                Authorization: `Bearer ${held.token}`,
                // Which version of its answer T3 Code is asked for.
                'x-t3-orchestration-protocol': '2',
              },
              // Gives up after this long (the request then rejects).
              signal: AbortSignal.timeout(REQUEST_MS),
            },
          );
          if (response.status === 401 || response.status === 403) {
            pass = undefined;
            lastProblem = `T3 Code turned down Iris's read-only pass (HTTP ${response.status}).`;
            // Read and dropped, so the connection is free again.
            await response.arrayBuffer();
            continue;
          }
          if (!response.ok) {
            await response.arrayBuffer();
            return {
              ok: false,
              problem: `T3 Code answered Iris's question about its threads with HTTP ${response.status}. It may have been updated to something this Iris doesn't know.`,
            };
          }
          const body: unknown = await response.json();
          if (!isObject(body) || !Array.isArray(body.threads)) {
            return {
              ok: false,
              problem:
                "T3 Code's answer about its threads isn't one this Iris can read. It may have been updated to something this Iris doesn't know.",
            };
          }
          const projects = new Map<string, string>();
          const roots: { id: string; name: string; root: string }[] = [];
          for (const project of Array.isArray(body.projects)
            ? body.projects
            : []) {
            if (isObject(project) && textOf(project.id)) {
              projects.set(project.id as string, textOf(project.title) ?? '');
              const root = textOf(project.workspaceRoot);
              if (
                root &&
                /^[A-Za-z]:[\\/]/.test(root) &&
                !project.archivedAt &&
                !project.deletedAt
              )
                roots.push({
                  id: project.id as string,
                  name: textOf(project.title) ?? path.basename(root),
                  root,
                });
            }
          }
          // T3 Code's name for this PC, which a thread's page address has.
          let environmentId: string | undefined;
          try {
            const id = fs
              .readFileSync(path.join(userdata, 'environment-id'), 'utf8')
              .trim();
            environmentId = /^[\w-]+$/.test(id) ? id : undefined;
          } catch {
            // No link, then.
          }
          return {
            ok: true,
            ...(roots.length > 0 && { projects: roots }),
            // `flatMap`: each entry gives a list of none or one thread.
            threads: body.threads.flatMap((given) => {
              const thread = threadFrom(given, projects, environmentId);
              return thread ? [thread] : [];
            }),
          };
        }
        return {
          ok: false,
          problem: lastProblem ?? notRunning.problem,
        };
      } catch (error) {
        // Nothing answering at its address: it has just been closed, or is
        // still starting.
        const cause = error instanceof Error ? error.cause : undefined;
        if (isObject(cause) && cause.code === 'ECONNREFUSED') {
          return notRunning;
        }
        return {
          ok: false,
          problem: `Iris couldn't read T3 Code's threads: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
  };
};

// Use the thread watch's read-only pass. Discard every other config field,
// including accounts and secret references, before crossing the Windows port.
function readProviders(origin: string, token: string) {
  return new Promise<unknown>((resolve) => {
    const url = new URL('/ws?orchestrationProtocol=2', origin);
    url.protocol = 'ws:';
    const socket = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` },
      maxPayload: 16 * 1024 * 1024,
    });
    const timer = setTimeout(() => done(), REQUEST_MS);
    function done(value?: unknown) {
      clearTimeout(timer);
      resolve(value);
      socket.terminate();
    }
    socket.on('error', () => done());
    socket.on('close', () => done());
    socket.on('open', () =>
      socket.send(
        JSON.stringify({
          _tag: 'Request',
          id: '1',
          tag: 'server.getConfig',
          payload: {},
          headers: [],
        }),
      ),
    );
    socket.on('message', (data) => {
      try {
        const response: unknown = JSON.parse(String(data));
        for (const message of Array.isArray(response) ? response : [response]) {
          if (
            !isObject(message) ||
            message._tag !== 'Exit' ||
            message.requestId !== '1'
          )
            continue;
          const exit = message.exit;
          if (
            !isObject(exit) ||
            exit._tag !== 'Success' ||
            !isObject(exit.value)
          )
            return done();
          const providers = exit.value.providers;
          if (!Array.isArray(providers)) return done();
          done(
            providers
              .filter(isObject)
              .map(
                ({
                  instanceId,
                  status,
                  enabled,
                  installed,
                  auth,
                  checkedAt,
                  models,
                  modelsRetained,
                  modelsIncomplete,
                }) => ({
                  instanceId,
                  status,
                  enabled,
                  installed,
                  authenticated:
                    isObject(auth) && auth.status === 'authenticated',
                  checkedAt,
                  models,
                  modelsRetained,
                  modelsIncomplete,
                }),
              ),
          );
        }
      } catch {
        done();
      }
    });
  });
}
