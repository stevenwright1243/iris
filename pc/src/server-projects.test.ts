// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests add projects and project folders: the project finder (temporary
// folders with package.json files), adding found and typed projects, the
// refusals, and how each change is saved (the file is the truth; save first,
// then show; one project at a time). The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NO_SUCH_FOLDER, NOT_A_FULL_PATH } from './contract';
import {
  example,
  fake,
  openLive,
  PHONE,
  PROJECTS,
  restart,
  send,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

interface State {
  projects: {
    id: string;
    name: string;
    folder: string;
    command: string;
    order: number;
  }[];
  projectFolders: string[];
}

const stateNow = async () => {
  const response = await fetch(url('/state'));
  return (await response.json()) as State;
};

const settingsFile = () => path.join(fake.folder, 'settings.json');
const savedFile = () =>
  JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) as Record<
    string,
    unknown
  >;

// The example's project folder, `C:\Iris-test\projects`, made for real in
// the test's temporary data folder: mobile-novels (already a project) and
// serplora, each with a package.json; studio, with launcher files and some
// that aren't; notes, with nothing to run; a hidden folder; and a file.
const EXAMPLE_PROJECTS = 'C:\\Iris-test\\projects';
const makeProjectFolder = () => {
  const projects = path.join(fake.folder, 'projects');
  const write = (name: string, file: string, text: string) => {
    fs.mkdirSync(path.join(projects, name), { recursive: true });
    fs.writeFileSync(path.join(projects, name, file), text);
  };
  write(
    'mobile-novels',
    'package.json',
    JSON.stringify({ scripts: { build: 'vite build', start: 'vite' } }),
  );
  write(
    'serplora',
    'package.json',
    JSON.stringify({ scripts: { dev: 'vite', test: 'vitest' } }),
  );
  write('notes', 'todo.txt', 'not a project');
  for (const file of [
    'stop-studio.bat',
    'serve.ps1',
    'helper.py',
    'start-studio.bat',
  ]) {
    write('studio', file, 'echo');
  }
  write('.cache', 'start.bat', 'echo');
  fs.writeFileSync(path.join(projects, 'readme.txt'), 'a file, not a folder');
  return projects;
};

// The example's folder names, moved to where `makeProjectFolder` made them.
const inTest = (projects: string, exampleFolder: string) =>
  exampleFolder.replace(EXAMPLE_PROJECTS, projects);

// Settings with the made project folder as the one project folder, mobile
// novels as a project in it, and notes hidden.
const useMadeProjects = async () => {
  const projects = makeProjectFolder();
  writeSettings({
    allowedPhone: PHONE,
    projectFolders: [projects],
    hiddenFolders: [path.join(projects, 'notes')],
    projects: [
      { ...PROJECTS[1], folder: path.join(projects, 'mobile-novels') },
      PROJECTS[0],
    ],
  });
  await restart();
  return projects;
};

// The add-project example, its folder moved to the made project folder.
const addSerplora = (projects: string, changes: object = {}) => {
  const command = example('add-project.json') as { folder: string };
  return send({
    ...command,
    folder: inTest(projects, command.folder),
    ...changes,
  });
};

describe('the project finder', () => {
  it('offers each folder one level down, with its scripts and launchers', async () => {
    const projects = await useMadeProjects();
    const expected = example('candidates.json') as {
      candidates: { folder: string }[];
    };
    expect(await send(example('scan.json'))).toEqual({
      status: 200,
      body: {
        ...expected,
        candidates: expected.candidates.map((candidate) => ({
          ...candidate,
          folder: inTest(projects, candidate.folder),
        })),
      },
    });
  });

  it('offers a folder whose package.json can’t be read, with no commands', async () => {
    const projects = await useMadeProjects();
    fs.writeFileSync(path.join(projects, 'serplora', 'package.json'), '{ "scr');
    const { body } = await send({ type: 'scan' });
    expect(
      (body as { candidates: { name: string; commands: string[] }[] })
        .candidates,
    ).toContainEqual(
      expect.objectContaining({ name: 'serplora', commands: [] }),
    );
  });

  it('offers a package.json’s scripts first, then launchers, a name with spaces quoted', async () => {
    const projects = await useMadeProjects();
    const both = path.join(projects, 'both');
    fs.mkdirSync(both);
    fs.writeFileSync(
      path.join(both, 'package.json'),
      JSON.stringify({ scripts: { start: 'vite' } }),
    );
    fs.writeFileSync(path.join(both, 'Run Both.cmd'), 'echo');
    fs.writeFileSync(path.join(both, 'Launch it.ps1'), 'echo');
    const { body } = await send({ type: 'scan' });
    expect(
      (body as { candidates: { name: string; commands: string[] }[] })
        .candidates,
    ).toContainEqual(
      expect.objectContaining({
        name: 'both',
        commands: [
          'npm start',
          'powershell -NoProfile -File "Launch it.ps1"',
          '"Run Both.cmd"',
        ],
      }),
    );
  });

  it('skips a project folder that doesn’t exist', async () => {
    expect(await send({ type: 'scan' })).toEqual({
      status: 200,
      body: { type: 'candidates', candidates: [] },
    });
  });
});

describe('hiding found folders', () => {
  // Whether the scan marks the folder named `name` hidden.
  const hiddenNow = async (name: string) => {
    const { body } = await send({ type: 'scan' });
    return (
      body as { candidates: { name: string; hidden: boolean }[] }
    ).candidates.find((candidate) => candidate.name === name)?.hidden;
  };
  // The example command, its folder moved to the made project folder.
  const exampleFor = (file: string, projects: string, folder?: string) => {
    const command = example(file) as { folder: string };
    return {
      ...command,
      folder: folder ?? inTest(projects, command.folder),
    };
  };

  it('shows one again, and hides it, saved in the settings file', async () => {
    const projects = await useMadeProjects();
    const notes = path.join(projects, 'notes');
    const shown = await send(exampleFor('show-folder.json', projects));
    expect(shown.status).toBe(200);
    expect((shown.body as { type: string }).type).toBe('fullState');
    expect(savedFile().hiddenFolders).toEqual([]);
    expect(await hiddenNow('notes')).toBe(false);

    const hidden = await send(exampleFor('hide-folder.json', projects));
    expect(hidden.status).toBe(200);
    expect(savedFile().hiddenFolders).toEqual([notes]);
    expect(await hiddenNow('notes')).toBe(true);
  });

  it('changes nothing when hiding one hidden already, however written', async () => {
    const projects = await useMadeProjects();
    const notes = path.join(projects, 'notes');
    await send(
      exampleFor('hide-folder.json', projects, `${notes.toUpperCase()}\\`),
    );
    expect(savedFile().hiddenFolders).toEqual([notes]);
  });

  it('hides a folder that no longer exists, but not a partial path', async () => {
    const projects = await useMadeProjects();
    const gone = path.join(projects, 'gone');
    expect(
      (await send(exampleFor('hide-folder.json', projects, gone))).status,
    ).toBe(200);
    expect(savedFile().hiddenFolders).toContain(gone);
    expect(
      await send(exampleFor('hide-folder.json', projects, 'notes')),
    ).toEqual({
      status: 400,
      body: expect.objectContaining({ code: 'badCommand' }),
    });
  });
});

describe('the folder browser', () => {
  // The listFolder example, for `folder`.
  const listing = (folder: string) =>
    send({ ...(example('list-folder.json') as object), folder });

  it('lists the folders in a folder, as the example shows', async () => {
    const projects = await useMadeProjects();
    const expected = example('folder-listing.json') as {
      folders: { folder: string }[];
    };
    const command = example('list-folder.json') as { folder: string };
    expect(await listing(inTest(projects, command.folder))).toEqual({
      status: 200,
      body: {
        ...expected,
        folder: projects,
        parent: path.dirname(projects),
        folders: expected.folders.map((entry) => ({
          ...entry,
          folder: inTest(projects, entry.folder),
        })),
      },
    });
  });

  it('offers the commands found in the folder listed', async () => {
    const projects = await useMadeProjects();
    const { body } = await listing(`${path.join(projects, 'studio')}/`);
    expect(body).toMatchObject({
      folder: path.join(projects, 'studio'),
      folders: [],
      commands: ['start-studio.bat', 'powershell -NoProfile -File serve.ps1'],
    });
  });

  it('lists the drives, which are up from a drive', async () => {
    const projects = await useMadeProjects();
    const drive = path.parse(projects).root;
    const drives = await listing('');
    expect(drives.status).toBe(200);
    expect(drives.body).toMatchObject({ folder: '', parent: null });
    expect((drives.body as { folders: unknown[] }).folders).toContainEqual({
      name: drive.slice(0, 2),
      folder: drive,
    });
    expect((await listing(drive)).body).toMatchObject({
      folder: drive,
      parent: '',
    });
  });

  it('refuses a partial path, a folder that isn’t there, and a file', async () => {
    const projects = await useMadeProjects();
    const refused = (error: object) => ({ status: 400, body: error });
    expect(await listing('projects')).toEqual(refused(NOT_A_FULL_PATH));
    expect(await listing(path.join(projects, 'gone'))).toEqual(
      refused(NO_SUCH_FOLDER),
    );
    expect(await listing(path.join(projects, 'readme.txt'))).toEqual(
      refused(NO_SUCH_FOLDER),
    );
  });
});

describe('adding a project', () => {
  it('adds a found one, with an id of its own, at the end of the list', async () => {
    const projects = await useMadeProjects();
    const { status, body } = await addSerplora(projects);
    expect(status).toBe(200);
    expect((body as State).projects.at(-1)).toEqual({
      id: 'p-serplora',
      name: 'serplora',
      folder: path.join(projects, 'serplora'),
      command: 'npm run dev',
      order: 2,
      state: 'stopped',
    });
  });

  it('is saved, so it’s still there when the PC app starts again', async () => {
    const projects = await useMadeProjects();
    await addSerplora(projects);
    await restart();
    expect((await stateNow()).projects.map(({ name }) => name)).toEqual([
      'mobile novels',
      'Hermit Purple',
      'serplora',
    ]);
  });

  it('goes to the live WebSocket once, even though its save is seen as an edit', async () => {
    const projects = await useMadeProjects();
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    const pushed: unknown[] = [];
    live.socket.on('message', (data) => pushed.push(JSON.parse(String(data))));
    const { body } = await addSerplora(projects);
    // Long enough for the file watch to see the save and re-read it.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(pushed).toEqual([body]);
    live.socket.close();
  });

  it('names it after its folder when no name is given', async () => {
    const projects = await useMadeProjects();
    const { body } = await addSerplora(projects, { name: '  ' });
    expect((body as State).projects.at(-1)?.name).toBe('serplora');
  });

  it('takes a typed command for any folder', async () => {
    const tools = path.join(fake.folder, 'tools');
    fs.mkdirSync(tools);
    const { status, body } = await send({
      type: 'addProject',
      name: 'my tools',
      folder: tools,
      command: 'node watch.js',
    });
    expect(status).toBe(200);
    expect((body as State).projects.at(-1)).toMatchObject({
      id: 'p-tools',
      name: 'my tools',
      folder: tools,
      command: 'node watch.js',
    });
  });

  it('gives an id no entry in the file has, even one Iris can’t use', async () => {
    const projects = makeProjectFolder();
    writeSettings({
      allowedPhone: PHONE,
      projects: [{ id: 'p-serplora', name: 'broken, no folder' }],
    });
    await restart();
    const { body } = await addSerplora(projects);
    expect((body as State).projects.map(({ id }) => id)).toEqual([
      'p-serplora-2',
    ]);
  });

  it('keeps the entries Iris can’t use, and fields it doesn’t know', async () => {
    const projects = makeProjectFolder();
    const broken = { id: 'p-broken', name: 'typo', command: 'npm start' };
    const known = { ...PROJECTS[0], colour: 'purple' };
    writeSettings({
      allowedPhone: PHONE,
      theme: 'dark',
      projects: [broken, known],
    });
    await restart();
    await addSerplora(projects);
    const saved = savedFile();
    expect(saved.theme).toBe('dark');
    expect(saved.projects).toEqual([
      broken,
      known,
      {
        id: 'p-serplora',
        name: 'serplora',
        folder: path.join(projects, 'serplora'),
        command: 'npm run dev',
        order: 2,
      },
    ]);
  });
});

describe('a project that can’t be added', () => {
  it('is refused with no command', async () => {
    const projects = await useMadeProjects();
    expect(await addSerplora(projects, { command: ' ' })).toEqual({
      status: 400,
      body: example('bad-command.json'),
    });
  });

  it('is refused when its folder doesn’t exist', async () => {
    const projects = await useMadeProjects();
    const { status, body } = await addSerplora(projects, {
      folder: path.join(projects, 'gone'),
    });
    expect(status).toBe(400);
    expect(body).toEqual({
      type: 'error',
      code: 'badCommand',
      message: expect.stringMatching(/doesn't exist/),
    });
  });

  it('is refused in a folder that’s already a project, however it’s written', async () => {
    const projects = await useMadeProjects();
    const { status, body } = await addSerplora(projects, {
      folder: `${path.join(projects, 'MOBILE-NOVELS')}\\`,
    });
    expect(status).toBe(400);
    expect(body).toEqual({
      type: 'error',
      code: 'badCommand',
      message: expect.stringMatching(/already a project/),
    });
  });

  it('is refused with a folder that isn’t a full path', async () => {
    const { status, body } = await send({
      type: 'addProject',
      folder: 'projects\\serplora',
      command: 'npm run dev',
    });
    expect(status).toBe(400);
    expect(body).toEqual({
      type: 'error',
      code: 'badCommand',
      message: expect.stringMatching(/full path/),
    });
  });

  it('is refused when the file’s project list isn’t a list, which is left alone', async () => {
    const projects = makeProjectFolder();
    const text = JSON.stringify({ allowedPhone: PHONE, projects: 'oops' });
    fs.writeFileSync(settingsFile(), text);
    await restart();
    const { status, body } = await addSerplora(projects);
    expect(status).toBe(500);
    expect(body).toEqual({
      type: 'error',
      code: 'saveFailed',
      message: expect.stringMatching(/"projects" isn't a list/),
    });
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe(text);
  });

  it('is refused while the settings file is half written, which is left alone', async () => {
    const projects = makeProjectFolder();
    const before = await stateNow();
    fs.writeFileSync(settingsFile(), '{ "allowedPhone": ');
    expect(await addSerplora(projects)).toEqual({
      status: 409,
      body: example('settings-busy.json'),
    });
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe('{ "allowedPhone": ');
    expect(await stateNow()).toEqual(before);
  });

  it('is refused when the save fails, and nothing changes', async () => {
    const projects = await useMadeProjects();
    const before = await stateNow();
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();
    const pushed: unknown[] = [];
    live.socket.on('message', (data) => pushed.push(JSON.parse(String(data))));
    // Read-only: Windows won't let the save replace it.
    fs.chmodSync(settingsFile(), 0o444);
    try {
      expect(await addSerplora(projects)).toEqual({
        status: 500,
        body: example('save-failed.json'),
      });
      expect(await stateNow()).toEqual(before);
      expect(fs.readdirSync(fake.folder)).not.toContain('settings.json.tmp');
    } finally {
      fs.chmodSync(settingsFile(), 0o666);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(pushed).toEqual([]);
    live.socket.close();
  });
});

describe('the project folders', () => {
  it('are in the full state', async () => {
    expect((await stateNow()).projectFolders).toEqual([
      'C:\\Iris-test\\projects',
    ]);
  });

  it('take a folder that exists, and keep it when the PC app starts again', async () => {
    const more = path.join(fake.folder, 'more-projects');
    fs.mkdirSync(more);
    const command = example('add-project-folder.json') as object;
    const { status, body } = await send({ ...command, folder: more });
    expect(status).toBe(200);
    expect((body as State).projectFolders).toEqual([
      'C:\\Iris-test\\projects',
      more,
    ]);
    await restart();
    expect((await stateNow()).projectFolders).toEqual([
      'C:\\Iris-test\\projects',
      more,
    ]);
  });

  it('refuse a folder that doesn’t exist, or is already one', async () => {
    const missing = await send({
      type: 'addProjectFolder',
      folder: path.join(fake.folder, 'gone'),
    });
    expect(missing).toMatchObject({
      status: 400,
      body: { code: 'badCommand' },
    });
    const again = await send({
      type: 'addProjectFolder',
      folder: 'c:\\iris-test\\PROJECTS\\',
    });
    expect(again).toMatchObject({ status: 400, body: { code: 'badCommand' } });
  });

  it('lose one when it’s removed, leaving its files alone', async () => {
    const projects = await useMadeProjects();
    const { status, body } = await send({
      ...(example('remove-project-folder.json') as object),
      folder: projects,
    });
    expect(status).toBe(200);
    expect((body as State).projectFolders).toEqual([]);
    expect(savedFile().projectFolders).toEqual([]);
    // Its projects and files are untouched.
    expect((body as State).projects.map(({ name }) => name)).toContain(
      'mobile novels',
    );
    expect(fs.readdirSync(projects).sort()).toEqual([
      '.cache',
      'mobile-novels',
      'notes',
      'readme.txt',
      'serplora',
      'studio',
    ]);
  });

  it('keep entries Iris can’t read when one is added or removed', async () => {
    const more = path.join(fake.folder, 'more-projects');
    fs.mkdirSync(more);
    writeSettings({
      allowedPhone: PHONE,
      projects: PROJECTS,
      projectFolders: ['C:\\Iris-test\\projects', 7, { path: 'D:\\x' }],
    });
    await restart();
    await send({ type: 'addProjectFolder', folder: more });
    await send({
      type: 'removeProjectFolder',
      folder: 'C:\\Iris-test\\projects',
    });
    expect(savedFile().projectFolders).toEqual([7, { path: 'D:\\x' }, more]);
    expect((await stateNow()).projectFolders).toEqual([more]);
  });

  it('refuse to remove a folder that isn’t one', async () => {
    expect(
      await send({ type: 'removeProjectFolder', folder: 'C:\\Elsewhere' }),
    ).toMatchObject({ status: 400, body: { code: 'badCommand' } });
  });
});
