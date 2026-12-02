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
// isn't the project running.
const isUnder = (candidate: string, folder: string) =>
  candidate.startsWith(`${folder}\\`);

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
