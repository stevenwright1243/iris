// The project finder: offers every folder one level down in each project
// folder as a project to add, with the commands it can find there to choose
// from: a package.json's scripts, then launcher files (start-comfyui.bat,
// start-basalt.ps1). A folder with none is still offered, and the user types
// its command. Hidden folders (a name starting with `.` or `$`) are left out.
// Only reads; a folder or file it can't read is skipped (or offered with no
// commands), never an error.
import fs from 'node:fs';
import path from 'node:path';
import type { Candidate } from './contract';

// A launcher: a batch or PowerShell file whose name starts with one of these
// words, any case (`RUN_Launcher.bat`, `start-basalt.ps1`; not
// `stop-basalt.ps1`). `i`: ignore case.
const LAUNCHER = /^(start|run|launch|serve).*\.(bat|cmd|ps1)$/i;

// The command that runs a launcher, from its own folder: a batch file by its
// name, a PowerShell file through PowerShell (which won't run a .ps1 named on
// its own). A name with spaces is quoted.
const launcherCommand = (file: string) => {
  const name = file.includes(' ') ? `"${file}"` : file;
  return file.toLowerCase().endsWith('.ps1')
    ? `powershell -NoProfile -File ${name}`
    : name;
};

// The launchers just inside `folder` as commands: those starting with
// "start" first, then the rest, each group by name. None if it can't be read.
const launchersIn = (folder: string): string[] => {
  try {
    const starts = (file: string) => /^start/i.test(file);
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isFile() && LAUNCHER.test(entry.name))
      .map((entry) => entry.name)
      .sort(
        (a, b) => Number(starts(b)) - Number(starts(a)) || a.localeCompare(b),
      )
      .map(launcherCommand);
  } catch {
    return [];
  }
};

// The scripts in a package.json, as commands: `npm start` first (npm's own
// shorthand), then `npm run <script>` for each other, in the file's order.
// None when there's no such file or it can't be read.
const commandsIn = (packageFile: string): string[] => {
  try {
    const { scripts } = JSON.parse(
      fs.readFileSync(packageFile, 'utf8').replace(/^﻿/, ''),
    ) as { scripts?: unknown };
    if (typeof scripts !== 'object' || scripts === null) {
      return [];
    }
    const names = Object.keys(scripts);
    return [
      ...(names.includes('start') ? ['npm start'] : []),
      ...names
        .filter((name) => name !== 'start')
        .map((name) => `npm run ${name}`),
    ];
  } catch {
    return [];
  }
};

/**
 * The commands found in `folder`: its package.json's scripts, then its
 * launchers. None if there are none, or it can't be read.
 */
export const commandsFor = (folder: string): string[] => [
  ...commandsIn(path.join(folder, 'package.json')),
  ...launchersIn(folder),
];

/**
 * The folders just inside `folder`, by name, leaving out hidden ones (a
 * name starting with `.` or `$`). Throws if it can't be read.
 */
export const readFolders = (folder: string): string[] =>
  fs
    .readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[.$]/.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

// The same, but none if it can't be read.
const foldersIn = (folder: string) => {
  try {
    return readFolders(folder);
  } catch {
    return [];
  }
};

/**
 * What the project finder offers from `projectFolders`, each marked if
 * `isAdded` says it's a project already, and if `isHidden` says the user hid
 * it. (`flatMap`: each project folder gives a list, and the lists are joined
 * into one.)
 */
export const findCandidates = (
  projectFolders: readonly string[],
  isAdded: (folder: string) => boolean,
  isHidden: (folder: string) => boolean,
): Candidate[] =>
  projectFolders.flatMap((projectFolder) =>
    foldersIn(projectFolder)
      .map((name) => path.join(projectFolder, name))
      .map((folder) => ({
        folder,
        name: path.basename(folder),
        commands: commandsFor(folder),
        added: isAdded(folder),
        hidden: isHidden(folder),
      })),
  );
