// The process list (part of Iris core): what's running on the PC, read from
// Windows every couple of seconds, and the one way Iris closes processes.
// Projects, shortcuts and the AI stack all tell what's running from it, and
// stop what they stop through it.
import { processesUnder } from './running-rules';
import type { ProcessInfo, WindowsPort } from './windows-port';

export interface ProcessListTimings {
  /** How often the list is read. */
  pollMs: number;
  /**
   * How long a stop waits for windows to close before ending what's left by
   * force, and after that for the ended processes to leave the list.
   */
  stopWaitMs: number;
}

export interface ProcessList {
  /** The list as last read; empty until the first read. */
  latest(): readonly ProcessInfo[];
  /**
   * Reads the list now, so a change shows without waiting for the next
   * regular read; resolves with what it read.
   */
  lookNow(): Promise<readonly ProcessInfo[]>;
  /** What runs under a folder pattern, by the latest list (the running rules). */
  under(folder: string): ProcessInfo[];
  /**
   * The stop sequence, for a project (once it shows stopping), an app
   * shortcut or an engine: lists the processes `pick` picks from a fresh
   * list, before anything ends (a parent ending loses the links to its
   * children); asks their windows to close and waits for them; then ends
   * what's left by force: the tops of its trees first, then anything that
   * survived or appeared meanwhile. A process is only ever ended if it's
   * still the one listed (same id and creation time), and never the PC app
   * itself or what started it. Resolves once they're gone, or couldn't be
   * ended (`name` says whose they are in the log); early if the list is
   * closed.
   */
  closeProcesses(
    name: string,
    pick: (list: readonly ProcessInfo[]) => ProcessInfo[],
  ): Promise<void>;
  /**
   * One step of that, for an app the user closes from the phone in two
   * presses (Close app, then Force close): the processes `pick` picks from
   * a fresh list either have their windows asked to close, or (`force`)
   * are ended at once, each only if it's still the one listed, and never
   * the PC app itself or what started it. Resolves with how many processes
   * it picked and, when asking, how many of them had a window to ask.
   * Rejects if the list can't be read.
   */
  closeOnce(
    pick: (list: readonly ProcessInfo[]) => ProcessInfo[],
    force: boolean,
  ): Promise<{ picked: number; asked: number }>;
  /** Stops reading. */
  close(): void;
}

// While a stop waits, how often it looks whether everything has gone.
const STOP_LOOK_MS = 200;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The PC app's own process and those above it (whatever started it), by id:
// never closed or ended by a stop, even if a project's folder names them
// (Iris itself added as a project, say). Each parent began before its child;
// one that didn't has an earlier owner's id, and the line ends there.
const ownLine = (processes: readonly ProcessInfo[]) => {
  const byId = new Map(processes.map((each) => [each.id, each]));
  const line = new Set<number>([process.pid]);
  let current = byId.get(process.pid);
  while (current) {
    const parent = byId.get(current.parentId);
    if (!parent || line.has(parent.id) || parent.created > current.created) {
      break;
    }
    line.add(parent.id);
    current = parent;
  }
  return line;
};

// Whether `process` (with its creation time) is still in `processes`: a
// process id Windows has since given to another program doesn't count.
// (`{ id, created }` pulls those two fields out of each listed process.)
const isAlive = (process: ProcessInfo, processes: readonly ProcessInfo[]) =>
  processes.some(
    ({ id, created }) => id === process.id && created === process.created,
  );

/**
 * Starts reading the process list through `windows`: now, then again
 * `pollMs` after each read ends (never two at once). `onRead` is called
 * after each of those regular reads. A list that can't be read keeps the
 * last one; the failure is logged once until a read works again.
 */
export const createProcessList = (
  windows: Pick<WindowsPort, 'listProcesses' | 'closeWindowsOf' | 'forceKill'>,
  { pollMs, stopWaitMs }: ProcessListTimings,
  onRead: () => void,
): ProcessList => {
  // Until the first read, nothing counts as running.
  let processes: readonly ProcessInfo[] = [];
  let closed = false;
  let poll: NodeJS.Timeout | undefined;
  let failing = false;

  // Reads the process list and keeps it as the latest, unless a list asked
  // for later has already come back: the regular read and a stop sequence
  // both read it, and an older list must never replace a newer one.
  let listsAskedFor = 0;
  let latestKept = 0;
  const readProcesses = async () => {
    const number = ++listsAskedFor;
    const list = await windows.listProcesses();
    if (number > latestKept && !closed) {
      latestKept = number;
      processes = list;
    }
    return list;
  };

  const look = async () => {
    try {
      await readProcesses();
      if (closed) {
        return;
      }
      failing = false;
      onRead();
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

  const closeProcesses: ProcessList['closeProcesses'] = async (name, pick) => {
    const processesOf = (list: readonly ProcessInfo[]) => {
      const own = ownLine(list);
      return pick(list).filter(({ id }) => !own.has(id));
    };
    try {
      let latest = await readProcesses();
      const listed = processesOf(latest);
      const asked = listed.length
        ? await windows.closeWindowsOf(listed.map(({ id }) => id))
        : 0;
      // No windows (a dev server): straight to force.
      const deadline = Date.now() + (asked > 0 ? stopWaitMs : 0);
      while (
        !closed &&
        Date.now() < deadline &&
        listed.some((process) => isAlive(process, latest))
      ) {
        await sleep(STOP_LOOK_MS);
        latest = await readProcesses();
      }
      const left = listed.filter((process) => isAlive(process, latest));
      if (!closed && left.length > 0) {
        // The tops: those whose parent isn't left too.
        const tops = left.filter(
          (process) => !left.some(({ id }) => id === process.parentId),
        );
        await windows.forceKill(tops);
        latest = await readProcesses();
        // What's below them, which may have outlived them; and anything of
        // the same that started meanwhile (a watcher restarting it).
        const survivors = new Map(
          [
            ...listed.filter((process) => isAlive(process, latest)),
            ...processesOf(latest),
          ].map((process) => [process.id, process]),
        );
        if (survivors.size > 0) {
          await windows.forceKill([...survivors.values()]);
        }
        // Ended processes take a moment to leave the list. `for (;;)`:
        // looks until one of the `break`s.
        const settled = Date.now() + stopWaitMs;
        for (;;) {
          latest = await readProcesses();
          if (
            closed ||
            processesOf(latest).length === 0 ||
            Date.now() >= settled
          ) {
            break;
          }
          await sleep(STOP_LOOK_MS);
        }
      }
    } catch (error) {
      console.error(`Iris couldn't stop ${name}:`, error);
    }
  };

  return {
    latest: () => processes,
    lookNow: readProcesses,
    under: (folder) => processesUnder(folder, processes),
    closeProcesses,
    closeOnce: async (pick, force) => {
      const list = await readProcesses();
      const own = ownLine(list);
      const picked = pick(list).filter(({ id }) => !own.has(id));
      if (picked.length === 0) {
        return { picked: 0, asked: 0 };
      }
      if (force) {
        // (`forceKill` checks each is still the one listed as it ends it.)
        await windows.forceKill(picked);
        await readProcesses();
        return { picked: picked.length, asked: 0 };
      }
      const asked = await windows.closeWindowsOf(picked.map(({ id }) => id));
      return { picked: picked.length, asked };
    },
    close: () => {
      closed = true;
      clearTimeout(poll);
    },
  };
};
