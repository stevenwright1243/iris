// The starts Iris core has made (part of Iris core; no Windows calls): each
// project's latest start, remembered from the Start command until the
// project is seen stopped, and what that makes the project's state.
//
// A start counts the whole process tree it began (the third running rule):
// the `cmd.exe` the Windows port started, and everything below it, even
// after the `cmd.exe` itself ends (its children then have no parent left, so
// they're found by the parent id they still name). A started project is
// *starting* until something of it is seen running, and *failed* when its
// `cmd.exe` ends within the start window (with an exit code other than 0, or
// before anything of it was seen running), or when nothing of it is seen
// within that window.
import type { ProjectState } from './contract';
import { processesUnder, runningProjects } from './running-rules';
import type { ProcessInfo } from './windows-port';

/** A project's state, and why it failed when it did. */
export interface Status {
  state: ProjectState;
  failure?: string;
}

// The clocks of the process list and of the PC app can disagree by a moment.
const CLOCK_SLACK_MS = 2000;

// How long a process of a tree is remembered once it's gone, so what it
// started is still found by the parent id it names. A child shows within a
// look or two of starting, so a minute is plenty.
const MEMORY_MS = 60_000;

// A process seen in a start's tree: when it began, and when it was last seen.
interface Member {
  created: number;
  lastSeen: number;
}

// One start, as far as it's known.
interface Launch {
  // When Start was asked for (ms since 1970).
  startedAt: number;
  // The process id of the `cmd.exe` the Windows port started, once it has
  // said.
  root?: number;
  // Every process seen in the tree, by id, including the `cmd.exe`.
  members: Map<number, Member>;
  // When that `cmd.exe` ended, and its exit code.
  exit?: { code: number | null; at: number };
  // Whether anything of the project has been seen running since the start.
  seen: boolean;
  // Why the start didn't work: shown until the next start, or until the
  // project is seen running some other way.
  failure?: string;
  // Set when the user stops the project: its command ending, however soon,
  // is then the stop working, not the start failing.
  stopping?: boolean;
}

// The processes of a start's tree running now (in `processes`), by id; it
// remembers each one it sees in `launch.members`.
const treeOf = (
  launch: Launch,
  processes: readonly ProcessInfo[],
  now: number,
) => {
  const tree = new Set<number>();
  const { root, startedAt, exit, members } = launch;
  if (root === undefined) {
    return tree;
  }
  // Everything in the tree began after the start; a process id Windows has
  // given to something else since is told apart by its creation time.
  const isNew = (process: ProcessInfo) =>
    process.created >= startedAt - CLOCK_SLACK_MS;
  // Whether a process could be a child of `parentId`: a process of the tree
  // running now, or one that's gone (or the `cmd.exe`, not yet seen) if the
  // child began while it still ran. A child that began after belongs to
  // whatever has that id now.
  const couldBeChildOf = (parentId: number, created: number) => {
    if (tree.has(parentId)) {
      return true;
    }
    const member = members.get(parentId);
    const end =
      parentId === root
        ? Math.max(member?.lastSeen ?? 0, exit?.at ?? Infinity)
        : member?.lastSeen;
    return end !== undefined && created <= end + CLOCK_SLACK_MS;
  };
  // Looks through the list until nothing more joins: a child can come
  // before its parent in it.
  let grown = true;
  while (grown) {
    grown = false;
    for (const process of processes) {
      if (tree.has(process.id) || !isNew(process)) {
        continue;
      }
      const member = members.get(process.id);
      const belongs = member
        ? member.created === process.created
        : (process.id === root && !members.has(root)) ||
          couldBeChildOf(process.parentId, process.created);
      if (belongs) {
        tree.add(process.id);
        members.set(process.id, { created: process.created, lastSeen: now });
        grown = true;
      }
    }
  }
  // Gone long enough that nothing new can name them. The `cmd.exe` is kept:
  // forgotten, the next process given its id would pass for it.
  for (const [id, member] of members) {
    if (id !== root && now - member.lastSeen > MEMORY_MS) {
      members.delete(id);
    }
  }
  return tree;
};

export interface Launches {
  /** A start is asked for now; any earlier start of the project is forgotten. */
  begin(projectId: string, now: number): void;
  /** The Windows port started the command: `id` is its `cmd.exe`. */
  rooted(projectId: string, id: number): void;
  /** The command's `cmd.exe` ended now, with `code`. */
  exited(projectId: string, id: number, code: number | null, now: number): void;
  /** The command couldn't be started at all, for `reason`. */
  couldNotStart(projectId: string, reason: string): void;
  /** The user is stopping the project: its command ending isn't a failure. */
  stopping(projectId: string): void;
  /**
   * The processes that make up a project now: those the running rules match,
   * those of the tree its latest start began, and everything below them.
   */
  processesOf(
    project: { id: string; folder: string },
    processes: readonly ProcessInfo[],
    now: number,
  ): ProcessInfo[];
  /**
   * Each project's state, from what runs now (`processes`) and the starts
   * made; forgets the starts that are over.
   */
  statuses(
    projects: readonly { id: string; folder: string }[],
    processes: readonly ProcessInfo[],
    now: number,
  ): Map<string, Status>;
}

/**
 * The starts made, judged over `windowMs` (how long a start may take to be
 * seen, and how soon its command ending counts as failing). `logName` says
 * where a project's output went, for the failure messages.
 */
export const createLaunches = (
  windowMs: number,
  logName: (projectId: string) => string,
): Launches => {
  const launches = new Map<string, Launch>();

  return {
    begin: (projectId, now) => {
      launches.set(projectId, {
        startedAt: now,
        members: new Map(),
        seen: false,
      });
    },
    rooted: (projectId, id) => {
      const launch = launches.get(projectId);
      if (launch) {
        launch.root = id;
      }
    },
    exited: (projectId, id, code, now) => {
      const launch = launches.get(projectId);
      // Only the latest start's `cmd.exe` counts.
      if (launch?.root === id) {
        launch.exit = { code, at: now };
      }
    },
    couldNotStart: (projectId, reason) => {
      const launch = launches.get(projectId);
      if (launch) {
        launch.failure = reason;
      }
    },
    stopping: (projectId) => {
      const launch = launches.get(projectId);
      if (launch) {
        launch.stopping = true;
      }
    },
    processesOf: (project, processes, now) => {
      const launch = launches.get(project.id);
      const ids = new Set([
        ...processesUnder(project.folder, processes).map(({ id }) => id),
        ...(launch ? treeOf(launch, processes, now) : []),
      ]);
      // Then what's below them: each child began after its parent (an
      // older process naming that id as parent belonged to an earlier
      // owner of the id).
      const byId = new Map(processes.map((process) => [process.id, process]));
      let grown = true;
      while (grown) {
        grown = false;
        for (const process of processes) {
          const parent = byId.get(process.parentId);
          if (
            !ids.has(process.id) &&
            parent &&
            ids.has(parent.id) &&
            process.created >= parent.created
          ) {
            ids.add(process.id);
            grown = true;
          }
        }
      }
      return processes.filter(({ id }) => ids.has(id));
    },
    statuses: (projects, processes, now) => {
      const byRules = runningProjects(projects, processes);
      const statuses = new Map<string, Status>();
      for (const { id } of projects) {
        const launch = launches.get(id);
        if (!launch) {
          statuses.set(id, { state: byRules.has(id) ? 'running' : 'stopped' });
          continue;
        }
        const running =
          treeOf(launch, processes, now).size > 0 || byRules.has(id);
        const log = `What it printed is in ${logName(id)} in the PC app's data folder.`;
        if (running && (!launch.failure || byRules.has(id))) {
          launch.seen = true;
          launch.failure = undefined;
          statuses.set(id, { state: 'running' });
          continue;
        }
        const { exit, startedAt, seen } = launch;
        const exitedEarly =
          exit &&
          !launch.stopping &&
          exit.at - startedAt <= windowMs &&
          (exit.code !== 0 || !seen);
        if (!launch.failure && exitedEarly) {
          launch.failure =
            exit.code === null
              ? `It was ended straight away. ${log}`
              : `It stopped straight away (exit code ${exit.code}). ${log}`;
        } else if (!launch.failure && !seen && now - startedAt > windowMs) {
          launch.failure = `It wasn't seen running within ${Math.round(windowMs / 1000)} seconds. ${log}`;
        }
        if (launch.failure) {
          statuses.set(id, { state: 'failed', failure: launch.failure });
        } else if (!seen && !exit) {
          statuses.set(id, { state: 'starting' });
        } else {
          // It ran and has stopped: this start is over.
          launches.delete(id);
          statuses.set(id, { state: 'stopped' });
        }
      }
      // Starts of projects no longer in the list are forgotten.
      for (const id of launches.keys()) {
        if (!projects.some((project) => project.id === id)) {
          launches.delete(id);
        }
      }
      return statuses;
    },
  };
};
