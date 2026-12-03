// Runs before the picture sender's page loads (a hidden window; see
// picture-sender.ts) and is its only bridge to the main process: what it
// exposes shows up in the page as `window.picture`. The page hands main
// what goes to the viewer, and hears what the viewer and main say; it
// never gets Electron's event objects.
import { contextBridge, ipcRenderer } from 'electron';
import { PICTURE_CHANNELS, type PictureBridge } from './picture-bridge';

const picture: PictureBridge = {
  send: (message) => ipcRenderer.send(PICTURE_CHANNELS.fromPage, message),
  onMessage: (listener) => {
    ipcRenderer.on(PICTURE_CHANNELS.toPage, (_event, message) =>
      listener(message),
    );
  },
};
contextBridge.exposeInMainWorld('picture', picture);
