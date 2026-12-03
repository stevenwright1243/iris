// The running rules (part of Iris core; pure, no Windows calls): which
// projects are running, given every process on the PC. A project is running
// when a process's program is under its folder (an Electron app's
// `<folder>\node_modules\electron\dist\electron.exe`), or when one of a
// process's command-line arguments is a path under its folder (the script
// npm's shims hand to node, e.g. `<folder>\node_modules\.bin\..\vite\bin\vite.js`).
// Ticket 06 adds the third rule: a process tree the PC app started itself.
import path from 'node:path';
import type { ProcessInfo } from './windows-port';

// A path in one spelling, so two ways of writing the same path compare
// equal: quotes dropped, `/` turned into `\`, doubled backslashes and `..`
// folded away (`path.win32.normalize`), no `\` at the end, and lower case
// (Windows' paths ignore case). Undefined when it isn't a full path with a
// drive letter (`npm`, `start`, `--port`), which can't be under any folder.
const spelled = (text: string): string | undefined => {
  const unquoted = text.replace(/["']/g, '');
  if (!/^[a-z]:[\\/]/i.test(unquoted)) {
    return undefined;
  }
  return path.win32.normalize(unquoted).replace(/\\+$/, '').toLowerCase();
};

// A command line's arguments, split the way Windows splits them, closely
// enough for paths: at spaces outside double quotes. An argument written as
// `--name=value` counts its value too.
const argumentsOf = (commandLine: string): string[] => {
  const parts = commandLine.match(/(?:"[^"]*"?|[^\s"])+/g) ?? [];
  return parts.flatMap((part) => {
    const equals = part.indexOf('=');
    return equals > 0 ? [part, part.slice(equals + 1)] : [part];
  });
};

// Whether `candidate` is inside `folder` (both spelled), not the folder
// itself: an editor opened on the folder (`Code.exe C:\AI\mobile-novels`)
// isn't the project running. A `*` in the folder (which no real folder name
// has) stands for any part of one folder's name, so a shortcut can name an
// app whose folder changes with each version
// (`C:\Program Files\WindowsApps\Claude_*_x64__pzs8sxrjxfjjc`).
const isUnder = (candidate: string, folder: string) => {
  if (!folder.includes('*')) {
    return candidate.startsWith(`${folder}\\`);
  }
  // Every character as itself, except `*`: anything but a `\`.
  const pattern = folder
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^\\\\]*');
  return new RegExp(`^${pattern}\\\\`).test(candidate);
};

// The paths a process names (its program, and its arguments that are full
// paths), spelled the one way. (The `filter` drops what isn't a path, and
// TypeScript then knows every entry is text.)
const pathsOf = (process: ProcessInfo) =>
  [process.path ?? '', ...argumentsOf(process.commandLine ?? '')]
    .map(spelled)
    .filter((spelling) => spelling !== undefined);

/** The processes that belong to `folder` by these rules. */
export const processesUnder = (
  folder: string,
  processes: readonly ProcessInfo[],
): ProcessInfo[] => {
  const spelledFolder = spelled(folder);
  if (!spelledFolder) {
    return [];
  }
  return processes.filter((process) =>
    pathsOf(process).some((candidate) => isUnder(candidate, spelledFolder)),
  );
};

/**
 * The processes with the given ids, and everything below them: each child
 * began after its parent (an older process naming that id as parent
 * belonged to an earlier owner of the id).
 */
export const withWhatsBelow = (
  given: Iterable<number>,
  processes: readonly ProcessInfo[],
): ProcessInfo[] => {
  const ids = new Set(given);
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
};

/** The ids of the projects that are running. */
export const runningProjects = (
  projects: readonly { id: string; folder: string }[],
  processes: readonly ProcessInfo[],
): Set<string> => {
  // Every path each process names, worked out once for all the projects.
  // (`flatMap` joins each process's list into one.)
  const paths = processes.flatMap(pathsOf);
  const running = new Set<string>();
  for (const project of projects) {
    const folder = spelled(project.folder);
    if (folder && paths.some((candidate) => isUnder(candidate, folder))) {
      running.add(project.id);
    }
  }
  return running;
};
