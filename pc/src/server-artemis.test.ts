// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests read what Open Artemis needs from the full state: the host's id and
// its Desktop entry's, read from the host's config folder (a made-up one in
// the test's temporary data folder). The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  example,
  fake,
  HOST_FILES,
  HOST_SECRETS,
  openLive,
  PHONE,
  PROJECTS,
  restart,
  url,
  useServerHarness,
  writeHostFile,
  writeSettings,
} from './test-server';

useServerHarness();

// What the full state says for Open Artemis, as the phone app gets it.
const artemisNow = async () => {
  const response = await fetch(url('/state'));
  return ((await response.json()) as { artemis: unknown }).artemis;
};

// The full state's Open Artemis details once the PC app has started again
// (so the host's files are read straight away).
const artemisAfterRestart = async () => {
  await restart();
  return artemisNow();
};

describe('what Open Artemis needs', () => {
  it('is the host’s id and its Desktop entry’s, from the host’s config folder', async () => {
    expect(await artemisNow()).toEqual({
      hostUuid: '6F9E3C1A-2B4D-4E8F-9A0B-1C2D3E4F5A6B',
      desktopUuid: 'D35C70D0-1A2B-4C3D-8E9F-0A1B2C3D4E5F',
    });
  });

  it('says why when the host’s config folder is missing', async () => {
    writeSettings({
      allowedPhone: PHONE,
      projects: PROJECTS,
      hostConfigFolder: 'C:\\Iris-test\\no-host\\config',
    });
    await restart();
    const response = await fetch(url('/state'));
    expect(await response.json()).toEqual(example('full-state-no-host.json'));
  });

  it('says why when the state file is missing', async () => {
    fs.rmSync(path.join(fake.hostFolder, 'sunshine_state.json'));
    expect(await artemisAfterRestart()).toEqual({
      problem: expect.stringMatching(
        /^Iris can't read the host's id \(sunshine_state\.json in .*host-config\)/,
      ),
    });
  });

  it('says why when the state file has no id', async () => {
    // `root` takes the file's `root`, and `rest` everything else in it.
    const { root, ...rest } = HOST_FILES['sunshine_state.json'];
    writeHostFile('sunshine_state.json', {
      ...rest,
      root: { named_devices: root.named_devices },
    });
    expect(await artemisAfterRestart()).toEqual({
      problem: expect.stringMatching(/can't read the host's id/),
    });
  });

  it('says why when the apps file can’t be read', async () => {
    writeHostFile('apps.json', '{ "apps": [');
    expect(await artemisAfterRestart()).toEqual({
      problem: expect.stringMatching(
        /^Iris can't read the host's apps \(apps\.json in .*host-config\)/,
      ),
    });
  });

  it('says why when the host has no Desktop entry', async () => {
    const apps = HOST_FILES['apps.json'];
    writeHostFile('apps.json', { ...apps, apps: [apps.apps[0]] });
    expect(await artemisAfterRestart()).toEqual({
      problem: expect.stringMatching(
        /^The host has no Desktop app to open \(apps\.json in .*host-config\)\. Add one in the host's web page, under Applications\.$/,
      ),
    });
  });

  it('finds the Desktop entry whatever its case', async () => {
    const apps = HOST_FILES['apps.json'];
    writeHostFile('apps.json', {
      ...apps,
      apps: [apps.apps[0], { ...apps.apps[1], name: 'desktop' }],
    });
    expect(await artemisAfterRestart()).toEqual({
      hostUuid: '6F9E3C1A-2B4D-4E8F-9A0B-1C2D3E4F5A6B',
      desktopUuid: 'D35C70D0-1A2B-4C3D-8E9F-0A1B2C3D4E5F',
    });
  });

  it('is pushed on the WebSocket when the host’s files change', async () => {
    writeHostFile('apps.json', { apps: [] });
    await restart();
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    const artemisOf = (message: unknown) =>
      (message as { artemis: unknown }).artemis;
    expect(artemisOf(await live.next())).toEqual({
      problem: expect.stringMatching(/no Desktop app/),
    });
    // The host set up again on the PC: no restart of the PC app needed.
    writeHostFile('apps.json', HOST_FILES['apps.json']);
    expect(artemisOf(await live.next())).toEqual(
      (example('full-state.json') as { artemis: unknown }).artemis,
    );
    live.socket.close();
  });
});

describe('the host’s state file', () => {
  // The state file holds the host's secrets: only its id may leave it.
  const neverShown = (text: string) => {
    for (const secret of [...HOST_SECRETS, 'named_devices', 'password']) {
      expect(text).not.toContain(secret);
    }
  };

  it('gives the phone app nothing but the host’s id', async () => {
    const response = await fetch(url('/state'));
    neverShown(await response.text());
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    neverShown(JSON.stringify(await live.next()));
    live.socket.close();
  });

  it('gives nothing of itself away when it’s broken', async () => {
    // Cut off halfway: a JSON reader's error quotes the text it choked on.
    writeHostFile(
      'sunshine_state.json',
      JSON.stringify(HOST_FILES['sunshine_state.json']).slice(0, 90),
    );
    expect(await artemisAfterRestart()).toEqual({
      problem: expect.stringMatching(/can't read the host's id/),
    });
    const response = await fetch(url('/state'));
    neverShown(await response.text());
  });

  it('is never written to', async () => {
    const file = path.join(fake.hostFolder, 'sunshine_state.json');
    const before = fs.readFileSync(file, 'utf8');
    await restart();
    await artemisNow();
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });
});
