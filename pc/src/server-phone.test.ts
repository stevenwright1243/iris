// Seam 1: the allowed phone and the server's listening. Only the settings
// window can pick the phone (never the server), a device that stops being
// the phone loses its open WebSocket, and the server waits for Tailscale
// and listens once it's up. The setup is in test-server.ts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ListenStatus, RunningServer } from './server';
import {
  fake,
  LAPTOP,
  openLive,
  PHONE,
  PROJECTS,
  restart,
  restartWithoutTailscale,
  send,
  settingsWindow,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

// What settings.json holds now.
const savedFile = () =>
  JSON.parse(
    fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
  ) as Record<string, unknown>;

// Resolves once the server's status is `state`.
const statusBecomes = (server: RunningServer, state: ListenStatus['state']) =>
  new Promise<void>((resolve) => {
    if (server.status().state === state) {
      resolve();
      return;
    }
    const stop = server.onStatus((status) => {
      if (status.state === state) {
        stop();
        resolve();
      }
    });
  });

describe('the allowed phone', () => {
  it("can't be changed through the server", async () => {
    // No such command...
    const asked = await send({ type: 'setAllowedPhone', phone: LAPTOP });
    expect(asked.status).toBe(400);
    // ...and a phone slipped into a command that exists is ignored.
    const slipped = await send({
      type: 'addProjectFolder',
      folder: fake.folder,
      allowedPhone: LAPTOP,
    });
    expect(slipped.status).toBe(200);
    expect(savedFile().allowedPhone).toEqual(PHONE);
    fake.caller = LAPTOP;
    expect((await fetch(url('/state'))).status).toBe(403);
  });

  it("is picked in the settings window from the tailnet's devices, kept in the file with everything else", async () => {
    writeSettings({ projects: PROJECTS, colour: 'iris' });
    await restart();
    expect(await settingsWindow().setPhone(PHONE.id)).toEqual({ ok: true });
    expect(savedFile()).toMatchObject({
      allowedPhone: PHONE,
      projects: PROJECTS,
      colour: 'iris',
    });
    // Still the phone after the PC app starts again.
    await restart();
    expect(settingsWindow().phone()).toEqual(PHONE);
    expect((await fetch(url('/state'))).status).toBe(200);
  });

  it("can't be a device the tailnet doesn't list, or picked while Tailscale is down", async () => {
    const window = settingsWindow();
    expect(await window.setPhone('nNotThere1CNTRL')).toMatchObject({
      ok: false,
    });
    fake.address = undefined;
    expect(await window.setPhone(LAPTOP.id)).toMatchObject({ ok: false });
    expect(savedFile().allowedPhone).toEqual(PHONE);
  });

  it("closes the old phone's open WebSocket when another device is picked", async () => {
    const live = await openLive();
    if (live.status !== 'open') throw new Error('not opened');
    const closed = new Promise<number>((resolve) =>
      live.socket.on('close', (code) => resolve(code)),
    );
    await live.next();
    expect(await settingsWindow().setPhone(LAPTOP.id)).toEqual({ ok: true });
    expect(await closed).toBe(1008);
  });
});

describe('listening', () => {
  it('waits for Tailscale, then listens, and waits again if Tailscale goes', async () => {
    const server = await restartWithoutTailscale();
    expect(server.status()).toEqual({ state: 'waitingForTailscale' });
    expect(server.port()).toBeUndefined();

    fake.address = '127.0.0.1';
    const port = await server.listening;
    expect(server.status()).toEqual({
      state: 'listening',
      address: '127.0.0.1',
      port,
    });
    expect((await fetch(url('/state'))).status).toBe(200);

    // The phone's WebSocket open shows in the status.
    const live = await openLive();
    if (live.status !== 'open') throw new Error('not opened');
    await statusBecomes(server, 'phoneConnected');
    live.socket.close();
    await statusBecomes(server, 'listening');

    fake.address = undefined;
    await statusBecomes(server, 'waitingForTailscale');
    expect(server.port()).toBeUndefined();
  });
});
