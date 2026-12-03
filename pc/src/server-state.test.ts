// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests read the state: the full state, and each project's running state. The
// setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, type FullState } from './contract';
import type { ProcessInfo } from './windows-port';
import {
  aProcess,
  ELSEWHERE,
  example,
  fake,
  NOVELS_SERVER,
  openLive,
  PHONE,
  polls,
  projectsAfterLook,
  PROJECTS,
  restart,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

describe('the full state', () => {
  it('is the protocol version and the projects, in order', async () => {
    const response = await fetch(url('/state'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(example('full-state.json'));
  });

  it('says this version, not the newer one a phone app must refuse', () => {
    const own = example('full-state.json') as FullState;
    const newer = example('full-state-newer-version.json') as FullState;
    expect(own.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(newer.protocolVersion).toBeGreaterThan(PROTOCOL_VERSION);
    // Otherwise the same shape: only the version tells them apart.
    expect(Object.keys(newer).sort()).toEqual(Object.keys(own).sort());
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
          webAddress: 'http://100.112.64.125:5173/',
          state: 'running',
        },
      ],
      projectFolders: ['C:\\Iris-test\\projects'],
      artemis: (example('full-state.json') as { artemis: unknown }).artemis,
      shortcuts: [],
      threadWatch: { on: false },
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
    fs.writeFileSync(
      path.join(fake.folder, 'settings.json'),
      '{ "allowedPhone": ',
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    const response = await fetch(url('/state'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(example('full-state.json'));
    expect(
      fs.readdirSync(fake.folder).some((name) => name.includes('.broken-')),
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
    fake.processes = [...running.map(aProcess), ...ELSEWHERE];
    const projects = await projectsAfterLook();
    return Object.fromEntries(
      projects.map((project) => [project.name, project.state]),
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
    fake.processes = [NOVELS_SERVER, hermit, ...ELSEWHERE];
    expect(names(await live.next())).toEqual({
      'mobile novels': 'running',
      'Hermit Purple': 'running',
    });
    // Unrelated processes come and go, and a second one starts in Hermit
    // Purple's folder: no project's state changes, so nothing is pushed.
    fake.processes = [NOVELS_SERVER, hermit, { ...hermit, id: 2 }];
    await polls(3);
    fake.processes = [NOVELS_SERVER, hermit, ...ELSEWHERE];
    await polls(3);
    // mobile novels closed on the PC: the next push is that, and only that.
    fake.processes = [hermit, ...ELSEWHERE];
    expect(names(await live.next())).toEqual({
      'mobile novels': 'stopped',
      'Hermit Purple': 'running',
    });
    live.socket.close();
  });

  it('stays as it was while the process list can’t be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.unreadable = true;
    fake.processes = [...ELSEWHERE];
    await polls(3);
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(example('full-state.json'));
    // Said once in the PC app's log, not on every look.
    expect(log).toHaveBeenCalledTimes(1);
    fake.unreadable = false;
    expect(await statesWhile()).toEqual({
      'mobile novels': 'stopped',
      'Hermit Purple': 'stopped',
    });
  });
});
