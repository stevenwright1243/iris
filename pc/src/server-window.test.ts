// Seam 1, from the settings window's side: what the window does with
// projects goes through the same commands as the phone app's, so a change
// made in one place shows in the other; a refused command answers why in
// words; and the window is told which saved entries Iris can't use. The
// setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { FullState } from './contract';
import {
  fake,
  nextUnusable,
  openLive,
  PHONE,
  PROJECTS,
  restart,
  send,
  settingsWindow,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

const names = (state: unknown) =>
  (state as FullState).projects.map((project) => project.name);

describe('projects in the settings window', () => {
  it('shows on the phone a project added in the window, and in the window one renamed on the phone', async () => {
    const tools = path.join(fake.folder, 'tools');
    fs.mkdirSync(tools);
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await live.next();

    const added = await settingsWindow().send({
      type: 'addProject',
      name: 'my tools',
      folder: tools,
      command: 'node watch.js',
    });
    expect(added.ok).toBe(true);
    // The phone app is pushed the new list.
    expect(names(await live.next())).toEqual([
      'mobile novels',
      'Hermit Purple',
      'my tools',
    ]);

    // Renamed from the phone: the window's next look has the new name.
    const renamed = await send({
      type: 'editProject',
      projectId: 'p-tools',
      name: 'watcher',
      command: 'node watch.js',
    });
    expect(renamed.status).toBe(200);
    expect(names(settingsWindow().fullState())).toEqual([
      'mobile novels',
      'Hermit Purple',
      'watcher',
    ]);
    live.socket.close();
  });

  it('reorders, removes, and adds and removes project folders through the same commands', async () => {
    const window = settingsWindow();
    // (`toReversed` below: a copy of the list, last first.)
    const ids = window.fullState().projects.map((project) => project.id);
    const reordered = await window.send({
      type: 'reorderProjects',
      projectIds: ids.toReversed(),
    });
    expect(reordered.ok).toBe(true);
    expect(names(window.fullState())).toEqual([
      'Hermit Purple',
      'mobile novels',
    ]);

    // (`!`: the list has two projects; the first was mobile novels.)
    await window.send({ type: 'removeProject', projectId: ids[0]! });
    expect(names(window.fullState())).toEqual(['Hermit Purple']);

    await window.send({ type: 'addProjectFolder', folder: fake.folder });
    expect(window.fullState().projectFolders).toContain(fake.folder);
    await window.send({ type: 'removeProjectFolder', folder: fake.folder });
    expect(window.fullState().projectFolders).not.toContain(fake.folder);
  });

  it('answers a command it refuses with why, in words', async () => {
    const window = settingsWindow();
    expect(
      await window.send({
        type: 'addProject',
        folder: fake.folder,
        command: '   ',
      }),
    ).toEqual({
      ok: false,
      error: {
        type: 'error',
        code: 'badCommand',
        message: 'A project needs a command that starts it.',
      },
    });
    // Not a command at all.
    expect(await window.send({ type: 'makeCoffee' })).toMatchObject({
      ok: false,
      error: { code: 'badRequest' },
    });
  });

  it("says which saved entries Iris can't use and why, and again when the file is mended", async () => {
    // The log names them too; kept quiet here.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const novels = PROJECTS[1]!;
    writeSettings({
      allowedPhone: PHONE,
      projects: [
        novels,
        { id: 'p-broken', name: 'typo', command: 'npm start' },
      ],
    });
    await restart();
    expect(settingsWindow().unusableEntries()).toEqual([
      expect.stringMatching(/^project 2 \("typo"\) can't be used: .*folder/),
    ]);

    // Mended by hand: the file watch re-reads it, and the window is told.
    const told = nextUnusable();
    writeSettings({ allowedPhone: PHONE, projects: [novels] });
    expect(await told).toEqual([]);
    expect(settingsWindow().unusableEntries()).toEqual([]);
  });
});
