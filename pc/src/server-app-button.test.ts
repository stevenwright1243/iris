// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the Picture page's app button, on `/picture`: the app in focus,
// told live, and File Explorer's menu of folder shortcuts. The fake Windows
// port says what's in focus and records the folders opened (test-server.ts).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VLC } from './vlc';
import {
  aProcess,
  CHROME,
  DISCORD,
  example,
  fake,
  inputRecords,
  openLive,
  openPicture,
  pcLooks,
  PHONE,
  QBITTORRENT_EXE,
  restart,
  STARTING_FOLDERS,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

const openViewer = async () => {
  const opened = await openPicture();
  if (opened.status !== 'open') {
    throw new Error(`the picture's WebSocket was refused (${opened.status})`);
  }
  expect(await opened.next()).toEqual(example('picture-lg.json'));
  const send = (message: unknown) =>
    opened.socket.send(JSON.stringify(message));
  return { ...opened, send };
};

const notice = (message: string) => ({ type: 'notice', message });
const folders = (list: string[], recent: string[] = []) => ({
  type: 'explorerFolders',
  folders: list,
  recent,
});
// The logos of the apps with menus: the fake port's made-up icons of
// Chrome and Discord (open), Windows' File Explorer, and VLC where it
// installs.
const EXPLORER = path.win32.join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'explorer.exe',
);
const icon = (exe: string) =>
  Buffer.from(`icon 0 of ${exe}`).toString('base64');
const logos = {
  type: 'appIcons',
  icons: {
    chrome: icon(CHROME.exe),
    discord: icon(DISCORD.exe),
    explorer: icon(EXPLORER),
    vlc: icon(VLC),
    qbittorrent: icon(QBITTORRENT_EXE),
  },
};
const DESKTOP = STARTING_FOLDERS[0]!;
const TORRENTS = STARTING_FOLDERS[1]!;

// A watch history of three episodes of one series, then two films, newest
// first, saved before the PC app starts.
const GURREN = 'D:\\Torrents\\Gurren Lagann (2007)\\Season 1';
const SPIRITED = 'D:\\Torrents\\Spirited Away (2001)';
const MONONOKE = 'D:\\Torrents\\Princess Mononoke (1997)';
const watched = (file: string) => ({
  file,
  name: path.win32.basename(file),
  watchedAt: '2026-12-04T00:00:00.000Z',
});
const withWatchHistory = async (files: string[]) => {
  writeSettings({ allowedPhone: PHONE, watchHistory: files.map(watched) });
  await restart();
};
const HISTORY = [
  `${GURREN}\\Episode 3.mkv`,
  `${GURREN}\\Episode 2.mkv`,
  `${SPIRITED}\\Spirited Away.mkv`,
  `${GURREN}\\Episode 1.mkv`,
  `${MONONOKE}\\Princess Mononoke.mkv`,
];

const savedFolders = () =>
  (
    JSON.parse(
      fs.readFileSync(path.join(fake.folder, 'settings.json'), 'utf8'),
    ) as { explorerFolders?: string[] }
  ).explorerFolders;

describe('the app in focus', () => {
  it('is told once asked, with its icon, then the logos, and again when it changes', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'watchFocusedApp' });
    expect(await viewer.next()).toEqual(example('picture-focused-app.json'));
    expect(await viewer.next()).toEqual(logos);
    fake.focusedProgram = { name: 'chrome', exe: CHROME.exe };
    expect(await viewer.next()).toEqual({
      type: 'focusedApp',
      name: 'chrome',
      exe: CHROME.exe,
      icon: Buffer.from(`icon 0 of ${CHROME.exe}`).toString('base64'),
    });
    fake.focusedProgram = undefined;
    expect(await viewer.next()).toEqual({
      type: 'focusedApp',
      name: null,
      exe: null,
      icon: null,
    });
  });

  it('says when Chrome is showing Crunchyroll, and when it stops', async () => {
    fake.focusedProgram = { name: 'chrome', exe: CHROME.exe };
    const viewer = await openViewer();
    viewer.send({ type: 'watchFocusedApp' });
    const chrome = {
      type: 'focusedApp',
      name: 'chrome',
      exe: CHROME.exe,
      icon: icon(CHROME.exe),
    };
    expect(await viewer.next()).toEqual(chrome);
    expect(await viewer.next()).toEqual(logos);
    fake.focusedProgram = { ...fake.focusedProgram, site: 'crunchyroll' };
    expect(await viewer.next()).toEqual({ ...chrome, site: 'crunchyroll' });
    fake.focusedProgram = { name: 'chrome', exe: CHROME.exe };
    expect(await viewer.next()).toEqual(chrome);
  });

  it("makes each program's icon once", async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'watchFocusedApp' });
    await viewer.next();
    await viewer.next();
    fake.focusedProgram = undefined;
    await viewer.next();
    fake.focusedProgram = { name: 'Discord', exe: fake.programs[1]!.exe };
    expect(await viewer.next()).toEqual(example('picture-focused-app.json'));
    // Discord's, then Chrome's, File Explorer's, VLC's and qBittorrent's
    // for the logos.
    expect(fake.iconRequests.map(({ file }) => file)).toEqual([
      DISCORD.exe,
      CHROME.exe,
      EXPLORER,
      VLC,
      QBITTORRENT_EXE,
    ]);
  });

  it("isn't told unless the viewer asks", async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askExplorerFolders' });
    // The first message after asking is the answer, not the app in focus.
    expect(await viewer.next()).toEqual(folders(STARTING_FOLDERS));
  });
});

describe("File Explorer's menu", () => {
  it("starts with the starting folders, and the last watched videos' folders", async () => {
    await withWatchHistory(HISTORY);
    const viewer = await openViewer();
    viewer.send({ type: 'askExplorerFolders' });
    // Three episodes of one series and two films: three folders.
    expect(await viewer.next()).toEqual(
      folders(STARTING_FOLDERS, [GURREN, SPIRITED, MONONOKE]),
    );
  });

  it('keeps five of the last watched folders, only ones still there', async () => {
    const more = ['E:\\A', 'E:\\B', 'E:\\C', 'E:\\D'].map(
      (folder) => `${folder}\\video.mkv`,
    );
    await withWatchHistory([...HISTORY, ...more]);
    fake.missingFiles = [SPIRITED];
    const viewer = await openViewer();
    viewer.send({ type: 'askExplorerFolders' });
    expect(await viewer.next()).toEqual(
      folders(STARTING_FOLDERS, [GURREN, MONONOKE, 'E:\\A', 'E:\\B', 'E:\\C']),
    );
  });

  it('opens a last watched folder as it does a shortcut', async () => {
    await withWatchHistory(HISTORY);
    const viewer = await openViewer();
    viewer.send({ type: 'openExplorerFolder', folder: SPIRITED });
    expect(await inputRecords(1)).toEqual([{ explorer: SPIRITED }]);
  });

  it('adds the folder the File Explorer window in focus shows', async () => {
    const viewer = await openViewer();
    fake.explorerFolder = 'C:\\AI';
    viewer.send({ type: 'addExplorerFolder' });
    expect(await viewer.next()).toEqual(
      folders([...STARTING_FOLDERS, 'C:\\AI']),
    );
    expect(await viewer.next()).toEqual(notice('AI added'));
    expect(savedFolders()).toEqual([...STARTING_FOLDERS, 'C:\\AI']);
  });

  it('says so when no File Explorer window is in focus', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'addExplorerFolder' });
    expect(await viewer.next()).toEqual(
      notice('No File Explorer window in focus shows a folder'),
    );
  });

  it('adds a folder picked on the phone, tidied, only if it is there', async () => {
    const viewer = await openViewer();
    viewer.send({
      type: 'addExplorerFolder',
      folder: 'C:/Users/me/Downloads/',
    });
    expect(await viewer.next()).toEqual(
      folders([...STARTING_FOLDERS, 'C:\\Users\\me\\Downloads']),
    );
    expect(await viewer.next()).toEqual(notice('Downloads added'));
    fake.missingFiles = ['E:\\Gone'];
    viewer.send({ type: 'addExplorerFolder', folder: 'E:\\Gone' });
    expect(await viewer.next()).toEqual(notice("That folder isn't there"));
    viewer.send({ type: 'addExplorerFolder', folder: 'relative\\folder' });
    expect(await viewer.next()).toEqual(notice("That folder isn't there"));
  });

  it("doesn't add a folder twice", async () => {
    const viewer = await openViewer();
    viewer.send({ ...(example('picture-add-explorer-folder.json') as object) });
    expect(await viewer.next()).toEqual(notice('Torrents is already there'));
    expect(await viewer.next()).toEqual(folders(STARTING_FOLDERS));
  });

  it('removes one', async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-remove-explorer-folder.json'));
    expect(await viewer.next()).toEqual(folders([DESKTOP]));
    expect(savedFolders()).toEqual([DESKTOP]);
  });

  it('opens a saved one, and only one the menu shows', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'openExplorerFolder', folder: 'C:\\Windows' });
    viewer.send(example('picture-open-explorer-folder.json'));
    expect(await inputRecords(1)).toEqual([{ explorer: TORRENTS }]);
  });

  it("plays File Explorer's selection in VLC, in watch order", async () => {
    const viewer = await openViewer();
    const episodes = [2, 3, 10].map((n) => `${GURREN}\\Episode ${n}.mkv`);
    // As File Explorer gives a Shift-click from episode 2 to 10: the
    // focused (last) one first.
    fake.explorerSelection = [episodes[2]!, episodes[0]!, episodes[1]!];
    viewer.send(example('picture-play-explorer-selection.json'));
    expect(await viewer.next()).toEqual(
      notice('Playing in VLC, 2 more queued'),
    );
    expect(fake.input).toEqual([{ playAll: episodes }]);
  });

  it('says so when nothing is selected, or no File Explorer is in focus', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'playExplorerSelection' });
    expect(await viewer.next()).toEqual(
      notice('No File Explorer window is in focus'),
    );
    fake.explorerSelection = [];
    viewer.send({ type: 'playExplorerSelection' });
    expect(await viewer.next()).toEqual(
      notice('Select some videos in File Explorer first'),
    );
    expect(fake.input).toEqual([]);
  });

  it("says so when a saved one isn't there any more (File Explorer)", async () => {
    const viewer = await openViewer();
    fake.missingFiles = [TORRENTS];
    viewer.send(example('picture-open-explorer-folder.json'));
    expect(await viewer.next()).toEqual(
      notice("Torrents isn't there any more"),
    );
    expect(fake.input).toEqual([]);
  });
});

describe("Crunchyroll's dubs and subtitles", () => {
  const TRACKS = {
    audio: [
      { name: 'Japanese', playing: true },
      { name: 'Français', playing: false },
    ],
    subtitles: [
      { name: 'English', playing: false },
      { name: 'None', playing: true },
    ],
  };

  it('are told when asked, and changed by name', async () => {
    const viewer = await openViewer();
    fake.crunchyroll = TRACKS;
    viewer.send({ type: 'askCrunchyroll' });
    expect(await viewer.next()).toEqual({
      type: 'crunchyroll',
      state: 'open',
      ...TRACKS,
    });
    viewer.send(example('picture-crunchyroll-track.json'));
    expect(await viewer.next()).toEqual(example('picture-crunchyroll.json'));
  });

  it('say so without a player, or when one is not changed', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askCrunchyroll' });
    expect(await viewer.next()).toEqual({
      type: 'crunchyroll',
      state: 'noPlayer',
      audio: [],
      subtitles: [],
    });
    fake.crunchyroll = TRACKS;
    fake.crunchyrollPicks = false;
    viewer.send({ type: 'crunchyrollTrack', kind: 'audio', name: 'Français' });
    expect(await viewer.next()).toEqual(
      notice("Crunchyroll didn't change to Français"),
    );
    expect(await viewer.next()).toEqual({
      type: 'crunchyroll',
      state: 'open',
      ...TRACKS,
    });
  });
});

describe("Discord's menu", () => {
  it('reads and toggles mute and deafen', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askDiscord' });
    expect(await viewer.next()).toEqual({
      type: 'discordVoice',
      found: true,
      muted: false,
      deafened: false,
    });
    viewer.send(example('picture-discord.json'));
    expect(await viewer.next()).toEqual(example('picture-discord-voice.json'));
    expect(fake.input).toEqual([{ discord: 'mute' }]);
  });

  it("passes on what Discord's other actions say", async () => {
    const viewer = await openViewer();
    fake.discordNotice = 'Join a voice channel in Discord first';
    viewer.send({ type: 'discord', do: 'goLiveVlc' });
    expect(await viewer.next()).toEqual(
      notice('Join a voice channel in Discord first'),
    );
    viewer.send({ type: 'discord', do: 'shout' });
    fake.discordNotice = 'Discord: Idle';
    viewer.send({ type: 'discord', do: 'idle' });
    expect(await viewer.next()).toEqual(notice('Discord: Idle'));
    expect(fake.input).toEqual([{ discord: 'goLiveVlc' }, { discord: 'idle' }]);
  });

  const GENERAL = {
    channel: 'General',
    server: 'serfer',
    live: false,
    link: 'https://discord.com/channels/1085406128353067048/1085406129061892099',
  };

  it('says so when Reconnect has no channel to go back to', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'discord', do: 'reconnect' });
    expect(await viewer.next()).toEqual(
      notice("Iris hasn't seen Discord in a voice channel yet"),
    );
    expect(fake.input).toEqual([]);
  });

  it('Disconnect notes the channel it leaves, and Reconnect joins it again, after a restart too', async () => {
    fake.discordPanel = { muted: false, deafened: false, voice: GENERAL };
    const viewer = await openViewer();
    fake.discordNotice = 'Left the voice channel';
    viewer.send({ type: 'discord', do: 'disconnect' });
    expect(await viewer.next()).toEqual(notice('Left the voice channel'));
    viewer.socket.close();
    // Kept in the settings.
    await restart();
    fake.discordPanel = { muted: false, deafened: false };
    fake.discordNotice = undefined;
    const again = await openViewer();
    again.send({ type: 'discord', do: 'reconnect' });
    expect(await again.next()).toEqual(notice('Joining General (serfer)'));
    expect(fake.input).toEqual([
      { discord: 'disconnect' },
      { discord: 'reconnect', channel: GENERAL.link },
    ]);
  });

  describe("the menu's Join a server", () => {
    const SERVERS = (
      example('picture-discord-servers.json') as {
        servers: { channel: string; server: string; link: string }[];
      }
    ).servers;

    it('lists the saved server channels, empty before any', async () => {
      const viewer = await openViewer();
      viewer.send(example('picture-ask-discord-servers.json'));
      expect(await viewer.next()).toEqual({
        type: 'discordServers',
        servers: [],
      });
    });

    it('joins a listed one as Reconnect does, then lists them again', async () => {
      writeSettings({ allowedPhone: PHONE, discordRecentVoice: SERVERS });
      await restart();
      const viewer = await openViewer();
      viewer.send(example('picture-ask-discord-servers.json'));
      expect(await viewer.next()).toEqual(
        example('picture-discord-servers.json'),
      );
      viewer.send(example('picture-discord-join.json'));
      expect(await viewer.next()).toEqual(notice('Joining General (serfer)'));
      expect(await viewer.next()).toEqual(
        example('picture-discord-servers.json'),
      );
      expect(fake.input).toEqual([
        { discord: 'reconnect', channel: 'https://discord.com/channels/1/2' },
      ]);
    });

    it("won't join a link that isn't in the saved list", async () => {
      writeSettings({ allowedPhone: PHONE, discordRecentVoice: SERVERS });
      await restart();
      const viewer = await openViewer();
      viewer.send({
        type: 'discordJoin',
        link: 'https://discord.com/channels/9/9',
      });
      expect(await viewer.next()).toEqual(
        notice("Iris doesn't know that voice channel"),
      );
      expect((await viewer.next()) as unknown).toMatchObject({
        type: 'discordServers',
      });
      expect(fake.input).toEqual([]);
      // Not even a link of the right shape without text: ignored.
      viewer.send({ type: 'discordJoin', link: 3 });
      viewer.send({ type: 'discordJoin' });
      viewer.send({ type: 'askDiscordServers' });
      expect(await viewer.next()).toMatchObject({ type: 'discordServers' });
    });

    it("keeps the channel Disconnect leaves, not a call's, in the list", async () => {
      fake.discordPanel = { muted: false, deafened: false, voice: GENERAL };
      const viewer = await openViewer();
      // The notice says Disconnect is done (it waits its turn; asking doesn't).
      fake.discordNotice = 'Left the voice channel';
      viewer.send({ type: 'discord', do: 'disconnect' });
      expect(await viewer.next()).toEqual(notice('Left the voice channel'));
      viewer.send({ type: 'askDiscordServers' });
      expect(await viewer.next()).toEqual({
        type: 'discordServers',
        servers: [{ channel: 'General', server: 'serfer', link: GENERAL.link }],
      });
      // A call (`@me` where a server's id is) isn't kept.
      fake.discordPanel = {
        muted: false,
        deafened: false,
        voice: {
          channel: 'Mum',
          server: '',
          live: false,
          link: 'https://discord.com/channels/@me/55',
        },
      };
      viewer.send({ type: 'discord', do: 'disconnect' });
      expect(await viewer.next()).toEqual(notice('Left the voice channel'));
      viewer.send({ type: 'askDiscordServers' });
      expect(((await viewer.next()) as { servers: unknown[] }).servers).toEqual(
        [{ channel: 'General', server: 'serfer', link: GENERAL.link }],
      );
    });
  });

  it("reads the call's people, and sets one's volume and mute", async () => {
    // The example less its `type`, as the port gives it.
    const { type: _, ...call } = example('picture-discord-call.json') as {
      type: string;
    } & typeof fake.discordCall;
    fake.discordCall = call;
    const viewer = await openViewer();
    viewer.send({ type: 'askDiscordCall' });
    expect(await viewer.next()).toEqual(example('picture-discord-call.json'));
    viewer.send(example('picture-set-discord-person.json'));
    const changed = (await viewer.next()) as typeof call;
    expect(changed.people[0]).toMatchObject({ name: 'teq', volume: 80 });
    viewer.send({
      type: 'setDiscordPerson',
      id: '1085405870457897030',
      muted: true,
    });
    expect(((await viewer.next()) as typeof call).people[0]).toMatchObject({
      volume: 80,
      muted: true,
    });
    // Not a number id, a volume past 200, or nothing to change: ignored.
    viewer.send({ type: 'setDiscordPerson', id: 'teq', volume: 50 });
    viewer.send({ type: 'setDiscordPerson', id: '1', volume: 250 });
    viewer.send({ type: 'setDiscordPerson', id: '1' });
    viewer.send({ type: 'askDiscordCall', approve: true });
    expect(await viewer.next()).toMatchObject({ type: 'discordCall' });
    expect(fake.input).toEqual([{ discordApprove: true }]);
  });

  it("lists the call's streams, watches and closes them, and sets one's volume", async () => {
    // The example less its `type`, as the port gives it.
    const { type: _, ...streams } = example('picture-discord-streams.json') as {
      type: string;
    } & typeof fake.discordStreams;
    fake.discordStreams = streams;
    const viewer = await openViewer();
    viewer.send({ type: 'askDiscordStreams', show: true });
    expect(await viewer.next()).toEqual(
      example('picture-discord-streams.json'),
    );
    viewer.send(example('picture-discord-streams-do.json'));
    const watching = (await viewer.next()) as typeof streams;
    expect(watching.streams.map((each) => each.watching)).toEqual([true, true]);
    viewer.send(example('picture-set-discord-stream.json'));
    const quieter = (await viewer.next()) as typeof streams;
    expect(quieter.streams[0]).toMatchObject({ name: 'Taco', volume: 60 });
    // What went wrong is said first.
    fake.discordStreamsNotice = "That stream isn't in Discord's call any more";
    viewer.send({
      type: 'discordStreamsDo',
      do: 'close',
      streams: ['taco00442'],
    });
    expect(await viewer.next()).toEqual(
      notice("That stream isn't in Discord's call any more"),
    );
    expect(await viewer.next()).toMatchObject({ type: 'discordStreams' });
    // Nothing to watch, no such action, a volume past 200: ignored.
    viewer.send({ type: 'discordStreamsDo', do: 'watch', streams: [] });
    viewer.send({
      type: 'discordStreamsDo',
      do: 'mute',
      streams: ['taco00442'],
    });
    viewer.send({ type: 'setDiscordStream', id: 'taco00442', volume: 250 });
    // Closing none goes back to the call's page.
    viewer.send({ type: 'discordStreamsDo', do: 'close', streams: [] });
    expect(await viewer.next()).toMatchObject({ type: 'notice' });
    expect(fake.input).toEqual([
      { showDiscordCall: true },
      { discordStreams: 'watch', ids: ['taco00442', 'wildflower'] },
      { discordStreams: 'close', ids: ['taco00442'] },
      { discordStreams: 'close', ids: [] },
    ]);
  });

  it('keeps the voice channel the PC status sees', async () => {
    fake.discordPanel = { muted: false, deafened: false, voice: GENERAL };
    const live = await openLive();
    if (live.status !== 'open') throw new Error(`refused: ${live.status}`);
    await pcLooks(2);
    live.socket.close();
    const viewer = await openViewer();
    viewer.send({ type: 'discord', do: 'reconnect' });
    expect(await viewer.next()).toEqual(notice('Joining General (serfer)'));
    expect(fake.input).toEqual([
      { discord: 'reconnect', channel: GENERAL.link },
    ]);
  });
});

describe("Chrome's graphics acceleration", () => {
  const CHROME_RUNNING = aProcess({ path: CHROME.exe });

  it('is told when asked', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'askChromeGpu' });
    expect(await viewer.next()).toEqual({ type: 'chromeGpu', on: true });
  });

  it('quits Chrome, switches it once Chrome has gone, and starts Chrome again with its tabs', async () => {
    fake.processes = [...fake.processes, CHROME_RUNNING];
    const viewer = await openViewer();
    viewer.send(example('picture-set-chrome-gpu.json'));
    expect(await viewer.next()).toEqual(notice('Restarting Chrome…'));
    expect(await viewer.next()).toEqual(
      notice("Chrome's graphics acceleration off"),
    );
    expect(await viewer.next()).toEqual(example('picture-chrome-gpu.json'));
    expect(fake.input).toEqual([
      { quitChrome: CHROME.exe },
      { chromeGpu: false },
      { start: CHROME.exe, args: ['--restore-last-session'] },
    ]);
  });

  it("switches it without starting Chrome when it isn't running", async () => {
    const viewer = await openViewer();
    viewer.send(example('picture-set-chrome-gpu.json'));
    expect(await viewer.next()).toEqual(
      notice("Chrome's graphics acceleration off"),
    );
    expect(await viewer.next()).toEqual(example('picture-chrome-gpu.json'));
    expect(fake.input).toEqual([{ chromeGpu: false }]);
  });

  it("changes nothing when Chrome won't quit", async () => {
    fake.processes = [...fake.processes, CHROME_RUNNING];
    fake.chromeQuits = false;
    const viewer = await openViewer();
    viewer.send(example('picture-set-chrome-gpu.json'));
    expect(await viewer.next()).toEqual(notice('Restarting Chrome…'));
    expect(await viewer.next()).toEqual(
      notice(
        "Chrome didn't quit (something may keep it running in the background), so nothing was changed",
      ),
    );
    expect(fake.input).toEqual([{ quitChrome: CHROME.exe }]);
    expect(fake.chromeGpu).toBe(true);
  });

  it('does nothing when it is already as asked, or without its settings', async () => {
    const viewer = await openViewer();
    viewer.send({ type: 'setChromeGpu', on: true });
    expect(await viewer.next()).toEqual({ type: 'chromeGpu', on: true });
    fake.chromeGpu = undefined;
    viewer.send({ type: 'setChromeGpu', on: false });
    expect(await viewer.next()).toEqual(
      notice("Chrome's settings weren't found"),
    );
    expect(fake.input).toEqual([]);
  });
});
