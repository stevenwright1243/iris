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
import type { TailnetDevice, WindowsPort } from './windows-port';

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

let folder: string;
let caller: TailnetDevice | undefined;
let core: IrisCore;
let server: RunningServer;

// The fake Windows port: whoever the test says is calling.
const windows: WindowsPort = {
  tailscaleAddress: async () => '127.0.0.1',
  whoIs: async () => caller,
};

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
  core = createIrisCore(folder);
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
  core = createIrisCore(folder);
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
