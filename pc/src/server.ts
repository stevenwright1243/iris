// The PC app's server: what the phone app talks to (Node's `http` plus the
// `ws` WebSocket library, in the main process). Before anything else, every
// request and every WebSocket upgrade asks Tailscale (through the Windows
// port) which device is calling, and anything but the allowed phone gets a
// 403 and nothing more. The routes are in contract/README.md. It decides
// nothing about projects: it reads each command, hands it to Iris core, and
// sends back Iris core's answer.
import http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { Command, ErrorMessage } from './contract';
import { BAD_REQUEST, REFUSED } from './contract';
import type { Answer, IrisCore } from './iris-core';
import type { WindowsPort } from './windows-port';

export interface RunningServer {
  /** The port it listens on (the one asked for, or the one given for 0). */
  port: number;
  close(): Promise<void>;
}

interface ServerOptions {
  core: IrisCore;
  windows: WindowsPort;
  /** The address to listen on: the PC's Tailscale address, never all. */
  host: string;
  port: number;
}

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
  saveFailed: 500,
};

// The most a command's body may be: commands are tiny.
const MAX_BODY = 64 * 1024;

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

// The command in a request's body, or undefined if it isn't one this
// version knows.
const commandIn = (body: unknown): Command | undefined => {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const { type, projectId, projectIds, name, folder, command } = body as Record<
    string,
    unknown
  >;
  // `value is string`: where this check passes, TypeScript treats the value
  // as text.
  const isText = (value: unknown): value is string => typeof value === 'string';
  if (
    (type === 'start' || type === 'stop' || type === 'removeProject') &&
    isText(projectId)
  ) {
    return { type, projectId };
  }
  if (type === 'scan') {
    return { type };
  }
  if (
    type === 'addProject' &&
    isText(folder) &&
    isText(command) &&
    (name === undefined || isText(name))
  ) {
    return { type, name, folder, command };
  }
  if (
    (type === 'addProjectFolder' || type === 'removeProjectFolder') &&
    isText(folder)
  ) {
    return { type, folder };
  }
  if (
    type === 'editProject' &&
    isText(projectId) &&
    isText(command) &&
    (name === undefined || isText(name))
  ) {
    return { type, projectId, name, command };
  }
  if (
    type === 'reorderProjects' &&
    Array.isArray(projectIds) &&
    projectIds.every(isText)
  ) {
    return { type, projectIds };
  }
  return undefined;
};

// What to send back: the body of a 200 (a full state, or the candidates for
// a scan), or the error.
type Reply = { ok: true; body: object } | { ok: false; error: ErrorMessage };

// Hands a command to Iris core and turns its answer into the reply.
const replyTo = async (core: IrisCore, command: Command): Promise<Reply> => {
  // Iris core's answer to a command that changes the state.
  const fromAnswer = (answer: Answer): Reply =>
    answer.ok ? { ok: true, body: answer.state } : answer;
  switch (command.type) {
    case 'start':
      return fromAnswer(await core.start(command.projectId));
    case 'stop':
      return fromAnswer(await core.stop(command.projectId));
    case 'scan':
      return { ok: true, body: core.scan() };
    case 'addProject':
      return fromAnswer(core.addProject(command));
    case 'addProjectFolder':
      return fromAnswer(core.addProjectFolder(command.folder));
    case 'removeProjectFolder':
      return fromAnswer(core.removeProjectFolder(command.folder));
    case 'editProject':
      return fromAnswer(core.editProject(command));
    case 'reorderProjects':
      return fromAnswer(core.reorderProjects(command.projectIds));
    case 'removeProject':
      return fromAnswer(core.removeProject(command.projectId));
  }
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

/** Starts the server; resolves once it's listening. */
export const startServer = async ({
  core,
  windows,
  host,
  port,
}: ServerOptions): Promise<RunningServer> => {
  // Whether the caller at `address` is the allowed phone. A lookup that
  // fails counts as no.
  const isPhone = async (address: string | undefined) => {
    const phone = core.settings().allowedPhone;
    if (!phone || !address) {
      return false;
    }
    try {
      return (await windows.whoIs(address))?.id === phone.id;
    } catch {
      return false;
    }
  };

  const server = http.createServer(async (request, response) => {
    if (!(await isPhone(request.socket.remoteAddress))) {
      sendJson(response, 403, REFUSED);
    } else if (request.method === 'GET' && request.url === '/state') {
      sendJson(response, 200, core.fullState());
    } else if (request.method === 'POST' && request.url === '/commands') {
      const command = commandIn(await readJson(request));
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
    } else {
      sendJson(response, 404, NOT_FOUND);
    }
  });

  // `noServer`: the WebSocket server takes only the upgrades handed to it
  // below, after the phone check.
  const live = new WebSocketServer({ noServer: true });
  server.on('upgrade', async (request, socket, head) => {
    // Nothing else listens on the raw connection while Tailscale is asked,
    // and an error with no listener (the caller hanging up meanwhile) would
    // crash the PC app.
    socket.on('error', () => socket.destroy());
    if (!(await isPhone(request.socket.remoteAddress))) {
      refuseUpgrade(socket);
    } else if (request.url !== '/live') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    } else {
      live.handleUpgrade(request, socket, head, (client) => {
        client.send(JSON.stringify(core.fullState()));
      });
    }
  });

  // Every change goes to every open WebSocket.
  const stopListening = core.onChange((state) => {
    const message = JSON.stringify(state);
    for (const client of live.clients) {
      client.send(message);
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();

  return {
    port: typeof address === 'object' && address ? address.port : port,
    close: async () => {
      stopListening();
      for (const client of live.clients) {
        client.terminate();
      }
      live.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
};
