// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests edit the project list: renaming a project and changing its command,
// reordering the list, and removing a project (which never stops it or
// touches its files). Each saves one project at a time onto the file's own
// entry, so what this version can't use or doesn't know stays (ticket 09's
// rules). The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  example,
  fake,
  NOVELS_SERVER,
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
    state: string;
  }[];
}

const stateNow = async () => {
  const response = await fetch(url('/state'));
  return (await response.json()) as State;
};

const names = (state: State) => state.projects.map(({ name }) => name);

const settingsFile = () => path.join(fake.folder, 'settings.json');
const savedProjects = () =>
  (
    JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) as {
      projects: unknown[];
    }
  ).projects;

// An entry Iris can't use (no folder), kept between the two projects.
const BROKEN = { id: 'p-broken', name: 'typo', command: 'npm start' };

const useBrokenEntry = async () => {
  writeSettings({
    allowedPhone: PHONE,
    projects: [PROJECTS[0], BROKEN, PROJECTS[1]],
  });
  await restart();
};

describe('editing a project', () => {
  it('renames it and changes its command, keeping its id and folder', async () => {
    const { status, body } = await send(example('edit-project.json'));
    expect(status).toBe(200);
    expect((body as State).projects).toContainEqual({
      id: 'p-hermit-purple',
      name: 'Hermit Purple (built)',
      folder: 'C:\\AI\\hermit-purple',
      command: 'npm start',
      order: 1,
      webAddress: 'https://hyte.example.ts.net/',
      state: 'stopped',
    });
    await restart();
    expect(names(await stateNow())).toEqual([
      'mobile novels',
      'Hermit Purple (built)',
    ]);
  });

  it('keeps the fields it doesn’t know, and entries Iris can’t use where they were', async () => {
    await useBrokenEntry();
    await send(example('edit-project.json'));
    expect(savedProjects()).toEqual([
      {
        ...PROJECTS[0],
        name: 'Hermit Purple (built)',
        command: 'npm start',
        webAddress: 'https://hyte.example.ts.net/',
      },
      BROKEN,
      PROJECTS[1],
    ]);
  });

  it('names it after its folder when the name is blank', async () => {
    const { body } = await send({
      type: 'editProject',
      projectId: 'p-mobile-novels',
      name: ' ',
      command: 'npm start',
    });
    expect(names(body as State)).toContain('mobile-novels');
  });

  it('changes the project, not a later copy with the same id', async () => {
    const copy = { ...PROJECTS[0], name: 'a copy made by hand' };
    writeSettings({ allowedPhone: PHONE, projects: [PROJECTS[0], copy] });
    await restart();
    await send(example('edit-project.json'));
    expect(savedProjects()[1]).toEqual(copy);
  });

  it('is refused for a project Iris doesn’t have, or with no command', async () => {
    const before = fs.readFileSync(settingsFile(), 'utf8');
    expect(
      await send({
        ...(example('edit-project.json') as object),
        projectId: 'p-gone',
      }),
    ).toEqual({ status: 404, body: example('unknown-project.json') });
    expect(
      await send({
        ...(example('edit-project.json') as object),
        command: '  ',
      }),
    ).toEqual({ status: 400, body: example('bad-command.json') });
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe(before);
  });
});

describe('a project’s web address', () => {
  const webAddressOf = (state: State, id: string) =>
    (
      state.projects.find((project) => project.id === id) as {
        webAddress?: string;
      }
    ).webAddress;
  const editNovels = (fields: object) =>
    send({
      type: 'editProject',
      projectId: 'p-mobile-novels',
      command: 'npm start',
      ...fields,
    });

  it('is left as it is by an edit that doesn’t give one (an older phone app)', async () => {
    const { body } = await editNovels({});
    expect(webAddressOf(body as State, 'p-mobile-novels')).toBe(
      'http://100.112.64.125:5173/',
    );
  });

  it('is taken away by a blank one, from the file too', async () => {
    const { body } = await editNovels({ webAddress: ' ' });
    expect(webAddressOf(body as State, 'p-mobile-novels')).toBeUndefined();
    expect(savedProjects()[1]).not.toHaveProperty('webAddress');
  });

  it('is refused unless it’s a web page’s address', async () => {
    const before = fs.readFileSync(settingsFile(), 'utf8');
    for (const webAddress of [
      'file:///C:/x',
      'intent://x',
      'hyte:8000',
      'http://a b',
    ]) {
      expect(await editNovels({ webAddress })).toEqual({
        status: 400,
        body: example('bad-web-address.json'),
      });
    }
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe(before);
  });

  it('isn’t sent to the phone when the file has one that isn’t a web page’s', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: [{ ...PROJECTS[1], webAddress: 'file:///C:/secret.txt' }],
    });
    await restart();
    expect(webAddressOf(await stateNow(), 'p-mobile-novels')).toBeUndefined();
  });
});

describe('a guest page (ADR 0005)', () => {
  const guestPageOf = async (id: string) =>
    (
      (await stateNow()).projects.find((project) => project.id === id) as {
        guestPage?: boolean;
      }
    ).guestPage;

  it('is sent to the phone when the file says `true`, and kept by an edit', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: [
        PROJECTS[0],
        {
          ...PROJECTS[1],
          command: 'npm run start:phone',
          webAddress: 'http://hyte:4880/',
          guestPage: true,
        },
      ],
    });
    await restart();
    expect((await stateNow()).projects).toEqual(
      (example('full-state-guest-page.json') as State).projects,
    );
    await send({
      type: 'editProject',
      projectId: 'p-mobile-novels',
      command: 'npm run start:phone',
    });
    expect(await guestPageOf('p-mobile-novels')).toBe(true);
    expect(savedProjects()[1]).toHaveProperty('guestPage', true);
  });

  it('isn’t, for anything but `true`', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: [{ ...PROJECTS[1], guestPage: 'yes' }],
    });
    await restart();
    expect(await guestPageOf('p-mobile-novels')).toBeUndefined();
  });
});

describe('reordering the projects', () => {
  it('sets the list’s order, which survives the PC app starting again', async () => {
    const { status, body } = await send(example('reorder-projects.json'));
    expect(status).toBe(200);
    expect(names(body as State)).toEqual(['Hermit Purple', 'mobile novels']);
    await restart();
    expect(names(await stateNow())).toEqual(['Hermit Purple', 'mobile novels']);
  });

  it('puts the projects it doesn’t name after the ones it does, in their order', async () => {
    const third = {
      id: 'p-tools',
      name: 'tools',
      folder: 'C:\\AI\\tools',
      command: 'node watch.js',
      order: 2,
    };
    writeSettings({ allowedPhone: PHONE, projects: [...PROJECTS, third] });
    await restart();
    const { body } = await send({
      type: 'reorderProjects',
      projectIds: ['p-tools', 'p-tools'],
    });
    expect(names(body as State)).toEqual([
      'tools',
      'mobile novels',
      'Hermit Purple',
    ]);
  });

  it('changes only each project’s order in the file', async () => {
    await useBrokenEntry();
    await send(example('reorder-projects.json'));
    expect(savedProjects()).toEqual([
      { ...PROJECTS[0], order: 0 },
      BROKEN,
      { ...PROJECTS[1], order: 1 },
    ]);
  });

  it('is refused if it names a project Iris doesn’t have', async () => {
    expect(
      await send({
        type: 'reorderProjects',
        projectIds: ['p-gone', 'p-mobile-novels'],
      }),
    ).toEqual({ status: 404, body: example('unknown-project.json') });
  });
});

describe('removing a project', () => {
  it('takes it off the list for good, leaving its folder and files alone', async () => {
    const folder = path.join(fake.folder, 'tools');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'watch.js'), '// the project');
    writeSettings({
      allowedPhone: PHONE,
      projects: [
        ...PROJECTS,
        { id: 'p-tools', name: 'tools', folder, command: 'node watch.js' },
      ],
    });
    await restart();
    const { status, body } = await send({
      type: 'removeProject',
      projectId: 'p-tools',
    });
    expect(status).toBe(200);
    expect(names(body as State)).toEqual(['mobile novels', 'Hermit Purple']);
    await restart();
    expect(names(await stateNow())).toEqual(['mobile novels', 'Hermit Purple']);
    expect(fs.readdirSync(folder)).toEqual(['watch.js']);
  });

  it('leaves a running project running', async () => {
    const { body } = await send({
      type: 'removeProject',
      projectId: 'p-mobile-novels',
    });
    expect(names(body as State)).toEqual(['Hermit Purple']);
    // Long enough for a stop's first steps, had one begun.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(fake.closeRequests).toEqual([]);
    expect(fake.kills).toEqual([]);
    expect(fake.processes).toContain(NOVELS_SERVER);
  });

  it('keeps the other entries in the file as they were', async () => {
    await useBrokenEntry();
    await send(example('remove-project.json'));
    expect(savedProjects()).toEqual([BROKEN, PROJECTS[1]]);
  });

  it('is refused for a project Iris doesn’t have', async () => {
    expect(await send({ type: 'removeProject', projectId: 'p-gone' })).toEqual({
      status: 404,
      body: example('unknown-project.json'),
    });
  });

  it('is refused while the settings file is half written, which is left alone', async () => {
    fs.writeFileSync(settingsFile(), '{ "projects": ');
    expect(await send(example('remove-project.json'))).toEqual({
      status: 409,
      body: example('settings-busy.json'),
    });
    expect(fs.readFileSync(settingsFile(), 'utf8')).toBe('{ "projects": ');
  });
});
