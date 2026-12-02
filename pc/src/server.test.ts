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

// The fake Windows port: whoever the test says is calling, and whatever
// processes the test says are running.
const windows: WindowsPort = {
  tailscaleAddress: async () => '127.0.0.1',
  whoIs: async () => caller,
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
const startCore = () => createIrisCore(folder, windows, { pollMs: POLL_MS });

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
