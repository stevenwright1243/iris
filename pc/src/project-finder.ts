// The project finder: looks one level down in each project folder for
// folders with a package.json, and offers each as a project to add, with its
// scripts as the commands to choose from. Only reads; a folder or file it
// can't read is skipped (or offered with no commands), never an error.
import fs from 'node:fs';
import path from 'node:path';
import type { Candidate } from './contract';

// The scripts in a package.json, as commands: `npm start` first (npm's own
// shorthand), then `npm run <script>` for each other, in the file's order.
// None when the file can't be read.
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

// The folders just inside `folder`, by name; none if it can't be read.
const foldersIn = (folder: string) => {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
};

/**
 * What the project finder offers from `projectFolders`, each marked if
 * `isAdded` says it's a project already. (`flatMap`: each project folder
 * gives a list, and the lists are joined into one.)
 */
export const findCandidates = (
  projectFolders: readonly string[],
  isAdded: (folder: string) => boolean,
): Candidate[] =>
  projectFolders.flatMap((projectFolder) =>
    foldersIn(projectFolder)
      .map((name) => path.join(projectFolder, name))
      .filter((folder) => fs.existsSync(path.join(folder, 'package.json')))
      .map((folder) => ({
        folder,
        name: path.basename(folder),
        commands: commandsIn(path.join(folder, 'package.json')),
        added: isAdded(folder),
      })),
  );
