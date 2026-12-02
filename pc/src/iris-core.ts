// Iris core: the PC app's one deep module. It owns the settings and the
// project list, starts projects, works out each one's state (from the
// Windows port's process list, by the running rules, and from the starts it
// made: launches.ts), gives the full state, and tells its listeners whenever
// the full state changes. The server and (later) the settings window only
// call it; neither holds logic of its own. Later tickets add the other
// commands (stop, add, edit...).
import fs from 'node:fs';
import path from 'node:path';
import {
  ALREADY_RUNNING,
  PROTOCOL_VERSION,
  UNKNOWN_PROJECT,
  type ErrorMessage,
  type FullState,
} from './contract';
import { createLaunches, type Status } from './launches';
import {
  readSettings,
  rereadSettings,
  unusableProjects,
  type Settings,
} from './settings';
import type { ProcessInfo, WindowsPort } from './windows-port';

export interface IrisCore {
  /** The settings as last read. */
  settings(): Settings;
  /** Everything the phone app shows. */
  fullState(): FullState;
  /** Calls `listener` with each new full state; returns a way to stop. */
  onChange(listener: (state: FullState) => void): () => void;
  /**
   * Starts a project. Answers with the new full state, which every listener
   * has had by then, or with why not.
   */
  start(projectId: string): Promise<Answer>;
  /** Stops watching the settings file and the process list. */
  close(): void;
}

/** What a command answers: the new full state, or the error saying why not. */
export type Answer =
  | { ok: true; state: FullState }
  | { ok: false; error: ErrorMessage };

export interface IrisCoreOptions {
  /** How long between looks at the process list (tests make it short). */
  pollMs?: number;
  /** How long a start may take to be seen running (tests make it short). */
  startWindowMs?: number;
}

// How long to wait after the settings file changes before reading it, so
// an editor's several writes count as one change.
const SETTLE_MS = 100;

// How often to look at the process list: a project started or stopped on
// the PC shows on the phone within about this long. Each look costs about
// 135 ms of a PowerShell's time.
const POLL_MS = 2000;

// How long a start may take to be seen running, and how soon its command
// ending counts as the start failing.
const START_WINDOW_MS = 15_000;

// Where a project's output goes, in the data folder: `logs\<id>.log`, the
// latest run only. The id is the user's to edit, so anything but letters,
// digits, `-`, `_` and `.` becomes `_`, keeping the file in that folder; and
// a name Windows keeps for a device (`CON`, `NUL`, `COM1`...), which would
// write to the device instead, gets a `_` in front.
const logName = (projectId: string) => {
  const safe = projectId.replace(/[^\w.-]/g, '_');
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safe);
  return `logs\\${reserved ? `_${safe}` : safe}.log`;
};

const stateOf = (
  settings: Settings,
  statuses: ReadonlyMap<string, Status>,
): FullState => ({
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
      ...(statuses.get(id) ?? { state: 'stopped' }),
    })),
});

/**
 * Iris core over the data folder `folder` (already prepared), reading the
 * PC's processes through `windows`.
 */
export const createIrisCore = (
  folder: string,
  windows: WindowsPort,
  { pollMs = POLL_MS, startWindowMs = START_WINDOW_MS }: IrisCoreOptions = {},
): IrisCore => {
  let settings = readSettings(folder);
  // Until the first look, nothing counts as running.
  let processes: readonly ProcessInfo[] = [];
  const launches = createLaunches(startWindowMs, logName);
  const statuses = () =>
    launches.statuses(settings.projects, processes, Date.now());
  let state = stateOf(settings, statuses());
  const listeners = new Set<(state: FullState) => void>();

  // The one place that decides whether the full state is new: it is
  // worked out again from the settings, the processes and the starts made,
  // and the listeners hear of it only if it differs from the last. No
  // change, no push.
  const publish = () => {
    const next = stateOf(settings, statuses());
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      state = next;
      for (const listener of listeners) {
        listener(state);
      }
    }
  };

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

  // Re-reads the settings (e.g. after the user edits the file by hand). A
  // file caught mid-edit changes nothing: the last good settings stay until
  // it's whole.
  const reread = () => {
    const latest = rereadSettings(folder);
    if (!latest) {
      return;
    }
    settings = latest;
    logUnusableProjects();
    publish();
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

  // Looks at the process list now, then again `pollMs` after each look
  // ends (never two at once). A list that can't be read keeps the last
  // one; the failure is logged once until a look works again.
  let closed = false;
  let poll: NodeJS.Timeout | undefined;
  let failing = false;
  const look = async () => {
    try {
      const latest = await windows.listProcesses();
      if (closed) {
        return;
      }
      processes = latest;
      failing = false;
      publish();
    } catch (error) {
      if (!failing) {
        failing = true;
        console.error("Iris can't read the PC's process list:", error);
      }
    }
    if (!closed) {
      poll = setTimeout(look, pollMs);
    }
  };
  void look();

  return {
    settings: () => settings,
    fullState: () => state,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: async (projectId) => {
      const project = settings.projects.find(({ id }) => id === projectId);
      if (!project) {
        return { ok: false, error: UNKNOWN_PROJECT };
      }
      const now = state.projects.find(({ id }) => id === projectId)?.state;
      if (now === 'running' || now === 'starting') {
        return { ok: false, error: ALREADY_RUNNING };
      }
      // Starting from this moment, before anything else can ask, so a second
      // Start meanwhile is refused.
      launches.begin(projectId, Date.now());
      publish();
      try {
        const started = await windows.startCommand(
          project.command,
          project.folder,
          path.join(folder, logName(projectId)),
        );
        launches.rooted(projectId, started.id);
        // Judged at the next look at the process list. `void`: not waited
        // for here (it may be hours); `then` notes the end when it comes.
        void started.exited.then((code) =>
          launches.exited(projectId, started.id, code, Date.now()),
        );
      } catch (error) {
        launches.couldNotStart(
          projectId,
          error instanceof Error ? error.message : String(error),
        );
        publish();
      }
      return { ok: true, state };
    },
    close: () => {
      closed = true;
      clearTimeout(settle);
      clearTimeout(poll);
      watcher?.close();
    },
  };
};
