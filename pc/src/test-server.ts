// The shared setup for the seam 1 tests (server-*.test.ts): the PC app's
// server running on localhost with Iris core behind it, a fake Windows port
// the test scripts, and a temporary data folder (test-data-folder.ts). Not a
// test file itself.
//
// A test file calls `useServerHarness()` once at its top, which starts a
// fresh server before each test and closes it after. What a test changes
// about the fake PC (`fake.processes = [...]`, `fake.caller = LAPTOP`,
// `fake.windowed.set(...)`, `fake.startWindowMs = 50`) is a field of the one
// exported `fake` object, because an imported `let` can't be assigned from
// another file; the harness puts every field back before each test.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { WebSocket } from 'ws';
import { dataFolder, prepareFolder } from './app-data';
import { nameOf, sameProgram } from './app-windows';
import type {
  DiscordAction,
  DiscordCall,
  DiscordStreams,
  DiscordStreamsAction,
  DiscordInfo,
  OpenProgramInfo,
  PictureFromPc,
  PictureFromPhone,
  Quadrant,
  SkipName,
  VlcButtonName,
} from './contract';
import type { CrunchyrollTracks } from './crunchyroll';
import type { DiscordVoice } from './discord';
import { createDiscordHush } from './discord-hush';
import type { VlcState } from './vlc';
import { createIrisCore, type IrisCore } from './iris-core';
import type { KeyPress } from './keys';
import type { PictureSender } from './picture';
import { startServer, type RunningServer } from './server';
import {
  settingsWindowCalls,
  type SettingsWindowCalls,
} from './settings-window-calls';
import type {
  PixelRect,
  MemoryUse,
  ProcessInfo,
  Fill,
  TailnetDevice,
  TailnetPeer,
  MediaSession,
  OneTabOutcome,
  ThreadMessage,
  ThreadSettled,
  ThreadsRead,
  Torrent,
  WindowMove,
  WindowsPort,
} from './windows-port';

const CONTRACT = path.join(import.meta.dirname, '..', '..', 'contract');
export const example = (name: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(CONTRACT, name), 'utf8'));

export const PHONE: TailnetDevice = { id: 'nPhone1CNTRL', name: 'stevens-s24' };
export const LAPTOP: TailnetDevice = { id: 'nLaptop1CNTRL', name: 'laptop' };

// The projects behind the contract's full-state example, saved out of order
// and with a field this version doesn't know, as a hand-edited file might be.
export const PROJECTS = [
  {
    id: 'p-hermit-purple',
    name: 'Hermit Purple',
    folder: 'C:\\AI\\hermit-purple',
    command: 'npm run dev',
    order: 1,
    colour: 'purple',
  },
  {
    id: 'p-mobile-novels',
    name: 'mobile novels',
    folder: 'C:\\AI\\mobile-novels',
    command: 'npm start',
    order: 0,
    webAddress: 'http://100.112.64.125:5173/',
  },
];

// The shortcuts behind the contract's full-state example, in the test's data
// folder `folder`: Autopilot on (its file is there: the harness makes it),
// Basalt closed (nothing runs under its folder), and an action. Every
// command is made up: the fake Windows port only records them.
export const shortcutsIn = (folder: string) => [
  {
    id: 'autopilot',
    name: 'Autopilot',
    kind: 'switch',
    folder,
    on: 'autopilot on',
    off: 'autopilot off',
    isOn: { file: path.join(folder, 'autopilot.on') },
  },
  {
    id: 'basalt',
    name: 'Basalt',
    kind: 'app',
    folder: 'C:\\Iris-test\\basalt',
    open: 'open-basalt',
  },
  {
    id: 'vram',
    name: 'Dump VRAM',
    kind: 'action',
    folder,
    run: 'dump-vram',
  },
];

// The host's config folder as Apollo keeps it, with made-up values: the
// state file's secrets (which must never reach the phone) and the apps file,
// whose Desktop entry comes second so the right one has to be picked.
export const HOST_SECRETS = [
  'made-up-user',
  'made-up-salt',
  'made-up-password-hash',
  'made-up-phone',
  'made-up-certificate',
];
export const HOST_FILES = {
  'sunshine_state.json': {
    username: 'made-up-user',
    salt: 'made-up-salt',
    password: 'made-up-password-hash',
    root: {
      named_devices: [{ name: 'made-up-phone', cert: 'made-up-certificate' }],
      uniqueid: '6F9E3C1A-2B4D-4E8F-9A0B-1C2D3E4F5A6B',
    },
  },
  'apps.json': {
    env: {},
    version: 2,
    apps: [
      {
        name: 'Steam Big Picture',
        uuid: 'A1B2C3D4-0000-4000-8000-5E5E5E5E5E5E',
        detached: ['steam://open/bigpicture'],
      },
      {
        name: 'Desktop',
        uuid: 'D35C70D0-1A2B-4C3D-8E9F-0A1B2C3D4E5F',
        'image-path': 'desktop.png',
      },
    ],
  },
};

// Writes one of the host's files (as JSON, or as given if text) into this
// test's host config folder.
export const writeHostFile = (
  name: keyof typeof HOST_FILES,
  content: object | string,
) =>
  fs.writeFileSync(
    path.join(fake.hostFolder, name),
    typeof content === 'string' ? content : JSON.stringify(content, null, 2),
  );

// A process running on the PC, with only the fields a test cares about.
let nextId = 1000;
export const aProcess = (fields: Partial<ProcessInfo>): ProcessInfo => ({
  id: nextId++,
  parentId: 4,
  created: 1_700_000_000_000,
  ...fields,
});

/** qBittorrent, where it installs; a test adds its process to say it runs. */
export const QBITTORRENT_EXE =
  'C:\\Program Files\\qBittorrent\\qbittorrent.exe';
export const qbittorrentProcess = () => aProcess({ path: QBITTORRENT_EXE });

// What runs on the PC unless a test says otherwise: mobile novels' dev
// server (started by npm's shim, so its folder is in the command line), and
// things that have nothing to do with any project.
export const NOVELS_SERVER = aProcess({
  path: 'C:\\Program Files\\nodejs\\node.exe',
  commandLine:
    '"node" "C:\\AI\\mobile-novels\\node_modules\\.bin\\\\..\\vite\\bin\\vite.js"',
});
export const ELSEWHERE = [
  aProcess({ path: 'C:\\Windows\\explorer.exe', commandLine: 'explorer.exe' }),
  aProcess({ commandLine: undefined }),
];

// Each command the fake port was asked to start, with its root process id
// and a way for the test to end it with an exit code.
export interface Start {
  command: string;
  folder: string;
  logFile: string;
  id: number;
  exit: (code: number | null) => void;
}

// Everything a test may change about the fake PC, and what the fake port
// records for it to check.
interface Fake {
  // The temporary data folder of this test's PC app.
  folder: string;
  // The host's config folder (inside the data folder, so deleted with it),
  // which the settings point at unless a test says otherwise: never the
  // PC's real one.
  hostFolder: string;
  // Who Tailscale says is calling.
  caller: TailnetDevice | undefined;
  // The PC's Tailscale address; undefined while Tailscale is down.
  address: string | undefined;
  // The tailnet's devices as Tailscale lists them.
  devices: TailnetPeer[];
  // What runs on the PC.
  processes: ProcessInfo[];
  // Whether the process list can't be read just now.
  unreadable: boolean;
  starts: Start[];
  // Set when the next start should fail to start at all, with this reason.
  startFailure: string | undefined;
  // The processes with a shown window, by id: whether it closes when asked
  // (its process then ends) or is ignored.
  windowed: Map<number, 'closes' | 'ignores'>;
  // Each request to close windows and to force-kill, with its process ids.
  closeRequests: number[][];
  kills: number[][];
  // Processes a force-kill can't end (an elevated program, say).
  unkillable: Set<number>;
  // Run once after the next force-kill (something starting meanwhile).
  afterKill: (() => void) | undefined;
  // How long a start may go unseen before it fails; read when Iris core
  // starts, so a test that changes it calls `restart()`.
  startWindowMs: number;
  // How long a stop waits for windows to close: short, so tests are quick.
  stopWaitMs: number;
  // What each shortcut check command exits with (by command); one not
  // listed exits with 1 (off). Null: it hung, or couldn't be started.
  checks: Map<string, number | null>;
  // How long an app shortcut may go unseen after Open; read when Iris core
  // starts, so a test that changes it calls `restart()`.
  openWindowMs: number;
  // Each icon the fake port was asked to make: its file, number and size.
  // It answers with made-up bytes naming them.
  iconRequests: { file: string; index: number; size: number }[];
  // What T3 Code's threads read as: the threads, or why they can't be read;
  // or a function that says so afresh at each read.
  threads: ThreadsRead | (() => ThreadsRead);
  // Each thread's latest messages, by its id (none: they can't be read).
  threadMessages: Record<string, ThreadMessage[]>;
  // The messages put into threads' turns, in order; and what T3 Code says
  // of each.
  threadsMessaged: { threadId: string; runId: string; text: string }[];
  messaged: ThreadSettled;
  // What Claude answers when asked (undefined: it can't be asked), given
  // the question; and the questions it was asked.
  claude: ((prompt: string) => string | undefined) | undefined;
  claudeAsked: string[];
  /**
   * The fake picture sender: what has happened to it, in order (`start`,
   * `stop`, or a message from the viewer), and its way to the viewer now.
   */
  picture: (PictureFromPhone | 'start' | 'stop')[];
  toViewer: ((message: PictureFromPc) => void) | undefined;
  // The T3 Code folder each read of the threads was asked for.
  threadReads: string[];
  // What T3 Code answers a Settle with, and each thread it was asked to
  // settle, with its folder.
  settled: ThreadSettled;
  settles: { t3Folder: string; threadId: string }[];
  // The LG's place on the desktop in real pixels; undefined: no monitor.
  lg: PixelRect | undefined;
  // What the fake port was asked to do with the mouse and keyboard, in order.
  input: FakeInput[];
  // How long each fake click takes (to show the next waits for it).
  clickMs: number;
  // The program with keyboard focus, as Windows names its file.
  programInFront: string | undefined;
  // Why Windows refuses to change the LG's resolution, if it does.
  resolutionRefused: string | undefined;
  // Whether the server switches a 5K2K LG to 4K while there's a viewer
  // (read when it starts: `restart()` after setting it).
  lgWhileViewing: boolean;
  // How often the viewer is pinged (likewise read when the server starts).
  viewerPingMs: number | undefined;
  // Each switch of Windows' devices for the phone's mic (on or off), and
  // the problem it answers with, if any.
  micSwitches: boolean[];
  micProblem: string | undefined;
  // What the fake speech engine was given to hear (how much, with which
  // words), what it heard, and what went wrong, if anything.
  speech: { bytes: number; words: readonly string[] }[];
  speechHeard: string;
  speechProblem: string | undefined;
  // Each time Discord was muted or unmuted for a dictation.
  hushes: ('mute' | 'unmute')[];
  // The programs with a window open, front first.
  programs: OpenProgramInfo[];
  // What starting a program does: opens a window, opens none, or is refused.
  startOpens: 'window' | 'nothing' | 'refused';
  // How moving a window (placing an app) goes; `keptFullScreen` only when
  // it was to be left full screen.
  moveOutcome: WindowMove | 'keptFullScreen';
  // What the Fill button does.
  fillOutcome: Fill;
  // How many File Explorer windows are open.
  explorerWindows: number;
  // The Chrome installed, if any.
  installedChrome: string | undefined;
  // Whether Proton VPN is running, and whether it won't disconnect (so isn't quit).
  protonRunning: boolean;
  protonStuck: boolean;
  // Files that aren't there (any other is).
  missingFiles: string[];
  // What VLC says of itself.
  vlc: VlcState;
  // What play/pause says when the app in focus has nothing to play.
  playPauseNotice: string | undefined;
  // What a skip button says (VLC not answering).
  skipNotice: string | undefined;
  // The middle of the window in focus, in real pixels.
  focusedMiddle: { x: number; y: number } | undefined;
  // Whether the front app on the LG is full screen.
  lgFrontFullScreen: boolean;
  // The program in focus, for the app button.
  focusedProgram:
    | { name: string; exe: string; site?: 'crunchyroll' }
    | undefined;
  // Crunchyroll's dubs and subtitles (undefined: no player), and whether a
  // pick there works.
  crunchyroll: CrunchyrollTracks | undefined;
  crunchyrollPicks: boolean;
  // The folder the File Explorer window in focus shows, if one has focus.
  explorerFolder: string | undefined;
  // The files selected in the File Explorer window in focus; undefined
  // with none in focus.
  explorerSelection: string[] | undefined;
  // Whether a File Explorer window has focus outside a text box, so typing
  // goes to its search box first.
  explorerSearch: boolean;
  // Discord's voice state, and what its other actions say (a notice).
  discord: DiscordVoice;
  discordNotice: string | undefined;
  // Discord's call, as its local API gives it.
  discordCall: DiscordCall;
  // The streams in it, as Discord's window shows them, and what watching or
  // closing them says (a notice).
  discordStreams: DiscordStreams;
  discordStreamsNotice: string | undefined;
  // Chrome's graphics acceleration (undefined: no settings file), and
  // whether Chrome quits when asked (its processes then end).
  chromeGpu: boolean | undefined;
  chromeQuits: boolean;
  // How OneTab's button goes.
  oneTab: OneTabOutcome;
  // qBittorrent's torrents through its Web UI (undefined: it isn't
  // answering), whether it's installed, and whether it quits when asked
  // when asked through it (its processes then end).
  torrents: Torrent[] | undefined;
  qbittorrentInstalled: boolean;
  qbittorrentQuits: boolean;
  // Windows' media sessions; VLC's window title and what it says of its
  // file; Discord's voice panel (undefined: Discord isn't open).
  mediaSessions: MediaSession[];
  vlcTitle: string | undefined;
  vlcFile: string | 'paused' | undefined;
  discordPanel: DiscordInfo | undefined;
  // How many times the PC's status has been read.
  pcLooks: number;
  // The RAM and graphics card memory in use, as `memoryUse` gives it.
  memory: MemoryUse;
  // Whether reading the memory fails (as a broken nvidia-smi might make it).
  memoryFails: boolean;
  // The graphics card's memory each process holds, in MiB, by process id.
  gpuByProcess: Map<number, number>;
  // How busy the processor is, as `cpuPercent` gives it.
  cpuPercent: number | undefined;
}

/** One thing the fake Windows port was asked to do with the mouse or keys. */
export type FakeInput =
  | { click: 'left' | 'right'; x: number; y: number }
  | { text: string }
  | { explorerSearch: true }
  | { key: string; times: number }
  | { scroll: number; x: number; y: number }
  | { press: 'left'; x: number; y: number }
  | { move: true; x: number; y: number }
  | { release: 'left'; x: number; y: number }
  | { resolution: [number, number, number] }
  | { keys: KeyPress[] }
  | { playPause: true }
  | { skip: SkipName }
  | { park: true }
  | { appVolume: 'up' | 'down' | 'mute' }
  | { focusLgFront: true }
  | { desktop: true }
  | { closeExplorer: true }
  | { start: string; args?: string[] }
  | { proton: 'start' | 'quit' }
  | { play: string }
  | { playAll: string[] }
  | { vlcTrack: 'audio' | 'subtitles'; id: number }
  | { vlcButton: VlcButtonName }
  | { vlcForward: true }
  | { place: Quadrant; exe: string }
  | { explorer: string }
  | { explorerShow: string }
  | { discord: DiscordAction; channel?: string }
  | { discordApprove: true }
  | { showDiscordCall: true }
  | { discordStreams: DiscordStreamsAction; ids: string[] }
  | { quitChrome: string }
  | { oneTab: true }
  | { chromeGpu: boolean }
  | { torrents: 'stop' | 'start'; hashes: string[] }
  | { quitQbittorrent: true }
  | { fill: true };

// The fake PC as every test finds it. `Object.assign` below copies these
// fields onto `fake` before each test.
const freshFake = (): Fake => ({
  folder: '',
  hostFolder: '',
  caller: PHONE,
  address: '127.0.0.1',
  devices: [
    { ...PHONE, hostName: "Steven's S24+", os: 'android', online: true },
    { ...LAPTOP, hostName: 'laptop', os: 'windows', online: false },
  ],
  processes: [NOVELS_SERVER, ...ELSEWHERE],
  unreadable: false,
  starts: [],
  startFailure: undefined,
  windowed: new Map(),
  closeRequests: [],
  kills: [],
  unkillable: new Set(),
  afterKill: undefined,
  startWindowMs: 15_000,
  stopWaitMs: 50,
  checks: new Map(),
  openWindowMs: 15_000,
  iconRequests: [],
  threads: { ok: true, threads: [] },
  threadMessages: {},
  threadsMessaged: [],
  messaged: { ok: true },
  claude: undefined,
  claudeAsked: [],
  threadReads: [],
  settled: { ok: true },
  settles: [],
  picture: [],
  toViewer: undefined,
  // An LG of 5120 x 2160 to the right of a 2560-wide main monitor.
  lg: { x: 2560, y: 0, width: 5120, height: 2160 },
  input: [],
  clickMs: 0,
  programInFront: 'Discord',
  resolutionRefused: undefined,
  lgWhileViewing: false,
  viewerPingMs: undefined,
  micSwitches: [],
  micProblem: undefined,
  speech: [],
  speechHeard: '',
  speechProblem: undefined,
  hushes: [],
  programs: [CHROME, DISCORD],
  startOpens: 'window',
  moveOutcome: 'moved',
  fillOutcome: 'maximized',
  explorerWindows: 2,
  installedChrome: CHROME.exe,
  protonRunning: false,
  protonStuck: false,
  missingFiles: [],
  vlc: { state: 'noVlc' },
  playPauseNotice: undefined,
  skipNotice: undefined,
  focusedMiddle: undefined,
  lgFrontFullScreen: false,
  focusedProgram: { name: DISCORD.name, exe: DISCORD.exe },
  crunchyroll: undefined,
  crunchyrollPicks: true,
  explorerFolder: undefined,
  explorerSelection: undefined,
  explorerSearch: false,
  discord: { found: true, muted: false, deafened: false },
  discordNotice: undefined,
  discordCall: { state: 'notInVoice', channel: null, people: [] },
  discordStreams: { state: 'notInVoice', streams: [] },
  discordStreamsNotice: undefined,
  chromeGpu: true,
  chromeQuits: true,
  oneTab: 'sent',
  torrents: undefined,
  qbittorrentInstalled: true,
  qbittorrentQuits: true,
  mediaSessions: [],
  vlcTitle: undefined,
  vlcFile: undefined,
  discordPanel: undefined,
  pcLooks: 0,
  memory: {
    ramUsedMiB: 20_000,
    ramTotalMiB: 96_000,
    gpuUsedMiB: 3_000,
    gpuTotalMiB: 32_000,
  },
  memoryFails: false,
  gpuByProcess: new Map(),
  cpuPercent: 12,
});

/** Chrome and Discord, open in the fake PC unless a test says otherwise. */
export const CHROME: OpenProgramInfo = {
  exe: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  name: 'chrome',
  title: 'New Tab - Google Chrome',
};
export const DISCORD: OpenProgramInfo = {
  exe: 'C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0.9270\\Discord.exe',
  name: 'Discord',
  title: 'Discord | #general',
};
export const fake: Fake = freshFake();

let core: IrisCore;
let server: RunningServer;

// Each wait for Iris core's next look at the process list, and for its
// next read of T3 Code's threads.
let pollWaiters: (() => void)[] = [];
let threadWaiters: (() => void)[] = [];
let pcWaiters: (() => void)[] = [];

// Ends the given processes and those below them, as a program closing its
// window ends its own helpers: by each process's parent id as listed now.
const killTrees = (ids: readonly number[]) => {
  const ending = new Set(ids);
  let grown = true;
  while (grown) {
    grown = false;
    for (const each of fake.processes) {
      if (!ending.has(each.id) && ending.has(each.parentId)) {
        ending.add(each.id);
        grown = true;
      }
    }
  }
  fake.processes = fake.processes.filter((each) => !ending.has(each.id));
};

// The fake Windows port: whoever the test says is calling, whatever
// processes the test says are running, and starts, closes and kills it only
// records (closing and killing take the processes out of the list).
const windows: WindowsPort = {
  closeWindowsOf: async (ids) => {
    fake.closeRequests.push([...ids]);
    const asked = ids.filter((id) => fake.windowed.has(id));
    killTrees(asked.filter((id) => fake.windowed.get(id) === 'closes'));
    return asked.length;
  },
  // Ends just the given processes, each only if still listed with the same
  // creation time, as the real port does.
  forceKill: async (given) => {
    fake.kills.push(given.map(({ id }) => id));
    fake.processes = fake.processes.filter(
      (each) =>
        fake.unkillable.has(each.id) ||
        !given.some(
          ({ id, created }) => id === each.id && created === each.created,
        ),
    );
    const then = fake.afterKill;
    fake.afterKill = undefined;
    then?.();
  },
  // `??`: 1 (off) for a command the test didn't list; `has` tells a listed
  // null (hung) from one not listed.
  runCheck: async (command) =>
    fake.checks.has(command) ? fake.checks.get(command)! : 1,
  iconPng: async (file, index, size) => {
    fake.iconRequests.push({ file, index, size });
    return Buffer.from(`icon ${index} of ${file}`);
  },
  settleThread: async (t3Folder, threadId) => {
    fake.settles.push({ t3Folder, threadId });
    return fake.settled;
  },
  threadMessages: async (_t3Folder, threadId) => fake.threadMessages[threadId],
  messageThread: async (_t3Folder, thread, text) => {
    fake.threadsMessaged.push({
      threadId: thread.id,
      runId: thread.runId,
      text,
    });
    return fake.messaged;
  },
  askClaude: async (prompt) => {
    fake.claudeAsked.push(prompt);
    return fake.claude?.(prompt);
  },
  readThreads: async (t3Folder) => {
    fake.threadReads.push(t3Folder);
    const waiters = threadWaiters;
    threadWaiters = [];
    // Once the thread watch has taken the threads in and the full state
    // has been worked out again (a moment after they're handed over).
    setTimeout(() => waiters.forEach((waiter) => waiter()), 0);
    return typeof fake.threads === 'function' ? fake.threads() : fake.threads;
  },
  tailscaleAddress: async () => fake.address,
  whoIs: async () => fake.caller,
  tailnetDevices: async () => (fake.address ? fake.devices : undefined),
  startCommand: async (command, folder, logFile) => {
    if (fake.startFailure) {
      throw new Error(fake.startFailure);
    }
    let exit: Start['exit'] = () => {};
    const exited = new Promise<number | null>((resolve) => (exit = resolve));
    const id = nextId++;
    fake.starts.push({ command, folder, logFile, id, exit });
    return { id, exited };
  },
  lgBounds: () => fake.lg,
  memoryUse: async () => {
    if (fake.memoryFails) {
      throw new Error("The memory couldn't be read");
    }
    return fake.memory;
  },
  cpuPercent: () => fake.cpuPercent,
  gpuMemoryByProcess: async () => fake.gpuByProcess,
  // Recorded when it starts; done `clickMs` later.
  click: async (x, y, button) => {
    fake.input.push({ click: button, x, y });
    await new Promise((resolve) => setTimeout(resolve, fake.clickMs));
  },
  typeText: (text) => void fake.input.push({ text }),
  pressKey: (key, times) => void fake.input.push({ key, times }),
  sendKeys: (presses) => void fake.input.push({ keys: presses }),
  isKeyDown: () => false,
  appVolume: async (what) => {
    fake.input.push({ appVolume: what });
    return `chrome ${what}`;
  },
  playPause: async () => {
    fake.input.push({ playPause: true });
    return fake.playPauseNotice;
  },
  skip: async (skip) => {
    fake.input.push({ skip });
    return fake.skipNotice;
  },
  focusLgFront: async () => {
    fake.input.push({ focusLgFront: true });
    return true;
  },
  lgFrontIsFullScreen: () => fake.lgFrontFullScreen,
  showLgDesktop: () => void fake.input.push({ desktop: true }),
  closeExplorerWindows: () => {
    fake.input.push({ closeExplorer: true });
    return fake.explorerWindows;
  },
  scroll: (x, y, notches) => void fake.input.push({ scroll: notches, x, y }),
  pressLeft: async (x, y) => void fake.input.push({ press: 'left', x, y }),
  moveCursor: (x, y) => void fake.input.push({ move: true, x, y }),
  parkCursor: () => void fake.input.push({ park: true }),
  focusedWindowMiddle: () => fake.focusedMiddle,
  releaseLeft: (x, y) => void fake.input.push({ release: 'left', x, y }),
  programInFront: () => fake.programInFront,
  focusedProgram: () => fake.focusedProgram,
  crunchyroll: async (pick) => {
    if (pick && fake.crunchyroll && fake.crunchyrollPicks) {
      fake.crunchyroll = {
        ...fake.crunchyroll,
        [pick.kind]: fake.crunchyroll[pick.kind].map(({ name }) => ({
          name,
          playing: name === pick.name,
        })),
      };
    }
    return fake.crunchyroll;
  },
  explorerFolder: async () => fake.explorerFolder,
  openInExplorer: async (folder) => {
    fake.input.push({ explorer: folder });
    return true;
  },
  showInExplorer: async (file) => {
    fake.input.push({ explorerShow: file });
    return true;
  },
  folderExists: (folder) => !fake.missingFiles.includes(folder),
  explorerSelection: async () => fake.explorerSelection,
  toExplorerSearch: async () => {
    if (fake.explorerSearch) {
      fake.input.push({ explorerSearch: true });
    }
  },
  discordVoice: async () => fake.discord,
  hushDiscord: async () => false,
  unhushDiscord: async () => {},
  // Mute and Deafen toggle the fake's state; the rest answer its notice.
  discord: async (action, channel) => {
    fake.input.push({
      discord: action,
      ...(channel && { channel: channel.link }),
    });
    if (action === 'mute' || action === 'deafen') {
      const key = action === 'mute' ? 'muted' : 'deafened';
      fake.discord = { ...fake.discord, [key]: !fake.discord[key] };
      return { voice: fake.discord };
    }
    return { notice: fake.discordNotice };
  },
  // Discord's call: asking with `approve` is noted; a change is made to the
  // fake's call.
  discordCall: async (approve) => {
    if (approve) {
      fake.input.push({ discordApprove: true });
    }
    return fake.discordCall;
  },
  setDiscordPerson: async (id, change) => {
    fake.discordCall = {
      ...fake.discordCall,
      people: fake.discordCall.people.map((person) =>
        person.id === id
          ? {
              ...person,
              ...(change.volume !== undefined && { volume: change.volume }),
              ...(change.muted !== undefined && { muted: change.muted }),
            }
          : person,
      ),
    };
    return fake.discordCall;
  },
  // Discord's streams: what's asked is noted, and a change is made to the
  // fake's.
  discordStreams: async (show) => {
    if (show) {
      fake.input.push({ showDiscordCall: true });
    }
    return fake.discordStreams;
  },
  discordStreamsDo: async (action, ids) => {
    fake.input.push({ discordStreams: action, ids });
    fake.discordStreams = {
      ...fake.discordStreams,
      streams: fake.discordStreams.streams.map((stream) => ({
        ...stream,
        watching:
          action === 'watch'
            ? ids.includes(stream.id)
            : stream.watching && !ids.includes(stream.id),
      })),
    };
    return fake.discordStreamsNotice;
  },
  setDiscordStream: async (id, volume) => {
    fake.discordStreams = {
      ...fake.discordStreams,
      streams: fake.discordStreams.streams.map((stream) =>
        stream.id === id ? { ...stream, volume } : stream,
      ),
    };
  },
  chromeGpu: () => fake.chromeGpu,
  setChromeGpu: (on) => {
    fake.input.push({ chromeGpu: on });
    fake.chromeGpu = on;
    return true;
  },
  sendTabsToOneTab: async () => {
    fake.input.push({ oneTab: true });
    return fake.oneTab;
  },
  quitChrome: async (exe) => {
    fake.input.push({ quitChrome: exe });
    if (fake.chromeQuits) {
      fake.processes = fake.processes.filter(
        ({ path: running }) => running?.toLowerCase() !== exe.toLowerCase(),
      );
    }
    return true;
  },
  installedQbittorrent: () =>
    fake.qbittorrentInstalled ? QBITTORRENT_EXE : undefined,
  qbittorrentTorrents: async () => fake.torrents?.map((each) => ({ ...each })),
  // Stopping and starting change the fake torrents' states as qBittorrent's.
  qbittorrentDo: async (what, hashes) => {
    fake.input.push({ torrents: what, hashes });
    if (!fake.torrents) {
      return false;
    }
    for (const each of fake.torrents) {
      if (hashes.includes(each.hash)) {
        const finished = each.completedOn > 0;
        each.state =
          what === 'stop'
            ? finished
              ? 'stoppedUP'
              : 'stoppedDL'
            : finished
              ? 'uploading'
              : 'downloading';
      }
    }
    return true;
  },
  // Through its Web UI: only while it answers.
  quitQbittorrent: async () => {
    fake.input.push({ quitQbittorrent: true });
    if (!fake.torrents) {
      return false;
    }
    if (fake.qbittorrentQuits) {
      fake.processes = fake.processes.filter(
        ({ path: exe }) => exe !== QBITTORRENT_EXE,
      );
      fake.torrents = undefined;
    }
    return true;
  },
  openPrograms: () => fake.programs,
  hasWindow: (exe) =>
    fake.programs.some((program) => sameProgram(program.exe, exe)),
  installedChrome: () => fake.installedChrome,
  protonVpn: async () => ({ installed: true, running: fake.protonRunning }),
  startProtonVpn: async () => {
    fake.input.push({ proton: 'start' });
    fake.protonRunning = true;
  },
  quitProtonVpn: async () => {
    fake.input.push({ proton: 'quit' });
    if (fake.protonStuck) {
      return false;
    }
    fake.protonRunning = false;
    return true;
  },
  vlcTitle: () => fake.vlcTitle,
  vlcOpenFile: async () => fake.vlcFile,
  // The stall watcher isn't run by the test server (main.ts starts it).
  vlcPlayback: async () => undefined,
  reopenVlcAt: async () => false,
  mediaSessions: async () => fake.mediaSessions,
  discordPanel: async () => {
    fake.pcLooks++;
    const waiters = pcWaiters;
    pcWaiters = [];
    // Once the look's result is in the full state.
    setTimeout(() => waiters.forEach((waiter) => waiter()), 0);
    return fake.discordPanel;
  },
  playInVlc: async (file) => {
    fake.input.push({ play: file });
    return true;
  },
  fileExists: (file) => !fake.missingFiles.includes(file),
  vlcState: async () => fake.vlc,
  vlcTrack: async (kind, id) => {
    fake.input.push({ vlcTrack: kind, id });
    return fake.vlc;
  },
  vlcButton: async (button) => {
    fake.input.push({ vlcButton: button });
    if (button === 'volumeUp') {
      return { volume: 105 };
    }
    return button === 'nextVideo' ? fake.vlc : undefined;
  },
  bringVlcForward: async () => {
    fake.input.push({ vlcForward: true });
    return true;
  },
  playVideosInVlc: async (files) => {
    fake.input.push({ playAll: files });
    return true;
  },
  // Recorded; the program opens a window if the test says it will.
  startProgram: async (exe, args) => {
    fake.input.push(args ? { start: exe, args } : { start: exe });
    if (fake.startOpens === 'refused') {
      return false;
    }
    if (fake.startOpens === 'window') {
      fake.programs = [
        { exe, name: nameOf(exe), title: nameOf(exe) },
        ...fake.programs,
      ];
    }
    return true;
  },
  placeApp: async (exe, quadrant, keepFullScreen) => {
    fake.input.push({ place: quadrant, exe });
    return fake.moveOutcome === 'keptFullScreen' && !keepFullScreen
      ? 'moved'
      : fake.moveOutcome;
  },
  fillFocused: async () => {
    fake.input.push({ fill: true });
    return fake.fillOutcome === 'noWindow'
      ? { outcome: 'noWindow' }
      : { outcome: fake.fillOutcome, name: fake.programInFront };
  },
  // Takes the new size at once, unless the test says Windows refuses.
  setLgResolution: async (width, height, refreshRate) => {
    fake.input.push({ resolution: [width, height, refreshRate] });
    if (fake.resolutionRefused) {
      return fake.resolutionRefused;
    }
    if (fake.lg) {
      fake.lg = { ...fake.lg, width, height };
    }
    return undefined;
  },
  listProcesses: async () => {
    const waiters = pollWaiters;
    pollWaiters = [];
    // Once Iris core has had the list (a moment after it's handed over).
    setTimeout(() => waiters.forEach((waiter) => waiter()), 0);
    if (fake.unreadable) {
      throw new Error('PowerShell went away');
    }
    return fake.processes;
  },
};

// The fake picture sender: it only records, and keeps the way to the viewer
// so a test can send as the real sender would.
const picture: PictureSender = {
  start: (toViewer) => {
    fake.picture.push('start');
    fake.toViewer = toViewer;
  },
  fromViewer: (message) => fake.picture.push(message),
  stop: () => {
    fake.picture.push('stop');
    fake.toViewer = undefined;
  },
};

// Resolves once Iris core has looked at the process list `count` more times.
export const polls = async (count = 1) => {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => pollWaiters.push(resolve));
  }
};

// Resolves once the thread watch has read T3 Code's threads `count` more
// times (each read begun after this was called).
export const threadLooks = async (count = 1) => {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => threadWaiters.push(resolve));
  }
};

// Resolves once the PC's status has been read `count` more times (each
// read begun after this was called).
export const pcLooks = async (count = 1) => {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => pcWaiters.push(resolve));
  }
};

// How often Iris core looks at the fake process list, and the server at the
// fake Tailscale address: often, so tests are quick.
const POLL_MS = 5;

// Discord's hush for one server, which a dictation's end outlives by a
// moment: it keeps this test's own list, so it never adds to the next's.
const fakeHush = () => {
  const { hushes } = fake;
  return createDiscordHush(
    {
      hushDiscord: async () => {
        hushes.push('mute');
        return true;
      },
      unhushDiscord: async () => void hushes.push('unmute'),
    },
    10,
  );
};

// Starts the server on the fake Tailscale address (a free port, as tests
// run side by side), without waiting for it to listen.
const serverOnly = () =>
  startServer({
    core,
    windows,
    picture,
    port: 0,
    retryMs: POLL_MS,
    // A silent drag ends after this long (a minute in the real app).
    dragIdleMs: 200,
    // The cursor lingers this long after hover mode (5 s in the real app).
    parkDelayMs: 50,
    focusEveryMs: 20,
    // Iris's own switch of a 5K2K LG to 4K, only in the tests that ask.
    lgWhileViewing: fake.lgWhileViewing ? { putBackMs: 200 } : undefined,
    viewerPingMs: fake.viewerPingMs,
    phoneMic: {
      switchTo: async (on) => {
        fake.micSwitches.push(on);
        return fake.micProblem;
      },
    },
    // A started app has this long to open its window (20 s in the real app).
    appOptions: {
      startMs: 100,
      lookMs: 5,
      settleMs: 0,
      fullScreenMs: 200,
      chromeQuitMs: 100,
      qbittorrentQuitMs: 100,
    },
    // The test's own: none unless a test makes it.
    videosFolder: path.join(fake.folder, 'videos'),
    phoneLogFile: path.join(fake.folder, 'phone-log.txt'),
    hush: fakeHush(),
    dictationQuietMs: 100,
    speech: {
      warm: () => {},
      hear: async (pcm, words) => {
        fake.speech.push({ bytes: pcm.length, words });
        if (fake.speechProblem) {
          throw new Error(fake.speechProblem);
        }
        return fake.speechHeard;
      },
      close: () => {},
    },
  });

// Starts the server and resolves once it listens.
const startListening = async () => {
  server = serverOnly();
  await server.listening;
};
const startCore = () =>
  createIrisCore(fake.folder, windows, {
    pollMs: POLL_MS,
    startWindowMs: fake.startWindowMs,
    stopWaitMs: fake.stopWaitMs,
    openWindowMs: fake.openWindowMs,
    checkMs: POLL_MS,
    threadsMs: POLL_MS,
    pcStatusMs: POLL_MS,
    // In the test's own folder: none unless a test writes one.
    hermitPurpleFolder: path.join(fake.folder, 'Hermit Purple'),
    startingFolders: STARTING_FOLDERS,
    // In the test's own folder: none unless a test writes one.
    stackFile: path.join(fake.folder, 'stack.json'),
    stopAi: {
      settleMs: 0,
      lookMs: POLL_MS,
      idleLimitMs: 2000,
      threadWaitMs: 1000,
    },
  });

/** File Explorer's menu's folders until the user changes them, in tests. */
export const STARTING_FOLDERS = ['C:\\Users\\me\\Desktop', 'D:\\Torrents'];

// The project folders in the contract's full-state examples: a path no PC
// has, so nothing ever looks in a real folder unless a test says so.
export const PROJECT_FOLDERS = ['C:\\Iris-test\\projects'];

// Writes the settings file. It points at the test's own host config folder,
// with the examples' project folders, unless `settings` names others
// (`...settings` comes second, so wins).
export const writeSettings = (settings: object) =>
  fs.writeFileSync(
    path.join(fake.folder, 'settings.json'),
    JSON.stringify(
      {
        hostConfigFolder: fake.hostFolder,
        projectFolders: PROJECT_FOLDERS,
        ...settings,
      },
      null,
      2,
    ),
  );

// Registers the hooks that give each test a fresh PC app and fake PC. Call it
// once at the top of a test file.
export const useServerHarness = () => {
  beforeEach(async () => {
    const folder = dataFolder(
      path.join(os.homedir(), 'Documents'),
      process.env,
    );
    const hostFolder = path.join(folder, 'host-config');
    Object.assign(fake, { ...freshFake(), folder, hostFolder });
    prepareFolder(folder);
    fs.mkdirSync(hostFolder);
    writeHostFile('sunshine_state.json', HOST_FILES['sunshine_state.json']);
    writeHostFile('apps.json', HOST_FILES['apps.json']);
    fs.writeFileSync(path.join(folder, 'autopilot.on'), '');
    writeSettings({
      allowedPhone: PHONE,
      projects: PROJECTS,
      shortcuts: shortcutsIn(folder),
    });
    core = startCore();
    await startListening();
  });

  afterEach(async () => {
    // Puts back anything a test stood in for (`vi.spyOn`), e.g. the log.
    vi.restoreAllMocks();
    await server.close();
    core.close();
    for (const engine of engines.splice(0)) engine.close();
  });
};

// The made-up engines' web servers a test started, closed after it.
const engines: http.Server[] = [];

/**
 * A made-up AI engine's web server (as Basalt, llama.cpp or ComfyUI): it
 * answers each path with what `answers` has for it now, as JSON (a test
 * changes it as the engine's state changes), else 404. Resolves with its
 * address (`http://127.0.0.1:<port>`).
 */
export const fakeEngine = async (answers: Record<string, unknown>) => {
  const engine = http.createServer((request, response) => {
    const answer = answers[request.url ?? ''];
    response.writeHead(answer === undefined ? 404 : 200, {
      'content-type': 'application/json',
    });
    response.end(JSON.stringify(answer ?? {}));
  });
  engines.push(engine);
  await new Promise<void>((resolve) =>
    engine.listen(0, '127.0.0.1', () => resolve()),
  );
  return `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
};

// Quits and starts the PC app's core and server again, so a settings change
// is read straight away, without waiting on the file watch.
export const restart = async () => {
  await server.close();
  core.close();
  core = startCore();
  await startListening();
};

// Quits the server and starts it again with Tailscale down (`fake.address`
// undefined), so it waits; answers the new server, for its status.
export const restartWithoutTailscale = async () => {
  await server.close();
  fake.address = undefined;
  server = serverOnly();
  return server;
};

// The settings window's calls, made as the window makes them.
export const settingsWindow = (): SettingsWindowCalls =>
  settingsWindowCalls(core, windows, server);

// Resolves with the entries Iris can't use, the next time they change. The
// settings window hears of this through an event that main.ts sends from
// Iris core (not through a call), and no test can load main.ts (it imports
// Electron), so this listens to Iris core the way main.ts does.
export const nextUnusable = () =>
  new Promise<string[]>((resolve) => {
    const stop = core.onUnusableChange((entries) => {
      stop();
      resolve(entries);
    });
  });

export const url = (route: string) =>
  `http://127.0.0.1:${server.port()}${route}`;

// Opens a WebSocket at `route`. Resolves with the open socket, a way to wait
// for its next message and its close code once it's closed; or with the
// HTTP status if the upgrade is refused. With `origin`, it opens the way a
// web page's would: a browser adds an `Origin` header saying which page
// asked, and the phone app never sends one.
const openSocket = (route: string, origin?: string) =>
  new Promise<
    | {
        status: 'open';
        socket: WebSocket;
        next: () => Promise<unknown>;
        closed: Promise<number>;
      }
    | { status: number; body: unknown }
  >((resolve, reject) => {
    const socket = new WebSocket(
      `ws://127.0.0.1:${server.port()}${route}`,
      // `ws` leaves the header out when `origin` is undefined.
      { origin },
    );
    const closed = new Promise<number>((resolveClosed) =>
      socket.on('close', (code) => resolveClosed(code)),
    );
    const messages: unknown[] = [];
    const waiting: ((message: unknown) => void)[] = [];
    socket.on('message', (data) => {
      const message: unknown = JSON.parse(String(data));
      const waiter = waiting.shift();
      if (waiter) {
        waiter(message);
      } else {
        messages.push(message);
      }
    });
    const next = () =>
      new Promise<unknown>((resolveNext) => {
        if (messages.length > 0) {
          resolveNext(messages.shift());
        } else {
          waiting.push(resolveNext);
        }
      });
    socket.on('open', () => resolve({ status: 'open', socket, next, closed }));
    socket.on('unexpected-response', (_request, response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, body: JSON.parse(body) }),
      );
    });
    socket.on('error', reject);
  });

// The live WebSocket, as the phone app opens it; with `origin`, as a web
// page would.
export const openLive = (origin?: string) => openSocket('/live', origin);

// The picture's WebSocket, as the phone app opens it; with `origin`, as a
// web page would.
export const openPicture = (origin?: string) => openSocket('/picture', origin);

// Dictation's WebSocket, likewise.
export const openDictation = (origin?: string) =>
  openSocket('/dictate', origin);

// Resolves once the fake picture sender has recorded `count` things in all.
export const pictureRecords = async (count: number) => {
  for (let i = 0; i < 200 && fake.picture.length < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return fake.picture;
};

// Resolves once the fake Windows port has recorded `count` clicks and keys.
export const inputRecords = async (count: number) => {
  for (let i = 0; i < 200 && fake.input.length < count; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return fake.input;
};

// Sends a command, as the phone app does; resolves with the HTTP status and
// the answer.
export const send = async (command: unknown) => {
  const response = await fetch(url('/commands'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof command === 'string' ? command : JSON.stringify(command),
  });
  return { status: response.status, body: (await response.json()) as unknown };
};

// Every project's state (and failure, if any) once Iris core has looked at
// the process list again.
export const projectsAfterLook = async () => {
  await polls();
  const response = await fetch(url('/state'));
  const state = (await response.json()) as {
    projects: { name: string; state: string; failure?: string }[];
  };
  return state.projects;
};

// One project's state (and failure, if any) by name, after a new look.
export const projectNow = async (name: string) => {
  const { state, failure } = (await projectsAfterLook()).find(
    (project) => project.name === name,
  )!;
  return failure ? { state, failure } : { state };
};

// Resolves once the named project shows `state`, looking at most 200 times.
export const waitUntilShows = async (name: string, state: string) => {
  for (let i = 0; i < 200; i++) {
    if ((await projectNow(name)).state === state) return;
  }
  throw new Error(`${name} never became ${state}`);
};
