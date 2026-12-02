// The server's status in words, as the tray's tooltip and the settings
// window both say it. No Electron or Node here, so the page can use it.
import type { ListenStatus } from './server';

/** Whether the phone can reach Iris now (listening, connected or not). */
export const isReachable = (status: ListenStatus) =>
  status.state === 'listening' || status.state === 'phoneConnected';

export const statusText = (status: ListenStatus) => {
  switch (status.state) {
    case 'waitingForTailscale':
      return 'Waiting for Tailscale';
    case 'cantListen':
      return `Can't listen on port ${status.port} (trying again): ${status.reason}`;
    case 'listening':
      return `Listening on ${status.address}:${status.port}`;
    case 'phoneConnected':
      return 'Phone connected';
  }
};
