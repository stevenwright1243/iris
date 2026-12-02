// The PC app's server: what the phone app talks to (Node's `http` plus the
// `ws` WebSocket library, in the main process). Before anything else, every
// request and every WebSocket upgrade asks Tailscale (through the Windows
// port) which device is calling, and anything but the allowed phone gets a
// 403 and nothing more. The routes are in contract/README.md.
import http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { ErrorMessage } from './contract';
import { REFUSED } from './contract';
import type { IrisCore } from './iris-core';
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
