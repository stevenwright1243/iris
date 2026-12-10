// Runs before the dictation bar's page loads and is its only bridge to the
// main process, as picture-preload.ts is the picture sender's: what it
// exposes shows up in the page as `window.dictation`.
import { contextBridge, ipcRenderer } from 'electron';
import { DICTATION_CHANNELS, type DictationBridge } from './dictation-bridge';

const dictation: DictationBridge = {
  send: (message) => ipcRenderer.send(DICTATION_CHANNELS.fromPage, message),
  onMessage: (listener) => {
    ipcRenderer.on(DICTATION_CHANNELS.toPage, (_event, message) =>
      listener(message),
    );
  },
};
contextBridge.exposeInMainWorld('dictation', dictation);
