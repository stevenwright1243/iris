// The settings window's bridge to the main process, as the page sees it:
// `window.iris`. Its calls are those in settings-window-calls.ts, each on
// an IPC channel of its own name (`ipcRenderer.invoke` in the page,
// `ipcMain.handle` in main); its events go from main to the page, each on
// a channel of its own name too. Only types and the two name lists live
// here, so the preload and the page can import it without pulling in any
// of the main process's code.
import type { FullState } from './contract';
import type { ListenStatus } from './server';
import type { AllowedPhone } from './settings';
import type { SettingsWindowCalls } from './settings-window-calls';

// A call as the page makes it: the same arguments, answered by a promise
// (everything over IPC is). `infer` names a part of the matched type;
// `Awaited` unwraps a promise, so a call that already answers one isn't
// answered by a promise of a promise.
type FromPage<F> = F extends (...args: infer A) => infer R
  ? (...args: A) => Promise<Awaited<R>>
  : never;

/** The events main sends the page; each takes a callback. */
export interface SettingsWindowEvents {
  /** The full state, each time it changes. */
  onState(listener: (state: FullState) => void): void;
  /** The server's status, each time it changes. */
  onStatus(listener: (status: ListenStatus) => void): void;
  /** The allowed phone, each time it changes. */
  onPhone(listener: (phone: AllowedPhone | null) => void): void;
  /** The saved entries Iris can't use, each time they change. */
  onUnusable(listener: (entries: string[]) => void): void;
}

/** `window.iris`: every call (`[K in keyof ...]`), plus the events. */
export type IrisBridge = {
  [K in keyof SettingsWindowCalls]: FromPage<SettingsWindowCalls[K]>;
} & SettingsWindowEvents;

// Every call and event by name. A `Record` over the names must list each
// one, and no other, so adding a call to settings-window-calls.ts fails the
// type check here until it's listed.
export const CALL_NAMES: Record<keyof SettingsWindowCalls, true> = {
  fullState: true,
  send: true,
  status: true,
  phone: true,
  unusableEntries: true,
  tailnetDevices: true,
  setPhone: true,
};
export const EVENT_NAMES: Record<keyof SettingsWindowEvents, true> = {
  onState: true,
  onStatus: true,
  onPhone: true,
  onUnusable: true,
};

// Tells TypeScript the page's `window` has `iris`.
declare global {
  interface Window {
    iris: IrisBridge;
  }
}
