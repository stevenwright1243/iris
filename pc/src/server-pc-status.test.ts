// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests cover the PC's status for the Hermit Purple row: the LG, the video
// playing and Discord's voice panel, read only while a phone app is
// connected. The setup is in test-server.ts.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FullState } from './contract';
import { appLinkOf, panelIn } from './discord';
import { browserOf, sessionsIn } from './media-session';
import { createNowPlayingPicker } from './pc-status';
import {
  example,
  fake,
  openLive,
  PHONE,
  pcLooks,
  restart,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

const stateNow = async () =>
  (await (await fetch(url('/state'))).json()) as FullState;

// The example's LG, video and Discord, as the PC would have them.
const asInExample = async () => {
  writeSettings({
    allowedPhone: PHONE,
    shortcuts: [
      {
        id: 'lg',
        name: 'LG monitor',
        kind: 'switch',
        folder: fake.folder,
        on: 'lg on',
        off: 'lg off',
        // Off: there's no such file.
        isOn: { file: path.join(fake.folder, 'lg.on') },
        lgModeBeforeOff: '5k2k',
      },
    ],
  });
  await restart();
  fake.mediaSessions = [
    // Music, which isn't counted.
    {
      app: 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify',
      title: 'Made In Heaven - 2011 Remaster',
      artist: 'Queen',
      status: 'Playing',
    },
    {
      app: 'Chrome',
      title: 'Frieren Episode 3 Reaction',
      artist: 'Some Channel',
      status: 'Playing',
    },
  ];
  fake.discordPanel = {
    muted: false,
    deafened: false,
    voice: { channel: 'General', server: 'serfer', live: true },
  };
};

describe("the PC's status", () => {
  it('says what plays, Discord and the LG while a phone app is connected', async () => {
    await asInExample();
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await pcLooks(2);
    const wanted = example('full-state-pc-status.json') as FullState;
    expect(await stateNow()).toMatchObject({
      lg: wanted.lg,
      nowPlaying: wanted.nowPlaying,
      discord: wanted.discord,
      shortcuts: wanted.shortcuts,
    });
    live.socket.close();
  });

  it("reads nothing while no phone app is connected, and drops Discord's panel once none is", async () => {
    await asInExample();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(fake.pcLooks).toBe(0);
    expect(await stateNow()).not.toHaveProperty('discord');
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await pcLooks(2);
    live.socket.close();
    await new Promise((resolve) => setTimeout(resolve, 40));
    const looks = fake.pcLooks;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(fake.pcLooks).toBe(looks);
    const after = await stateNow();
    expect(after).not.toHaveProperty('discord');
    // The video last played stays.
    expect(after.nowPlaying?.title).toBe('Frieren Episode 3 Reaction');
  });

  it("tells VLC's video, paused, by its window title", async () => {
    await asInExample();
    fake.mediaSessions = [];
    fake.vlcTitle = 'Show - 01.mkv - VLC media player';
    fake.vlcFile = 'paused';
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await pcLooks(2);
    expect((await stateNow()).nowPlaying).toEqual({
      title: 'Show - 01.mkv',
      app: 'VLC',
      playing: false,
    });
    live.socket.close();
  });

  it('has no LG without a shortcut switch for it', async () => {
    expect(await stateNow()).not.toHaveProperty('lg');
  });
});

describe('picking what plays', () => {
  const chrome = { title: 'A video', app: 'Chrome', playing: true };
  const vlc = { title: 'Show - 01.mkv', app: 'VLC', playing: true };

  it('picks the one that began playing last', () => {
    const pick = createNowPlayingPicker();
    expect(pick([chrome])).toEqual(chrome);
    expect(pick([chrome, vlc])).toEqual(vlc);
    expect(pick([vlc, chrome])).toEqual(vlc);
  });

  it('keeps the last one while it is open and paused, until another plays', () => {
    const pick = createNowPlayingPicker();
    pick([chrome]);
    const chromePaused = { ...chrome, playing: false };
    // VLC open but paused isn't something else playing.
    expect(pick([chromePaused, { ...vlc, playing: false }])).toEqual(
      chromePaused,
    );
    expect(pick([vlc, chromePaused])).toEqual(vlc);
  });

  it("drops the last one once it closes (the user's ask, 2026-12-04)", () => {
    const pick = createNowPlayingPicker();
    pick([vlc]);
    expect(pick([])).toBeUndefined();
    // Another video open but paused shows in its place.
    pick([vlc]);
    const chromePaused = { ...chrome, playing: false };
    expect(pick([chromePaused])).toEqual(chromePaused);
  });

  it('shows a video open but paused before anything has played, and nothing with none', () => {
    expect(createNowPlayingPicker()([])).toBeUndefined();
    const paused = { ...vlc, playing: false };
    expect(createNowPlayingPicker()([paused])).toEqual(paused);
  });
});

describe("reading Windows' and Discord's answers", () => {
  it('reads the media sessions, and nothing from a broken answer', () => {
    expect(
      sessionsIn(
        '[{"app":"Chrome","title":"A video","artist":"Someone","status":"Playing"}]',
      ),
    ).toEqual([
      { app: 'Chrome', title: 'A video', artist: 'Someone', status: 'Playing' },
    ]);
    expect(sessionsIn('')).toEqual([]);
    expect(sessionsIn('not json')).toEqual([]);
  });

  it("opens only a Discord channel's own address, as Discord's app link", () => {
    expect(
      appLinkOf(
        'https://discord.com/channels/1085406128353067048/1085406129061892099',
      ),
    ).toBe('discord://-/channels/1085406128353067048/1085406129061892099');
    expect(appLinkOf('https://discord.com/channels/1/2; calc')).toBeUndefined();
    expect(appLinkOf('https://example.com/channels/1/2')).toBeUndefined();
  });

  it('counts web browsers only', () => {
    expect(browserOf('Chrome')).toBe('Chrome');
    expect(browserOf('MSEdge')).toBe('Edge');
    expect(browserOf('308046B0AF4A39CB')).toBe('Firefox');
    expect(
      browserOf('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify'),
    ).toBeUndefined();
  });

  it("reads Discord's panel: the state, and the voice channel and server", () => {
    expect(panelIn('noDiscord')).toBeUndefined();
    expect(panelIn('state mute on deafen off')).toEqual({
      muted: true,
      deafened: false,
    });
    expect(
      panelIn(
        'state mute off deafen off voice at https://discord.com/channels/1/2 in General / serfer',
      ),
    ).toEqual({
      muted: false,
      deafened: false,
      voice: {
        channel: 'General',
        server: 'serfer',
        live: false,
        link: 'https://discord.com/channels/1/2',
      },
    });
    // `-`: the link's address couldn't be read.
    expect(
      panelIn(
        'state mute unknown deafen on voice live at - in a / b / The Server',
      ),
    ).toEqual({
      muted: null,
      deafened: true,
      voice: { channel: 'a / b', server: 'The Server', live: true },
    });
  });
});
