// Iris core: the PC app's one deep module. It owns the settings and the
// project list, gives the full state, and tells its listeners whenever the
// full state changes. The server and (later) the settings window only call
// it; neither holds logic of its own. Later tickets add projects' running
// state and the commands (start, stop, add, edit...), and the Windows port
// it will need for them.
import fs from 'node:fs';
import { PROTOCOL_VERSION, type FullState } from './contract';
import {
  readSettings,
  rereadSettings,
  unusableProjects,
  type Settings,
} from './settings';

export interface IrisCore {
  /** The settings as last read. */
  settings(): Settings;
  /** Everything the phone app shows. */
  fullState(): FullState;
  /** Calls `listener` with each new full state; returns a way to stop. */
  onChange(listener: (state: FullState) => void): () => void;
  /** Stops watching the settings file. */
  close(): void;
}

// How long to wait after the settings file changes before reading it, so
// an editor's several writes count as one change.
const SETTLE_MS = 100;

const stateOf = (settings: Settings): FullState => ({
  type: 'fullState',
  protocolVersion: PROTOCOL_VERSION,
  projects: settings.projects
    .toSorted((a, b) => a.order - b.order)
    .map(({ id, name, folder, command, order }) => ({
      id,
      name,
      folder,
      command,
      order,
    })),
});

/** Iris core over the data folder `folder` (already prepared). */
export const createIrisCore = (folder: string): IrisCore => {
  let settings = readSettings(folder);
  let state = stateOf(settings);
  const listeners = new Set<(state: FullState) => void>();

  // Says in the PC app's log which saved projects can't be used and why
  // (they stay in the file, and aren't shown), once each time that changes.
  let logged = '';
  const logUnusableProjects = () => {
    const unusable = unusableProjects(folder);
    if (unusable.join('\n') !== logged) {
      logged = unusable.join('\n');
      for (const line of unusable) {
        console.warn(`settings.json: ${line}`);
      }
    }
  };
  logUnusableProjects();

  // Re-reads the settings (e.g. after the user edits the file by hand) and
  // tells the listeners if the full state changed. A file caught mid-edit
  // changes nothing: the last good settings stay until it's whole.
  const reread = () => {
    const latest = rereadSettings(folder);
    if (!latest) {
      return;
    }
    settings = latest;
    logUnusableProjects();
    const next = stateOf(settings);
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      state = next;
      for (const listener of listeners) {
        listener(state);
      }
    }
  };

  // Watches the folder rather than the file: saves replace the file (a
  // rename), which a watch on the file itself would lose track of.
  // If the folder can't be watched (it couldn't be made), edits are read
  // at the next start instead.
  let settle: NodeJS.Timeout | undefined;
  let watcher: fs.FSWatcher | undefined;
  try {
    watcher = fs.watch(folder, (_event, name) => {
      if (name === 'settings.json') {
        clearTimeout(settle);
        settle = setTimeout(reread, SETTLE_MS);
      }
    });
  } catch (error) {
    console.error(`Iris can't watch ${folder} for changes:`, error);
  }

  return {
    settings: () => settings,
    fullState: () => state,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => {
      clearTimeout(settle);
      watcher?.close();
    },
  };
};
