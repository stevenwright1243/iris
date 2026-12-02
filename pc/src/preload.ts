// Runs before the settings window's page loads and is the only bridge
// between the page and the main process: what it exposes (with
// `contextBridge`) shows up in the page as `window.iris` (bridge.ts). Each
// call invokes main on the channel of its own name; each event hands the
// callback just what main sent, never Electron's event object.
// See: https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts
import { contextBridge, ipcRenderer } from 'electron';
import { CALL_NAMES, EVENT_NAMES } from './bridge';

const iris: Record<string, unknown> = {};
for (const name of Object.keys(CALL_NAMES)) {
  iris[name] = (...args: unknown[]) => ipcRenderer.invoke(name, ...args);
}
for (const name of Object.keys(EVENT_NAMES)) {
  iris[name] = (listener: (payload: unknown) => void) => {
    ipcRenderer.on(name, (_event, payload: unknown) => listener(payload));
  };
}
// Built name by name above from bridge.ts's lists, so it is the
// `IrisBridge` the page's `window.iris` is typed as.
contextBridge.exposeInMainWorld('iris', iris);
