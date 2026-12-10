import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { dataFolder, prepareFolder } from './app-data';
import { DEFAULTS, readSettings, saveSettings } from './settings';

// The real Documents folder's path, as the PC app would get it. Every test
// still lands in a temporary folder, through IRIS_DATA_DIR
// (test-data-folder.ts sets it before each test).
const DOCUMENTS = path.join(os.homedir(), 'Documents');

let folder: string;
beforeEach(() => {
  folder = dataFolder(DOCUMENTS, process.env);
  prepareFolder(folder);
});

// What a save writes of the defaults: everything but the lists, which are
// written only when they change, and T3 Code's folder, which is written
// only if the file names one.
const WRITTEN_DEFAULTS = {
  hostConfigFolder: DEFAULTS.hostConfigFolder,
  allowedPhone: DEFAULTS.allowedPhone,
  port: DEFAULTS.port,
  threadWatch: false,
  dictationStyle: 'formal',
  pcDictation: true,
};

const settingsFile = () => path.join(folder, 'settings.json');
const writeRaw = (text: string) => fs.writeFileSync(settingsFile(), text);
const readRaw = () => JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));

describe('the data folder', () => {
  it('is Documents\\Apps\\Iris', () => {
    expect(dataFolder('C:\\Users\\me\\Documents', {})).toBe(
      path.join('C:\\Users\\me\\Documents', 'Apps', 'Iris'),
    );
  });

  it('is somewhere else when IRIS_DATA_DIR says so (test runs)', () => {
    expect(
      dataFolder('C:\\Users\\me\\Documents', {
        IRIS_DATA_DIR: 'C:\\Temp\\iris-run',
      }),
    ).toBe('C:\\Temp\\iris-run');
  });

  it('is a fresh temporary folder in every test, never the real one', () => {
    expect(folder.startsWith(os.tmpdir())).toBe(true);
    expect(folder).not.toContain(path.join('Apps', 'Iris'));
    expect(fs.readdirSync(folder)).toEqual(['ABOUT.md']);
  });

  it('explains itself in an ABOUT.md', () => {
    const about = fs.readFileSync(path.join(folder, 'ABOUT.md'), 'utf8');
    expect(about).toContain('Iris');
    expect(about).toContain('C:\\AI\\Iris');
    expect(about).toContain('github.com/stevenwright1243/iris');
    expect(about).toContain('settings.json');
  });

  it('gets its ABOUT.md back when it’s out of date', () => {
    const about = path.join(folder, 'ABOUT.md');
    fs.writeFileSync(about, 'old');
    prepareFolder(folder);
    expect(fs.readFileSync(about, 'utf8')).toContain('settings.json');
  });
});

describe('settings', () => {
  it('start as their defaults', () => {
    expect(readSettings(folder)).toEqual(DEFAULTS);
  });

  it('come back as saved', () => {
    saveSettings(folder, { hostConfigFolder: 'D:\\Vibepollo\\config' });
    expect(readSettings(folder).hostConfigFolder).toBe('D:\\Vibepollo\\config');
  });

  it('keep settings this version doesn’t know, for a newer one', () => {
    writeRaw('{ "theme": "dark", "wakeVia": { "router": "flint" } }');
    saveSettings(folder, { hostConfigFolder: 'D:\\config' });
    expect(readRaw()).toEqual({
      ...WRITTEN_DEFAULTS,
      theme: 'dark',
      wakeVia: { router: 'flint' },
      hostConfigFolder: 'D:\\config',
    });
  });

  it('use the default for a value of the wrong kind, keeping the rest', () => {
    writeRaw('{ "hostConfigFolder": 7, "port": "4870", "theme": [] }');
    expect(readSettings(folder).hostConfigFolder).toBe(
      DEFAULTS.hostConfigFolder,
    );
    expect(readSettings(folder).port).toBe(DEFAULTS.port);
    saveSettings(folder, {});
    expect(readRaw()).toEqual({ ...WRITTEN_DEFAULTS, theme: [] });
  });

  it('read the projects and the allowed phone, typed in by hand', () => {
    writeRaw(
      JSON.stringify({
        allowedPhone: { id: 'nPhone1CNTRL', name: 'stevens-s24' },
        port: 4999,
        projects: [
          {
            id: 'p1',
            name: 'novels',
            folder: 'C:\\AI\\n',
            command: 'npm start',
          },
        ],
      }),
    );
    expect(readSettings(folder)).toEqual({
      ...DEFAULTS,
      allowedPhone: { id: 'nPhone1CNTRL', name: 'stevens-s24' },
      port: 4999,
      // No `order`: its place in the file.
      projects: [
        {
          id: 'p1',
          name: 'novels',
          folder: 'C:\\AI\\n',
          command: 'npm start',
          order: 0,
        },
      ],
    });
  });

  it('skip a project they can’t use, but keep it in the file', () => {
    const projects = [
      { id: 'p1', name: 'no folder', command: 'npm start' },
      {
        id: 'p2',
        name: 'ok',
        folder: 'C:\\AI\\ok',
        command: 'npm start',
        icon: 'x',
      },
    ];
    writeRaw(JSON.stringify({ projects }));
    expect(readSettings(folder).projects.map((project) => project.id)).toEqual([
      'p2',
    ]);
    saveSettings(folder, { port: 4999 });
    expect(readRaw().projects).toEqual(projects);
  });

  it('can’t save the whole project list in one go', () => {
    // It would drop the entries above. `@ts-expect-error` makes the type
    // check fail if the line under it ever stops being a type error.
    // @ts-expect-error: `projects` isn't among the settings a save takes.
    const changes: Parameters<typeof saveSettings>[1] = { projects: [] };
    expect(changes).toBeDefined();
  });

  it('read a file that starts with a byte order mark (Notepad, PowerShell)', () => {
    writeRaw('\uFEFF{ "hostConfigFolder": "D:\\\\config" }');
    expect(readSettings(folder).hostConfigFolder).toBe('D:\\config');
  });

  it('move an unreadable file aside, with the date, instead of writing over it', () => {
    writeRaw('{ "hostConfigFolder": "D:');
    expect(readSettings(folder)).toEqual(DEFAULTS);
    const aside = fs
      .readdirSync(folder)
      .filter((name) => name.startsWith('settings.json.broken-'));
    expect(aside).toHaveLength(1);
    expect(aside[0]).toMatch(/^settings\.json\.broken-\d{4}-\d{2}-\d{2}T/);
    expect(fs.readFileSync(path.join(folder, aside[0]!), 'utf8')).toBe(
      '{ "hostConfigFolder": "D:',
    );
    expect(fs.existsSync(settingsFile())).toBe(false);
  });

  it('move a file aside that’s JSON but not an object', () => {
    writeRaw('["D:\\\\config"]');
    expect(readSettings(folder)).toEqual(DEFAULTS);
    expect(
      fs.readdirSync(folder).some((name) => name.includes('.broken-')),
    ).toBe(true);
  });

  it('leave no temporary file behind after saving', () => {
    saveSettings(folder, { hostConfigFolder: 'D:\\config' });
    expect(fs.readdirSync(folder).sort()).toEqual([
      'ABOUT.md',
      'settings.json',
    ]);
  });
});
