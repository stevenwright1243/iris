// The PC app's server: what the phone app talks to (Node's `http` plus the
// `ws` WebSocket library, in the main process). It owns its listening: it
// asks the Windows port for the PC's Tailscale address and listens only
// there (never on every address), waits and tries again while Tailscale is
// down or the port is taken, and listens afresh if the address goes away or
// changes. Its status (what the tray shows) says which of those it's in.
//
// Before anything else, every request and every WebSocket upgrade asks
// Tailscale (through the Windows port) which device is calling, and
// anything but the allowed phone gets a 403 and nothing more; open
// WebSockets from a device that's no longer the allowed phone are closed.
// The device check can't tell the phone app from a web page open on the
// same phone, so anything a web page sends is refused too (`fromWebPage`),
// and a command must say it's JSON (`saysJson`).
// The routes are in contract/README.md. It decides nothing about projects:
// it reads each command, hands it to Iris core, and sends back Iris core's
// answer (commands.ts). Nor about the picture: it passes messages between
// the one viewer on `/picture` and the picture sender (picture.ts), the
// viewer's clicks and keys to picture-input.ts, and its monitor switch to
// active-monitor.ts (starting the picture afresh on the active monitor).
//
// Programs on this PC (Mobile Novels' main process) have a listener of
// their own on loopback (127.0.0.1, the same port), from the start and
// whatever Tailscale does, which serves only the active monitor
// (`/pc/active-monitor`). A web page in a browser on the PC can call
// loopback too, so it refuses anything with an `Origin`, and a POST must say
// it's JSON, as above.
import http from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { commandIn, replyTo } from './commands';
import type {
  ActiveMonitor,
  ErrorMessage,
  LgMode,
  PcActiveMonitor,
  PcActiveMonitorSwitched,
  PictureFromPc,
} from './contract';
import {
  ACTIVE_MONITORS,
  BAD_REQUEST,
  LG_MODES,
  lgResolutionFailed,
  REFUSED,
} from './contract';
import { MAX_DICTATION_MESSAGE, takeDictation } from './dictation-socket';
import type { DiscordHush } from './discord-hush';
import type { IrisCore } from './iris-core';
import type { SpeechEngine } from './speech-engine';
import {
  isAppControl,
  isForSender,
  pictureMessageIn,
  type PictureSender,
} from './picture';
import { pictureInputs } from './picture-input';
import { createMonitorSwitch } from './active-monitor';
import { appControls, type AppControlsOptions } from './quadrant-apps';
import { watchFocusedApp } from './focused-app';
import { nameOf } from './app-windows';
import type { PhoneMic } from './phone-mic';
import { appendPhoneLog, phoneLogIn } from './phone-log';
import { videoLibrary } from './apps/vlc/video-library';
import { VLC } from './vlc';
import type { PixelRect, TailnetDevice, WindowsPort } from './windows-port';

/** Whether, and where, the server is listening; the tray shows it. */
export type ListenStatus =
  | { state: 'waitingForTailscale' }
  | { state: 'cantListen'; address: string; port: number; reason: string }
  | { state: 'listening'; address: string; port: number }
  | { state: 'phoneConnected'; address: string; port: number };

export interface RunningServer {
  /** Resolves with the port once the server first listens. */
  listening: Promise<number>;
  /**
   * Resolves with the port once it listens for programs on this PC, on
   * 127.0.0.1; rejects if it couldn't (the port taken), which is logged.
   */
  localListening: Promise<number>;
  /** The port it listens on now (the one given for 0), or undefined. */
  port(): number | undefined;
  status(): ListenStatus;
  /** Calls `listener` with each new status; returns a way to stop. */
  onStatus(listener: (status: ListenStatus) => void): () => void;
  close(): Promise<void>;
}

interface ServerOptions {
  core: IrisCore;
  windows: WindowsPort;
  /** What sends the picture to the viewer on `/picture`. */
  picture: PictureSender;
  /**
   * The port to listen on, on the Tailscale address and on 127.0.0.1; the
   * settings' port unless given (tests: 0, a free one for each).
   */
  port?: number;
  /** How long between looks at the Tailscale address (tests make it short). */
  retryMs?: number;
  /** How long a silent drag lasts before it's ended (tests make it short). */
  dragIdleMs?: number;
  /** How long the cursor lingers after hover mode (tests make it short). */
  parkDelayMs?: number;
  /**
   * Whether the LG is at 4K while there's a viewer and 5K2K otherwise, and
   * how long after the last viewer leaves it goes back (the real app does;
   * tests ask).
   */
  lgWhileViewing?: { putBackMs: number };
  /** How often the viewer is checked to be still there (tests make it short). */
  viewerPingMs?: number;
  /** How long a started app's window is waited for (tests make it short). */
  appOptions?: AppControlsOptions;
  /** The video library's folder (the user's torrents folder unless given). */
  videosFolder?: string;
  /** How often the app in focus is looked at (tests make it short). */
  focusEveryMs?: number;
  /**
   * Discord's devices for the phone's mic (phone-mic.ts); without it, the
   * viewer's `mic` is ignored.
   */
  phoneMic?: PhoneMic;
  /**
   * How long after the viewer leaves with the phone's mic on before it's
   * switched back (a minute unless given), so a dropped connection or a
   * quick return changes nothing.
   */
  micGraceMs?: number;
  /**
   * Where the phone's diagnostics go (`POST /phone-log`, phone-log.ts);
   * without it, they're read and dropped.
   */
  phoneLogFile?: string;
  /** Turns the phone's speech into text (`/dictate`); without it, there's no such address. */
  speech?: SpeechEngine;
  /** Hushes Discord while the phone dictates. */
  hush?: DiscordHush;
  /** How long a dictation may say nothing before Discord's unmuted (tests make it short). */
  dictationQuietMs?: number;
}

/**
 * How long after the last viewer leaves the LG goes back to 5K2K: long
 * enough that a quick look at another app on the phone (which closes the
 * picture) doesn't make the LG change twice.
 */
export const LG_PUT_BACK_MS = 60_000;

// How long between looks at the PC's Tailscale address, both while waiting
// for it and, once listening, to notice it going away. Each look runs
// `tailscale ip -4` (about 30 ms).
const RETRY_MS = 5000;

// How often the viewer is pinged, as the phone app pings the PC app (its
// PcTransport).
const VIEWER_PING_MS = 20_000;

// How long the phone's mic stays switched after the viewer leaves (the
// user's choice, 2026-12-15).
const MIC_GRACE_MS = 60_000;

const NOT_FOUND: ErrorMessage = {
  type: 'error',
  code: 'notFound',
  message: "The PC app doesn't know that address.",
};

// The HTTP status each error goes with.
const STATUS: Record<ErrorMessage['code'], number> = {
  refused: 403,
  notFound: 404,
  badRequest: 400,
  unknownProject: 404,
  alreadyRunning: 409,
  notRunning: 409,
  badCommand: 400,
  settingsBusy: 409,
  agentConflict: 409,
  agentUnavailable: 503,
  saveFailed: 500,
  unknownShortcut: 404,
  shortcutBusy: 409,
  // T3 Code refused (mostly: the thread is still going), or couldn't be asked.
  settleFailed: 409,
  // Sent only on `/picture`, never as HTTP answers.
  pictureFailed: 500,
  lgResolutionFailed: 500,
};

// The most a command's body may be: commands are tiny.
const MAX_BODY = 64 * 1024;

// A shortcut's icon: `/shortcuts/<id>/icon`, maybe with a `?v=<tag>`.
const ICON_ROUTE = /^\/shortcuts\/([^/?]+)\/icon(?:\?.*)?$/;

// Whether a web page sent this request or asked for this WebSocket. A
// browser adds an `Origin` header, naming the page, to every WebSocket a
// page opens and every POST it makes; the phone app never sends one. A page
// open on the phone (in its browser, or shown inside an app) calls from the
// phone's own address, so without this it could open `/picture` and click
// and type on the PC.
const fromWebPage = (request: http.IncomingMessage) =>
  request.headers.origin !== undefined;

// Whether a request says its body is JSON, as the phone app's commands do.
// A second lock on `/commands`, should a page's POST ever come without an
// `Origin`: a page can post plain text or a form to another address without
// the browser asking that address first, but not JSON.
const saysJson = (request: http.IncomingMessage) =>
  /^application\/json\b/i.test(request.headers['content-type'] ?? '');

// Reads a request's body as JSON; undefined if it isn't JSON or is too big.
const readJson = (request: http.IncomingMessage) =>
  new Promise<unknown>((resolve) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > MAX_BODY) {
        request.destroy();
        resolve(undefined);
      }
    });
    request.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch {
        resolve(undefined);
      }
    });
    request.on('error', () => resolve(undefined));
  });

// The monitor a program on this PC asks for in its body
// (`pc/set-active-monitor.json`); undefined for anything else.
const activeMonitorIn = (body: unknown) => {
  const asked = (body as { monitor?: unknown } | null)?.monitor;
  return ACTIVE_MONITORS.find((monitor) => monitor === asked);
};

const sendJson = (
  response: http.ServerResponse,
  status: number,
  body: object,
) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};

// The same 403 as `sendJson`, written by hand: an upgrade request has no
// response object, only the raw connection.
const refuseUpgrade = (socket: Duplex) => {
  const body = JSON.stringify(REFUSED);
  socket.end(
    'HTTP/1.1 403 Forbidden\r\n' +
      'Content-Type: application/json\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n\r\n' +
      body,
  );
};

// The close code for a WebSocket whose device is no longer let in: 1008,
// "policy violation".
const NO_LONGER_ALLOWED = 1008;

// The close code for a viewer a newer one has replaced (4000-4999 are free
// for apps to use). The phone app stays off on it rather than reconnecting:
// two viewers that both reconnect take turns forever (the picture trial).
const REPLACED = 4000;

// The most a picture message may be: an offer or answer is a few kB.
const MAX_PICTURE_MESSAGE = 64 * 1024;

/**
 * Starts the server: it listens as soon as Tailscale gives the PC an
 * address, and keeps trying until then.
 */
export const startServer = ({
  core,
  windows,
  picture,
  port: givenPort,
  retryMs = RETRY_MS,
  dragIdleMs,
  parkDelayMs,
  lgWhileViewing,
  viewerPingMs = VIEWER_PING_MS,
  appOptions,
  videosFolder,
  focusEveryMs,
  phoneMic,
  micGraceMs = MIC_GRACE_MS,
  phoneLogFile,
  speech,
  hush,
  dictationQuietMs,
}: ServerOptions): RunningServer => {
  // Whether Discord's devices are switched for the phone's mic. Switched
  // back when the server closes, a minute after the viewer goes (unless the
  // mic's turned on again by then), and when it starts, in case the PC app
  // ended with them switched.
  let micOn = false;
  let micOffTimer: NodeJS.Timeout | undefined;
  void phoneMic?.switchTo(false);
  const switchMic = async (on: boolean, client?: WebSocket) => {
    clearTimeout(micOffTimer);
    if (!phoneMic || on === micOn) {
      return;
    }
    micOn = on;
    const problem = await phoneMic.switchTo(on);
    if (problem && client && viewer === client) {
      toViewer({ type: 'notice', message: problem });
    }
  };
  // The caller at `address`, if it's the allowed phone. A lookup that fails
  // counts as no.
  const phoneAt = async (
    address: string | undefined,
  ): Promise<TailnetDevice | undefined> => {
    const phone = core.settings().allowedPhone;
    if (!phone || !address) {
      return undefined;
    }
    try {
      const caller = await windows.whoIs(address);
      return caller?.id === phone.id ? caller : undefined;
    } catch {
      return undefined;
    }
  };

  const server = http.createServer(async (request, response) => {
    if (
      fromWebPage(request) ||
      !(await phoneAt(request.socket.remoteAddress))
    ) {
      sendJson(response, 403, REFUSED);
    } else if (request.method === 'GET' && request.url === '/state') {
      sendJson(response, 200, core.fullState());
    } else if (request.method === 'GET' && ICON_ROUTE.test(request.url ?? '')) {
      // `!`: the route matched, so its id is there. The `?v=` the phone
      // app adds (the icon's tag) only makes each version its own address.
      const shortcutId = decodeURIComponent(ICON_ROUTE.exec(request.url!)![1]!);
      // The tag picks between a switch's two icons (off and on).
      const tag =
        new URL(request.url!, 'http://phone').searchParams.get('v') ??
        undefined;
      const png = await core.shortcutIcon(shortcutId, tag);
      if (png) {
        response.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': png.length,
        });
        response.end(png);
      } else {
        sendJson(response, 404, NOT_FOUND);
      }
    } else if (request.method === 'POST' && request.url === '/commands') {
      // A body that doesn't say it's JSON is read and thrown away, so the
      // connection is left clean for the next request.
      const body = await readJson(request);
      const command = saysJson(request) ? commandIn(body) : undefined;
      if (!command) {
        sendJson(response, STATUS.badRequest, BAD_REQUEST);
        return;
      }
      // The answer: the new full state (which has already gone to every
      // open WebSocket), the candidates for a scan, or why not.
      const reply = await replyTo(core, command);
      if (reply.ok) {
        sendJson(response, 200, reply.body);
      } else {
        sendJson(response, STATUS[reply.error.code], reply.error);
      }
    } else if (request.method === 'POST' && request.url === '/phone-log') {
      // The phone's diagnostics: written down, answered with nothing (204).
      // JSON only, as with commands.
      const body = await readJson(request);
      const lines = saysJson(request) ? phoneLogIn(body) : undefined;
      if (!lines) {
        sendJson(response, STATUS.badRequest, BAD_REQUEST);
        return;
      }
      if (phoneLogFile) {
        appendPhoneLog(phoneLogFile, lines);
      }
      response.writeHead(204);
      response.end();
    } else {
      sendJson(response, 404, NOT_FOUND);
    }
  });

  // Each open WebSocket, with the id of the device that opened it.
  const socketDevices = new Map<WebSocket, string>();

  // The status, and those told when it changes.
  let status: ListenStatus = { state: 'waitingForTailscale' };
  const statusListeners = new Set<(status: ListenStatus) => void>();
  const setStatus = (next: ListenStatus) => {
    if (JSON.stringify(next) === JSON.stringify(status)) {
      return;
    }
    status = next;
    for (const listener of statusListeners) {
      listener(status);
    }
  };

  // Where it listens now, if it does.
  let bound: { address: string; port: number } | undefined;
  // Sets the status to listening, or phone connected while the phone's
  // WebSocket is open.
  const updateListeningStatus = () => {
    if (bound) {
      setStatus({
        state: socketDevices.size > 0 ? 'phoneConnected' : 'listening',
        ...bound,
      });
    }
  };

  // Closes `client` unless `deviceId` is the allowed phone's. It counts as
  // gone at once; a device that doesn't answer the close is cut off after a
  // second.
  const closeUnlessPhone = (client: WebSocket, deviceId: string) => {
    if (deviceId === core.settings().allowedPhone?.id) {
      return;
    }
    client.close(NO_LONGER_ALLOWED, 'This device is no longer allowed.');
    socketDevices.delete(client);
    updateListeningStatus();
    // `unref`: this timer alone doesn't keep the app from quitting.
    setTimeout(() => client.terminate(), 1000).unref();
  };

  // Counts `client` among the phone's open WebSockets (for the status, and
  // to close it if the allowed phone changes) until it closes.
  const keepTrack = (client: WebSocket, deviceId: string) => {
    socketDevices.set(client, deviceId);
    client.on('close', () => {
      socketDevices.delete(client);
      updateListeningStatus();
    });
    updateListeningStatus();
  };

  // The viewer on `/picture` now, if any: only one at a time.
  let viewer: WebSocket | undefined;

  // Sends a message to the viewer now, if there is one.
  const toViewer = (message: PictureFromPc) => {
    if (viewer && viewer.readyState === viewer.OPEN) {
      viewer.send(JSON.stringify(message));
    }
  };
  // Tells the viewer the size of the monitor the picture shows now (the
  // active monitor), as `lg`: when it joins, and after a change.
  const tellShownSize = () => {
    const shown = monitorSwitch.shownBounds();
    if (shown) {
      toViewer({ type: 'lg', width: shown.width, height: shown.height });
    }
  };

  // Its clicks and keys, done on the PC in order, on the monitor shown.
  const input = pictureInputs(windows, {
    dragIdleMs,
    parkDelayMs,
    onModifiers: (states) => toViewer({ type: 'modifiers', ...states }),
    onNotice: (message) => toViewer({ type: 'notice', message }),
    // A closure: the monitor switch is made just below, with the queue made
    // here.
    shownBounds: () => monitorSwitch.shownBounds(),
  });
  // The active monitor (the phone's monitor switch), whose changes wait
  // their turn among the clicks and keys.
  const monitorSwitch = createMonitorSwitch({
    windows,
    core,
    inTurn: input.inTurn,
  });
  // Makes `monitor` the active monitor, for the picture's monitor switch,
  // the home grid's and programs on this PC alike: the viewer is told what
  // the switch said, then the LG is put at its size for viewing (5K2K while
  // the HP is active, else 4K), the active monitor shown (the picture
  // starts afresh, sending it) and the viewer told which it is, also after
  // a switch that couldn't be made. Resolves with the active monitor,
  // whether it changed, and why not (the last thing said) when it didn't.
  const switchMonitor = async (
    monitor: ActiveMonitor,
  ): Promise<PcActiveMonitorSwitched> => {
    const { changed, said } = await monitorSwitch.set(monitor);
    for (const message of said) {
      toViewer({ type: 'notice', message });
    }
    if (changed && viewer && mayChangeLg()) {
      const change = await input.setLgMode(viewingMode());
      if (typeof change === 'object') {
        toViewer(lgResolutionFailed(change.problem));
      }
    }
    if (changed && viewer) {
      tellShownSize();
      picture.stop();
      startPicture(viewer);
    }
    const active = monitorSwitch.active();
    toViewer({ type: 'activeMonitor', monitor: active });
    return changed
      ? { monitor: active, changed }
      : { monitor: active, changed, problem: said.at(-1) };
  };
  // The home grid's monitor switch (a built-in switch shortcut, the user's
  // ask, 2026-12-16) does just what the picture's does, the viewer told
  // too; when it can't, its tile says why.
  core.useMonitorSwitch(async (on) => {
    const switched = await switchMonitor(on ? 'hp' : 'lg');
    return switched.changed
      ? { ok: true }
      : {
          ok: false,
          text: switched.problem ?? 'The active monitor stayed as it was.',
        };
  });
  // Its controls for the LG's apps, whose moves wait their turn among them.
  const apps = appControls(
    {
      windows,
      inTurn: input.inTurn,
      core,
      toViewer,
      library: videoLibrary(videosFolder),
      shownBounds: monitorSwitch.shownBounds,
    },
    appOptions,
  );

  // The app in focus, for the phone's app button, once the viewer asks;
  // and the logos of the apps with menus, from their programs: one open
  // now or a quadrant's app (Chrome: else the one installed; VLC: else
  // where it installs; File Explorer: Windows').
  const programNamed = (name: string) =>
    windows
      .openPrograms()
      .find((each) => nameOf(each.exe).toLowerCase() === name)?.exe ??
    Object.values(core.quadrantApps()).find(
      (app) => app && nameOf(app.exe).toLowerCase() === name,
    )?.exe;
  const focusWatch = watchFocusedApp(
    windows,
    toViewer,
    () => ({
      chrome: programNamed('chrome') ?? windows.installedChrome(),
      discord: programNamed('discord'),
      explorer: path.win32.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'explorer.exe',
      ),
      vlc: programNamed('vlc') ?? VLC,
      qbittorrent:
        programNamed('qbittorrent') ?? windows.installedQbittorrent(),
    }),
    focusEveryMs,
  );

  // The zoom pad's resolution buttons. After the LG's resolution changes,
  // the picture starts afresh, captured at the new size (of the monitor it
  // shows: while the HP is active, the HP's, which hasn't changed).
  const changeLg = async (mode: LgMode) => {
    const change = await input.setLgMode(mode);
    if (typeof change === 'object') {
      toViewer(lgResolutionFailed(change.problem));
    } else if (change === 'changed' && viewer) {
      tellShownSize();
      picture.stop();
      startPicture(viewer);
    }
  };

  // While there's a viewer, a 5K2K LG goes to 4K (the user's choice,
  // 2026-12-03): 5K2K is too wide for NVIDIA's H.264 encoder and has to be
  // shrunk first, and the phone got only 15-30 frames a second of it,
  // against about 48 at 4K. The LG goes back to 5K2K once the picture has
  // been closed a while, or when the PC app quits; and at once while the HP
  // is the active monitor (`viewingMode` below), when the picture is the
  // HP's.
  //
  // That goes by the size the LG is at, not by whether Iris remembers
  // changing it: a PC app ended by force mid-view (as every restart ends
  // it) forgot, and the LG then stayed at 4K for good, since the next
  // viewer found it there (the user, 2026-12-11). So a 4K LG is put back
  // after every view, and once after the PC app starts. At other times a 4K
  // LG is the user's own doing (Windows' Display settings) and is left be.
  //
  // `putBackDue`: the LG is to be at 5K2K, and hasn't been seen there yet.
  let putBackDue = false;
  let putBackTimer: ReturnType<typeof setTimeout> | undefined;
  const is = (lg: PixelRect | undefined, mode: LgMode) =>
    lg?.width === LG_MODES[mode].width && lg.height === LG_MODES[mode].height;
  const putLgBack = async () => {
    if (viewer || closed) {
      return;
    }
    if (is(windows.lgBounds(), '4k')) {
      const change = await input.setLgMode('5k2k');
      if (typeof change === 'object') {
        console.log(`The LG didn't go back to 5K2K: ${change.problem}`);
      }
      // A viewer may have come meanwhile.
      if (viewer || closed) {
        return;
      }
    }
    putBackDue = !is(windows.lgBounds(), '5k2k');
    // Windows refused, or the LG is off: looked at again later.
    if (putBackDue) {
      putLgBackLater();
    }
  };
  const putLgBackLater = () => {
    if (!lgWhileViewing || viewer || closed) {
      return;
    }
    putBackDue = true;
    clearTimeout(putBackTimer);
    putBackTimer = setTimeout(() => void putLgBack(), lgWhileViewing.putBackMs);
  };

  // While the HP is the active monitor the LG stays at 5K2K while viewing
  // (the user's choice, 2026-12-15): the picture shows the HP, and the
  // switch to 4K broke the game the user was testing on the LG. Otherwise
  // it's at 4K.
  const viewingMode = (): LgMode =>
    monitorSwitch.active() === 'hp' ? '5k2k' : '4k';
  // Whether Iris may change the LG for a viewer: it does so only between
  // its two sizes, never from one the user chose.
  const mayChangeLg = () => {
    const lg = windows.lgBounds();
    return lgWhileViewing !== undefined && (is(lg, '5k2k') || is(lg, '4k'));
  };

  // Starts the picture for a viewer that has just joined, at 4K if the LG
  // is at 5K2K and Iris may change it, or back at 5K2K with the HP active (the
  // viewer hears the shown monitor's size once it's final, and why not if
  // Windows refused). An LG at 4K already is asked for too: it may be about
  // to go back, which that then follows.
  const startViewing = (client: WebSocket) => {
    clearTimeout(putBackTimer);
    if (!mayChangeLg()) {
      tellShownSize();
      tellActiveMonitor();
      startPicture(client);
      return;
    }
    void input.setLgMode(viewingMode()).then((change) => {
      if (viewer !== client) {
        // Gone before the LG changed, perhaps after it was last put back.
        putLgBackLater();
        return;
      }
      if (typeof change === 'object') {
        toViewer(lgResolutionFailed(change.problem));
      }
      tellShownSize();
      tellActiveMonitor();
      startPicture(client);
    });
  };

  // A viewer starts with the LG active, so it hears only when the HP is (it
  // outlasts a dropped phone and a PC app restart).
  const tellActiveMonitor = () => {
    if (monitorSwitch.active() === 'hp') {
      toViewer({ type: 'activeMonitor', monitor: 'hp' });
    }
  };

  // Starts the picture sender for `client`, which hears from it only while
  // it's the viewer, sending the monitor shown (the active monitor).
  const startPicture = (client: WebSocket) =>
    picture.start((message) => {
      if (viewer === client) {
        toViewer(message);
      }
    }, monitorSwitch.shownMonitor());

  // Takes `client` as the viewer, in place of any other, and starts the
  // picture sender for it. Messages pass between the two while it's the
  // viewer; once it isn't, nothing of its goes anywhere.
  const takeViewer = (client: WebSocket) => {
    viewer?.close(REPLACED, 'The picture was opened somewhere newer.');
    viewer = client;
    // A new viewer starts with every modifier off (one may have been left
    // locked), as Hermit Purple's page did on loading.
    input.releaseModifiers();
    // It asks for the app in focus itself, if it wants it.
    focusWatch.stop();
    client.on('message', (data) => {
      const message = pictureMessageIn(String(data));
      if (viewer !== client || !message) {
        return;
      }
      if (isForSender(message)) {
        picture.fromViewer(message);
      } else if (isAppControl(message)) {
        apps.take(message);
      } else if (message.type === 'lgResolution') {
        void changeLg(message.mode);
      } else if (message.type === 'watchFocusedApp') {
        focusWatch.start();
      } else if (message.type === 'mic') {
        void switchMic(message.on, client);
      } else if (message.type === 'setActiveMonitor') {
        void switchMonitor(message.monitor).catch((error: unknown) =>
          console.error('Switching the active monitor went wrong:', error),
        );
      } else {
        input.take(message);
      }
    });
    // A phone that drops off (out of signal, its battery dead) closes
    // nothing: one that doesn't answer a ping by the next is cut off, which
    // closes it here too.
    let answered = true;
    client.on('pong', () => (answered = true));
    const pings = setInterval(() => {
      if (!answered) {
        client.terminate();
        return;
      }
      answered = false;
      client.ping();
    }, viewerPingMs);
    client.on('close', () => {
      clearInterval(pings);
      if (viewer === client) {
        viewer = undefined;
        picture.stop();
        input.stop();
        focusWatch.stop();
        clearTimeout(micOffTimer);
        micOffTimer = setTimeout(() => void switchMic(false), micGraceMs);
        putLgBackLater();
      }
    });
    startViewing(client);
  };

  // `noServer`: each WebSocket server takes only the upgrades handed to it
  // below, after the phone check.
  const live = new WebSocketServer({ noServer: true });
  const pictureViewers = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PICTURE_MESSAGE,
  });
  const dictations = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_DICTATION_MESSAGE,
  });
  server.on('upgrade', async (request, socket, head) => {
    // Nothing else listens on the raw connection while Tailscale is asked,
    // and an error with no listener (the caller hanging up meanwhile) would
    // crash the PC app.
    socket.on('error', () => socket.destroy());
    // A web page's WebSocket is refused before Tailscale is asked anything.
    const phone = fromWebPage(request)
      ? undefined
      : await phoneAt(request.socket.remoteAddress);
    if (!phone) {
      refuseUpgrade(socket);
    } else if (request.url === '/live') {
      live.handleUpgrade(request, socket, head, (client) => {
        keepTrack(client, phone.id);
        client.send(JSON.stringify(core.fullState()));
        // While it's open, the PC's status (what's playing, Discord) is read.
        client.once('close', core.watchPc());
        // The phone may have been changed while Tailscale was asked.
        closeUnlessPhone(client, phone.id);
      });
    } else if (request.url === '/picture') {
      pictureViewers.handleUpgrade(request, socket, head, (client) => {
        keepTrack(client, phone.id);
        takeViewer(client);
        closeUnlessPhone(client, phone.id);
      });
    } else if (request.url === '/dictate' && speech) {
      dictations.handleUpgrade(request, socket, head, (client) => {
        keepTrack(client, phone.id);
        takeDictation(client, {
          speech,
          howToWrite: core.howToWrite,
          hush,
          quietMs: dictationQuietMs,
        });
        closeUnlessPhone(client, phone.id);
      });
    } else {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    }
  });

  // Every change goes to every open WebSocket.
  const stopSending = core.onChange((state) => {
    const message = JSON.stringify(state);
    for (const client of live.clients) {
      client.send(message);
    }
  });

  // When the allowed phone changes, WebSockets opened by any other device
  // are closed (each was checked only when it opened).
  const stopWatchingPhone = core.onPhoneChange(() => {
    for (const [client, deviceId] of socketDevices) {
      closeUnlessPhone(client, deviceId);
    }
  });

  // An error after listening (rare) is logged rather than crashing the app.
  server.on('error', (error) => console.error('Iris server error:', error));

  const listen = (on: http.Server, address: string, port: number) =>
    new Promise<number>((resolve, reject) => {
      on.once('error', reject);
      on.listen(port, address, () => {
        on.off('error', reject);
        const at = on.address();
        resolve(typeof at === 'object' && at ? at.port : port);
      });
    });

  // Stops listening, closing every open connection and WebSocket.
  const stopListening = async () => {
    bound = undefined;
    for (const client of [
      ...live.clients,
      ...pictureViewers.clients,
      ...dictations.clients,
    ]) {
      client.terminate();
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  let resolveListening: (port: number) => void = () => {};
  const listening = new Promise<number>(
    (resolve) => (resolveListening = resolve),
  );

  // The wait between looks, cut short when the server is closed.
  let closed = false;
  let pause: NodeJS.Timeout | undefined;
  let wake: () => void = () => {};
  const waitForNextLook = () =>
    new Promise<void>((resolve) => {
      wake = resolve;
      pause = setTimeout(resolve, retryMs);
    });

  // Looks at the Tailscale address every `retryMs`: listens on it once
  // there is one, and listens afresh if it goes away or changes.
  const watch = async () => {
    while (!closed) {
      const address = await windows.tailscaleAddress().catch(() => undefined);
      if (closed) {
        break;
      }
      if (bound && bound.address !== address) {
        console.log(`Iris stopped listening on ${bound.address}`);
        await stopListening();
      }
      if (!bound && !address) {
        setStatus({ state: 'waitingForTailscale' });
      } else if (!bound && address) {
        const port = givenPort ?? core.settings().port;
        try {
          bound = { address, port: await listen(server, address, port) };
          if (closed) {
            // Closed while it was starting to listen.
            await stopListening();
            break;
          }
          console.log(`Iris is listening on ${address}:${bound.port}`);
          updateListeningStatus();
          resolveListening(bound.port);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          setStatus({ state: 'cantListen', address, port, reason });
        }
      }
      await waitForNextLook();
    }
  };
  // `void`: runs for as long as the server does, so nothing waits for it.
  void watch();
  // Once it listens, not as it starts: a second PC app (an agent's trial)
  // can't listen while the user's does, so leaves the LG to it.
  void listening.then(putLgBackLater);

  // Programs on this PC: the active monitor, and nothing else, through the
  // same switch as the phone's (contract/README.md, "Routes for programs on
  // this PC").
  const local = http.createServer(async (request, response) => {
    if (fromWebPage(request)) {
      sendJson(response, 403, REFUSED);
    } else if (request.url !== '/pc/active-monitor') {
      sendJson(response, 404, NOT_FOUND);
    } else if (request.method === 'GET') {
      const answer: PcActiveMonitor = { monitor: monitorSwitch.active() };
      sendJson(response, 200, answer);
    } else if (request.method === 'POST') {
      // A body is read even when it's refused, so the connection is left
      // clean for the next request. One that doesn't say it's JSON is
      // refused, as a web page's form may send it without an `Origin`.
      const monitor = activeMonitorIn(await readJson(request));
      if (!saysJson(request)) {
        sendJson(response, 403, REFUSED);
      } else if (!monitor) {
        sendJson(response, STATUS.badRequest, BAD_REQUEST);
      } else {
        sendJson(response, 200, await switchMonitor(monitor));
      }
    } else {
      sendJson(response, 404, NOT_FOUND);
    }
  });
  // It listens from the start, whatever Tailscale does. When it can't (the
  // port taken, by the user's PC app while an agent's trial runs, say),
  // that's logged, and the phone's listener goes on regardless.
  const localPort = givenPort ?? core.settings().port;
  const localListening = listen(local, '127.0.0.1', localPort);
  void localListening.then(
    (port) => {
      if (closed) {
        // Closed while it was starting to listen.
        local.close();
        return;
      }
      local.on('error', (error) =>
        console.error('Iris server error (programs on this PC):', error),
      );
      console.log(
        `Iris is listening for programs on this PC on 127.0.0.1:${port}`,
      );
    },
    (error: unknown) =>
      console.error(
        `Iris can't listen for programs on this PC on 127.0.0.1:${localPort}:`,
        error,
      ),
  );

  return {
    listening,
    localListening,
    port: () => bound?.port,
    status: () => status,
    onStatus: (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    close: async () => {
      closed = true;
      core.useMonitorSwitch(undefined);
      clearTimeout(pause);
      wake();
      stopSending();
      stopWatchingPhone();
      if (viewer) {
        viewer = undefined;
        picture.stop();
        putBackDue = true;
      }
      input.stop();
      focusWatch.stop();
      void switchMic(false);
      // The LG back as the user had it, straight away: the PC app quitting
      // doesn't wait for this, but Windows changes the mode before its
      // first wait.
      clearTimeout(putBackTimer);
      if (lgWhileViewing && putBackDue && is(windows.lgBounds(), '4k')) {
        const { width, height, refreshRate } = LG_MODES['5k2k'];
        putBackDue = false;
        void windows.setLgResolution(width, height, refreshRate);
      }
      live.close();
      pictureViewers.close();
      dictations.close();
      local.closeAllConnections();
      // Called back at once, with an error, if it never listened.
      await new Promise<void>((resolve) => local.close(() => resolve()));
      if (bound) {
        await stopListening();
      }
    },
  };
};
