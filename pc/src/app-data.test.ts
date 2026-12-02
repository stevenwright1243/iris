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
    writeRaw('{ "port": 4870, "projects": [{ "id": "p1" }] }');
    saveSettings(folder, { hostConfigFolder: 'D:\\config' });
    expect(readRaw()).toEqual({
      port: 4870,
      projects: [{ id: 'p1' }],
      hostConfigFolder: 'D:\\config',
    });
  });

  it('use the default for a value of the wrong kind, keeping the rest', () => {
    writeRaw('{ "hostConfigFolder": 7, "theme": [] }');
    expect(readSettings(folder).hostConfigFolder).toBe(
      DEFAULTS.hostConfigFolder,
    );
    saveSettings(folder, {});
    expect(readRaw()).toEqual({
      hostConfigFolder: DEFAULTS.hostConfigFolder,
      theme: [],
    });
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
