// Seam 1: the PC app's server, driven the way the phone app drives it. Each
// test starts the real server on localhost with Iris core behind it, a fake
// Windows port that answers "who is calling" as the test chooses, and a
// temporary data folder (test-data-folder.ts).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { dataFolder, prepareFolder } from './app-data';
import { createIrisCore, type IrisCore } from './iris-core';
import { startServer, type RunningServer } from './server';
import type { ProcessInfo, TailnetDevice, WindowsPort } from './windows-port';

const CONTRACT = path.join(import.meta.dirname, '..', '..', 'contract');
const example = (name: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(CONTRACT, name), 'utf8'));

const PHONE: TailnetDevice = { id: 'nPhone1CNTRL', name: 'stevens-s24' };
const LAPTOP: TailnetDevice = { id: 'nLaptop1CNTRL', name: 'laptop' };

// The projects behind the contract's full-state example, saved out of order
// and with a field this version doesn't know, as a hand-edited file might be.
const PROJECTS = [
  {
    id: 'p-hermit-purple',
    name: 'Hermit Purple',
    folder: 'C:\\AI\\hermit-purple',
    command: 'npm run dev',
    order: 1,
    colour: 'purple',
  },
  {
    id: 'p-mobile-novels',
    name: 'mobile novels',
    folder: 'C:\\AI\\mobile-novels',
    command: 'npm start',
    order: 0,
  },
];

// A process running on the PC, with only the fields a test cares about.
let nextId = 1000;
const aProcess = (fields: Partial<ProcessInfo>): ProcessInfo => ({
  id: nextId++,
  parentId: 4,
  created: 1_700_000_000_000,
  ...fields,
});

// What runs on the PC unless a test says otherwise: mobile novels' dev
// server (started by npm's shim, so its folder is in the command line), and
// things that have nothing to do with any project.
const NOVELS_SERVER = aProcess({
  path: 'C:\\Program Files\\nodejs\\node.exe',
  commandLine:
    '"node" "C:\\AI\\mobile-novels\\node_modules\\.bin\\\\..\\vite\\bin\\vite.js"',
});
const ELSEWHERE = [
  aProcess({ path: 'C:\\Windows\\explorer.exe', commandLine: 'explorer.exe' }),
  aProcess({ commandLine: undefined }),
];

let folder: string;
let caller: TailnetDevice | undefined;
let processes: ProcessInfo[];
// Whether the process list can't be read just now.
let unreadable: boolean;
let core: IrisCore;
let server: RunningServer;

// Each wait for Iris core's next look at the process list.
let pollWaiters: (() => void)[] = [];

// Each command the fake port was asked to start, with its root process id
// and a way for the test to end it with an exit code.
interface Start {
  command: string;
  folder: string;
  logFile: string;
  id: number;
  exit: (code: number | null) => void;
}
let starts: Start[];
// Set when the next start should fail to start at all, with this reason.
let startFailure: string | undefined;

// The processes with a shown window, by id: whether it closes when asked
// (its process then ends) or is ignored.
let windowed: Map<number, 'closes' | 'ignores'>;
// Each request to close windows and to force-kill, with its process ids.
let closeRequests: number[][];
let kills: number[][];
// Processes a force-kill can't end (an elevated program, say).
let unkillable: Set<number>;
// Run once after the next force-kill (something starting meanwhile).
let afterKill: (() => void) | undefined;

// Ends the given processes and those below them, as a program closing its
// window ends its own helpers: by each process's parent id as listed now.
const killTrees = (ids: readonly number[]) => {
  const ending = new Set(ids);
  let grown = true;
  while (grown) {
    grown = false;
    for (const each of processes) {
      if (!ending.has(each.id) && ending.has(each.parentId)) {
        ending.add(each.id);
        grown = true;
      }
    }
  }
  processes = processes.filter((each) => !ending.has(each.id));
};

// The fake Windows port: whoever the test says is calling, whatever
// processes the test says are running, and starts, closes and kills it only
// records (closing and killing take the processes out of the list).
const windows: WindowsPort = {
  closeWindowsOf: async (ids) => {
    closeRequests.push([...ids]);
    const asked = ids.filter((id) => windowed.has(id));
    killTrees(asked.filter((id) => windowed.get(id) === 'closes'));
    return asked.length;
  },
  // Ends just the given processes, each only if still listed with the same
  // creation time, as the real port does.
  forceKill: async (given) => {
    kills.push(given.map(({ id }) => id));
    processes = processes.filter(
      (each) =>
        unkillable.has(each.id) ||
        !given.some(
          ({ id, created }) => id === each.id && created === each.created,
        ),
    );
    const then = afterKill;
    afterKill = undefined;
    then?.();
  },
  tailscaleAddress: async () => '127.0.0.1',
  whoIs: async () => caller,
  startCommand: async (command, folder, logFile) => {
    if (startFailure) {
      throw new Error(startFailure);
    }
    let exit: Start['exit'] = () => {};
    const exited = new Promise<number | null>((resolve) => (exit = resolve));
    const id = nextId++;
    starts.push({ command, folder, logFile, id, exit });
    return { id, exited };
  },
  listProcesses: async () => {
    const waiters = pollWaiters;
    pollWaiters = [];
    // Once Iris core has had the list (a moment after it's handed over).
    setTimeout(() => waiters.forEach((waiter) => waiter()), 0);
    if (unreadable) {
      throw new Error('PowerShell went away');
    }
    return processes;
  },
};

// Resolves once Iris core has looked at the process list `count` more times.
const polls = async (count = 1) => {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => pollWaiters.push(resolve));
  }
};

// How often Iris core looks at the fake process list: often, so tests are
// quick.
const POLL_MS = 5;
let startWindowMs: number;
// How long a stop waits for windows to close: short, so tests are quick.
let stopWaitMs: number;
const startCore = () =>
  createIrisCore(folder, windows, {
    pollMs: POLL_MS,
    startWindowMs,
    stopWaitMs,
  });

const writeSettings = (settings: object) =>
  fs.writeFileSync(
    path.join(folder, 'settings.json'),
    JSON.stringify(settings, null, 2),
  );

beforeEach(async () => {
  folder = dataFolder(path.join(os.homedir(), 'Documents'), process.env);
  prepareFolder(folder);
  writeSettings({ allowedPhone: PHONE, projects: PROJECTS });
  caller = PHONE;
  processes = [NOVELS_SERVER, ...ELSEWHERE];
  unreadable = false;
  windowed = new Map();
  closeRequests = [];
  kills = [];
  unkillable = new Set();
  afterKill = undefined;
  stopWaitMs = 50;
  starts = [];
  startFailure = undefined;
  startWindowMs = 15_000;
  core = startCore();
  server = await startServer({ core, windows, host: '127.0.0.1', port: 0 });
});

afterEach(async () => {
  // Puts back anything a test stood in for (`vi.spyOn`), e.g. the log.
  vi.restoreAllMocks();
  await server.close();
  core.close();
});

// Quits and starts the PC app's core and server again, so a settings change
// is read straight away, without waiting on the file watch.
const restart = async () => {
  await server.close();
  core.close();
  core = startCore();
  server = await startServer({ core, windows, host: '127.0.0.1', port: 0 });
};

const url = (route: string) => `http://127.0.0.1:${server.port}${route}`;

// Opens the live WebSocket. Resolves with the open socket and a way to wait
// for its next message, or with the HTTP status if the upgrade is refused.
const openLive = () =>
  new Promise<
    | { status: 'open'; socket: WebSocket; next: () => Promise<unknown> }
    | { status: number; body: unknown }
  >((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/live`);
    const messages: unknown[] = [];
    const waiting: ((message: unknown) => void)[] = [];
    socket.on('message', (data) => {
      const message: unknown = JSON.parse(String(data));
      const waiter = waiting.shift();
      if (waiter) {
        waiter(message);
      } else {
        messages.push(message);
      }
    });
    const next = () =>
      new Promise<unknown>((resolveNext) => {
        if (messages.length > 0) {
          resolveNext(messages.shift());
        } else {
          waiting.push(resolveNext);
        }
      });
    socket.on('open', () => resolve({ status: 'open', socket, next }));
    socket.on('unexpected-response', (_request, response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, body: JSON.parse(body) }),
      );
    });
    socket.on('error', reject);
  });

describe('the full state', () => {
  it('is the protocol version and the projects, in order', async () => {
    const response = await fetch(url('/state'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(example('full-state.json'));
  });

  it('comes first on the live WebSocket', async () => {
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    expect(await live.next()).toEqual(example('full-state.json'));
    live.socket.close();
  });

  it('comes again on the WebSocket after the settings file is edited', async () => {
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    writeSettings({
      allowedPhone: PHONE,
      projects: [{ ...PROJECTS[1], name: 'novels' }],
    });
    expect(await live.next()).toEqual({
      type: 'fullState',
      protocolVersion: 1,
      projects: [
        {
          id: 'p-mobile-novels',
          name: 'novels',
          folder: 'C:\\AI\\mobile-novels',
          command: 'npm start',
          order: 0,
          state: 'running',
        },
      ],
    });
    live.socket.close();
  });

  it('leaves out entries Iris can’t use, and the PC app’s log names them', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const novels = PROJECTS[1]!;
    writeSettings({
      allowedPhone: PHONE,
      projects: [
        novels,
        { id: 'p-broken', name: 'typo', command: 'npm start' },
        // Copied and pasted by hand: the same id as the first.
        { ...PROJECTS[0], id: novels.id, name: 'a copy' },
      ],
    });
    await restart();
    const response = await fetch(url('/state'));
    const state = (await response.json()) as { projects: { name: string }[] };
    expect(state.projects.map((project) => project.name)).toEqual([
      'mobile novels',
    ]);
    expect(log.mock.calls.map((call) => String(call[0]))).toEqual([
      expect.stringMatching(/project 2 \("typo"\).*no folder/),
      expect.stringMatching(/project 3 \("a copy"\).*same id/),
    ]);
  });

  it('stays as it was while the settings file is half-written', async () => {
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    // Mid-edit, as an editor may leave it for a moment.
    fs.writeFileSync(path.join(folder, 'settings.json'), '{ "allowedPhone": ');
    await new Promise((resolve) => setTimeout(resolve, 400));
    const response = await fetch(url('/state'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(example('full-state.json'));
    expect(
      fs.readdirSync(folder).some((name) => name.includes('.broken-')),
    ).toBe(false);
    // The edit finished: the next push is the finished file, not defaults.
    writeSettings({ allowedPhone: PHONE, projects: [PROJECTS[0]] });
    const next = (await live.next()) as { projects: { name: string }[] };
    expect(next.projects.map((project) => project.name)).toEqual([
      'Hermit Purple',
    ]);
    live.socket.close();
  });

  it('is read from the settings file when the PC app starts again', async () => {
    writeSettings({ allowedPhone: PHONE, projects: [PROJECTS[0]] });
    await restart();
    const response = await fetch(url('/state'));
    const state = (await response.json()) as { projects: { name: string }[] };
    expect(state.projects.map((project) => project.name)).toEqual([
      'Hermit Purple',
    ]);
  });
});

describe('a project’s running state', () => {
  // Each project's state by name, once Iris core has seen `running` (plus
  // the processes that belong to no project) as the PC's processes.
  const statesWhile = async (...running: Partial<ProcessInfo>[]) => {
    processes = [...running.map(aProcess), ...ELSEWHERE];
    await polls();
    const response = await fetch(url('/state'));
    const state = (await response.json()) as {
      projects: { name: string; state: string }[];
    };
    return Object.fromEntries(
      state.projects.map((project) => [project.name, project.state]),
    );
  };

  it('is stopped while no process belongs to its folder', async () => {
    expect(await statesWhile()).toEqual({
      'mobile novels': 'stopped',
      'Hermit Purple': 'stopped',
    });
  });

  it('is running while a program inside its folder runs', async () => {
    expect(
      await statesWhile({
        path: 'C:\\AI\\hermit-purple\\node_modules\\electron\\dist\\electron.exe',
        commandLine: 'electron.exe .',
      }),
    ).toEqual({ 'mobile novels': 'stopped', 'Hermit Purple': 'running' });
  });

  it('is running while a command line names a path inside its folder', async () => {
    expect(
      await statesWhile({
        path: 'C:\\Program Files\\nodejs\\node.exe',
        commandLine:
          '"C:\\Program Files\\nodejs\\node.exe" C:\\AI\\hermit-purple\\node_modules\\@electron-forge\\cli\\dist\\electron-forge.js start',
      }),
    ).toEqual({ 'mobile novels': 'stopped', 'Hermit Purple': 'running' });
  });

  it('is running whether Windows says the program’s path or not', async () => {
    // An elevated process's path is hidden; its command line still counts.
    expect(
      await statesWhile({
        commandLine: '"C:\\AI\\hermit-purple\\out\\Hermit Purple.exe"',
      }),
    ).toEqual({ 'mobile novels': 'stopped', 'Hermit Purple': 'running' });
  });

  // The same path, written the ways Windows' process list can show it.
  const spellings: [string, string][] = [
    ['in another case', 'node C:\\ai\\HERMIT-PURPLE\\server.js'],
    ['with doubled backslashes', 'node C:\\\\AI\\\\hermit-purple\\\\server.js'],
    ['with forward slashes', 'node C:/AI/hermit-purple/server.js'],
    ['in double quotes', 'node "C:\\AI\\hermit-purple\\server.js"'],
    ['in single quotes', "node 'C:\\AI\\hermit-purple\\server.js'"],
    ['as an option’s value', 'node --require=C:\\AI\\hermit-purple\\a.js'],
    ['through ..', 'node C:\\AI\\x\\..\\hermit-purple\\server.js'],
  ];
  for (const [how, commandLine] of spellings) {
    it(`matches a path written ${how}`, async () => {
      expect(await statesWhile({ commandLine })).toEqual({
        'mobile novels': 'stopped',
        'Hermit Purple': 'running',
      });
    });
  }

  it('matches a folder saved with a slash at the end or forward slashes', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: [
        { ...PROJECTS[0], folder: 'C:/AI/hermit-purple/' },
        { ...PROJECTS[1], folder: 'C:\\AI\\mobile-novels\\' },
      ],
    });
    await restart();
    expect(
      await statesWhile(
        { commandLine: 'node C:\\AI\\hermit-purple\\server.js' },
        { commandLine: 'node C:\\AI\\mobile-novels\\server.js' },
      ),
    ).toEqual({ 'mobile novels': 'running', 'Hermit Purple': 'running' });
  });

  it('matches a quoted path in a folder with a space in its name', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: [{ ...PROJECTS[1], folder: 'C:\\AI\\mobile novels' }],
    });
    await restart();
    expect(
      await statesWhile({
        commandLine: 'node "C:\\AI\\mobile novels\\server.js" --port 3000',
      }),
    ).toEqual({ 'mobile novels': 'running' });
    // Unquoted, the path is two arguments, neither inside the folder.
    expect(
      await statesWhile({
        commandLine: 'node C:\\AI\\mobile novels\\server.js',
      }),
    ).toEqual({ 'mobile novels': 'stopped' });
  });

  const outside: [string, Partial<ProcessInfo>][] = [
    [
      'a folder whose name starts the same',
      { commandLine: 'node C:\\AI\\hermit-purple-old\\server.js' },
    ],
    [
      'a path that leaves the folder through ..',
      { commandLine: 'node C:\\AI\\hermit-purple\\..\\other\\server.js' },
    ],
    [
      'the folder itself (an editor opened on it)',
      {
        path: 'C:\\Users\\steve\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe',
        commandLine: '"Code.exe" C:\\AI\\hermit-purple',
      },
    ],
    ['a relative path', { commandLine: 'node .\\server.js' }],
  ];
  for (const [what, process] of outside) {
    it(`isn’t running for ${what}`, async () => {
      expect(await statesWhile(process)).toEqual({
        'mobile novels': 'stopped',
        'Hermit Purple': 'stopped',
      });
    });
  }

  it('is pushed on the WebSocket when it changes, and only then', async () => {
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    const names = (message: unknown) =>
      Object.fromEntries(
        (
          message as { projects: { name: string; state: string }[] }
        ).projects.map((project) => [project.name, project.state]),
      );
    expect(names(await live.next())).toEqual({
      'mobile novels': 'running',
      'Hermit Purple': 'stopped',
    });
    // Hermit Purple started by hand on the PC.
    const hermit = aProcess({
      path: 'C:\\AI\\hermit-purple\\node_modules\\electron\\dist\\electron.exe',
    });
    processes = [NOVELS_SERVER, hermit, ...ELSEWHERE];
    expect(names(await live.next())).toEqual({
      'mobile novels': 'running',
      'Hermit Purple': 'running',
    });
    // Unrelated processes come and go, and a second one starts in Hermit
    // Purple's folder: no project's state changes, so nothing is pushed.
    processes = [NOVELS_SERVER, hermit, { ...hermit, id: 2 }];
    await polls(3);
    processes = [NOVELS_SERVER, hermit, ...ELSEWHERE];
    await polls(3);
    // mobile novels closed on the PC: the next push is that, and only that.
    processes = [hermit, ...ELSEWHERE];
    expect(names(await live.next())).toEqual({
      'mobile novels': 'stopped',
      'Hermit Purple': 'running',
    });
    live.socket.close();
  });

  it('stays as it was while the process list can’t be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    unreadable = true;
    processes = [...ELSEWHERE];
    await polls(3);
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(example('full-state.json'));
    // Said once in the PC app's log, not on every look.
    expect(log).toHaveBeenCalledTimes(1);
    unreadable = false;
    expect(await statesWhile()).toEqual({
      'mobile novels': 'stopped',
      'Hermit Purple': 'stopped',
    });
  });
});

// Sends a command, as the phone app does; resolves with the HTTP status and
// the answer.
const send = async (command: unknown) => {
  const response = await fetch(url('/commands'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof command === 'string' ? command : JSON.stringify(command),
  });
  return { status: response.status, body: (await response.json()) as unknown };
};

describe('starting a project', () => {
  it('is refused for a project the PC app doesn’t have', async () => {
    expect(await send({ type: 'start', projectId: 'p-gone' })).toEqual({
      status: 404,
      body: example('unknown-project.json'),
    });
    expect(starts).toEqual([]);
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
    expect(starts).toMatchObject([
      {
        command: 'npm run dev',
        folder: 'C:\\AI\\hermit-purple',
        logFile: path.join(folder, 'logs', 'p-hermit-purple.log'),
      },
    ]);
    live.socket.close();
  });

  // Hermit Purple's state (and failure, if any) once Iris core has looked at
  // the process list again.
  const hermit = async () => {
    await polls();
    const response = await fetch(url('/state'));
    const state = (await response.json()) as {
      projects: { name: string; state: string; failure?: string }[];
    };
    const { state: now, failure } = state.projects.find(
      (project) => project.name === 'Hermit Purple',
    )!;
    return failure ? { state: now, failure } : { state: now };
  };

  // Starts Hermit Purple; resolves with the start the fake port recorded.
  const startHermit = async () => {
    const answer = await send(example('start.json'));
    expect(answer.status).toBe(200);
    return starts.at(-1)!;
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
    processes = [
      ...processes,
      root,
      child(root.id, { commandLine: 'node .\\server.js' }),
    ];
    expect(await hermit()).toEqual({ state: 'running' });
  });

  it('stays running after its cmd.exe ends, while what it started runs on', async () => {
    const start = await startHermit();
    const server = child(start.id, { commandLine: 'node .\\server.js' });
    processes = [...processes, server, child(server.id)];
    expect(await hermit()).toEqual({ state: 'running' });
    // The cmd.exe is gone (it was never in the list here); its child names it.
    expect(await hermit()).toEqual({ state: 'running' });
    processes = processes.filter((each) => each !== server);
    expect(await hermit()).toEqual({ state: 'running' });
  });

  it('doesn’t count a process that had the same id before the start', async () => {
    const start = await startHermit();
    // An older process Windows had given the same id (it can't really be
    // both; the creation time tells them apart), and its child.
    const older = aProcess({ id: start.id, created: Date.now() - 60_000 });
    processes = [
      ...processes,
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
      processes = [...processes, root, server];
      expect(await hermit()).toEqual({ state: 'running' });
      // The cmd.exe ends; what it started runs on for hours.
      start.exit(0);
      processes = processes.filter((each) => each !== root);
      expect(await hermit()).toEqual({ state: 'running' });
      vi.setSystemTime(Date.now() + 3 * 60 * 60_000);
      expect(await hermit()).toEqual({ state: 'running' });
      // Windows gives the cmd.exe's id to something new; the server ends.
      processes = [
        ...processes.filter((each) => each !== server),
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
    expect(starts.map((start) => path.relative(folder, start.logFile))).toEqual(
      ['logs\\_CON.log', 'logs\\_nul.log', 'logs\\a_.._.._b.log'],
    );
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
    expect(starts).toHaveLength(1);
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
    processes = [...processes, root];
    expect(await hermit()).toEqual({ state: 'running' });
    start.exit(0);
    processes = processes.filter((each) => each !== root);
    expect(await hermit()).toEqual({ state: 'stopped' });
  });

  it('is stopped when it ran past the start window and then ended, whatever the code', async () => {
    startWindowMs = 50;
    await restart();
    const start = await startHermit();
    const root = child(4, { id: start.id });
    processes = [...processes, root];
    expect(await hermit()).toEqual({ state: 'running' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    start.exit(1);
    processes = processes.filter((each) => each !== root);
    expect(await hermit()).toEqual({ state: 'stopped' });
  });

  it('fails when nothing of it is seen within the start window', async () => {
    startWindowMs = 50;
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
    startFailure = 'The folder C:\\AI\\hermit-purple isn’t there.';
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
    processes = [
      ...processes,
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
    });
    // vid-edit runs, with a window that won't close: it stays stopping
    // while its stop waits.
    const vidEdit = aProcess({ path: 'C:\\AI\\vid-edit\\app.exe' });
    processes = [...processes, vidEdit];
    windowed.set(vidEdit.id, 'ignores');
    await restart();
    await polls();
    await send({ type: 'start', projectId: 'p-serplora' });
    await send({ type: 'start', projectId: 'p-basalt' });
    starts.at(-1)!.exit(1);
    await polls();
    await send({ type: 'stop', projectId: 'p-vid-edit' });
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(
      example('full-state-every-state.json'),
    );
  });
});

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
    expect([closeRequests, kills]).toEqual([[], []]);
  });

  // mobile novels' state (by name) once Iris core has looked again.
  const novels = async () => {
    await polls();
    const response = await fetch(url('/state'));
    const state = (await response.json()) as {
      projects: { name: string; state: string }[];
    };
    return state.projects.find((project) => project.name === 'mobile novels')
      ?.state;
  };

  // Resolves once mobile novels shows `state`, looking at most 200 times.
  const novelsBecomes = async (state: string) => {
    for (let i = 0; i < 200; i++) {
      if ((await novels()) === state) return;
    }
    throw new Error(`mobile novels never became ${state}`);
  };

  // An Electron app in mobile novels' folder, its window shown.
  const novelsApp = () =>
    aProcess({
      path: 'C:\\AI\\mobile-novels\\node_modules\\electron\\dist\\electron.exe',
    });

  it('asks its windows to close, and is stopped once they have, with nothing killed', async () => {
    const app = novelsApp();
    processes = [app, ...ELSEWHERE];
    windowed.set(app.id, 'closes');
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
    expect(closeRequests).toEqual([[app.id]]);
    expect(kills).toEqual([]);
    live.socket.close();
  });

  it('ends it by force after the wait when its window doesn’t close', async () => {
    const app = novelsApp();
    processes = [app, ...ELSEWHERE];
    windowed.set(app.id, 'ignores');
    expect(await novels()).toBe('running');
    const asked = Date.now();
    await send(example('stop.json'));
    expect(await novels()).toBe('stopping');
    await novelsBecomes('stopped');
    expect(Date.now() - asked).toBeGreaterThanOrEqual(stopWaitMs);
    expect([closeRequests, kills]).toEqual([[[app.id]], [[app.id]]]);
  });

  it('ends a windowless project by force at once', async () => {
    // A wait long enough that the test would fail if it were waited out.
    stopWaitMs = 60_000;
    await restart();
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    await novelsBecomes('stopped');
    expect(kills).toEqual([[NOVELS_SERVER.id]]);
  });

  it('never ends a process whose id Windows gave to another program meanwhile', async () => {
    const app = novelsApp();
    processes = [app, ...ELSEWHERE];
    windowed.set(app.id, 'ignores');
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    // While the stop waits, the app ends by itself, and its id goes to a
    // new, unrelated program.
    processes = [
      ...ELSEWHERE,
      aProcess({
        id: app.id,
        created: Date.now(),
        path: 'C:\\Games\\game.exe',
      }),
    ];
    await novelsBecomes('stopped');
    expect(kills).toEqual([]);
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
    processes = [app, helper, orphan, ...ELSEWHERE];
    expect(await novels()).toBe('running');
    // As the first force ends, a watcher starts the server again.
    const respawned = aProcess({
      created: Date.now() + 1,
      commandLine: 'node C:\\AI\\mobile-novels\\server.js',
    });
    afterKill = () => processes.push(respawned);
    await send(example('stop.json'));
    await novelsBecomes('stopped');
    // The helper is below the app: it outlives the first pass.
    expect(kills).toEqual([
      [app.id, orphan.id],
      [helper.id, respawned.id],
    ]);
  });

  it('is stopped, not failed, when Iris started it moments ago', async () => {
    const answer = await send({ type: 'start', projectId: 'p-hermit-purple' });
    expect(answer.status).toBe(200);
    const start = starts.at(-1)!;
    const root = aProcess({ id: start.id, created: Date.now() });
    const server = aProcess({
      parentId: root.id,
      created: Date.now(),
      commandLine: 'node .\\server.js',
    });
    processes = [...processes, root, server];
    await polls(2);
    expect(
      await send({ type: 'stop', projectId: 'p-hermit-purple' }),
    ).toMatchObject({ status: 200 });
    start.exit(1);
    for (let i = 0; i < 200; i++) {
      await polls();
      const response = await fetch(url('/state'));
      const state = (await response.json()) as {
        projects: { name: string; state: string }[];
      };
      const hermit = state.projects.find(
        (project) => project.name === 'Hermit Purple',
      )!.state;
      if (hermit !== 'stopping') {
        expect(hermit).toBe('stopped');
        expect(kills).toEqual([[root.id], [server.id]]);
        return;
      }
    }
    throw new Error('Hermit Purple stayed stopping');
  });

  it('shows running again when something of it can’t be ended', async () => {
    unkillable.add(NOVELS_SERVER.id);
    await send(example('stop.json'));
    await novelsBecomes('running');
    expect(kills).toEqual([[NOVELS_SERVER.id], [NOVELS_SERVER.id]]);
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
    processes = [parent, pcApp, NOVELS_SERVER, ...ELSEWHERE];
    windowed.set(pcApp.id, 'closes');
    expect(await novels()).toBe('running');
    await send(example('stop.json'));
    // The server is ended; the PC app and its parent are left, so the
    // project still shows running.
    await novelsBecomes('running');
    expect(closeRequests).toEqual([[NOVELS_SERVER.id]]);
    expect(kills.flat()).toEqual([NOVELS_SERVER.id]);
  });

  it('refuses a start or a second stop while stopping', async () => {
    const app = novelsApp();
    processes = [app, ...ELSEWHERE];
    windowed.set(app.id, 'ignores');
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

describe('a device other than the phone', () => {
  const callers: [string, () => void][] = [
    ['unknown to Tailscale', () => (caller = undefined)],
    ['on the tailnet but not the phone', () => (caller = LAPTOP)],
    [
      'calling while no phone is set',
      () => writeSettings({ projects: PROJECTS }),
    ],
  ];

  for (const [who, arrange] of callers) {
    it(`is refused over HTTP when ${who}`, async () => {
      arrange();
      await restart();
      for (const route of ['/state', '/nowhere']) {
        const response = await fetch(url(route));
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual(example('refused.json'));
      }
    });

    it(`is refused the WebSocket when ${who}`, async () => {
      arrange();
      await restart();
      expect(await openLive()).toEqual({
        status: 403,
        body: example('refused.json'),
      });
    });
  }
});
