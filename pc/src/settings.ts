// What the PC app's settings hold, read from and saved to `settings.json` in
// the data folder (app-data.ts does the safe reading and writing). Later
// tickets add the spec's other settings (project folders, start at sign-in),
// each read the same way, and each named in the data folder's ABOUT.md (in
// app-data.ts).
import path from 'node:path';
import {
  readSaved,
  readSavedIfWhole,
  saveChanges,
  type Saved,
} from './app-data';

/** One of the user's projects: a folder and the command that starts it. */
export interface Project {
  /** Made when the project is added; renaming it keeps it the same project. */
  id: string;
  name: string;
  folder: string;
  command: string;
  /** Where it comes in the list, lowest first. */
  order: number;
}

/** The one device let in: the user's phone, as Tailscale names it. */
export interface AllowedPhone {
  /** Tailscale's stable device id. */
  id: string;
  name: string;
}

export interface Settings {
  // The host's config folder, where the PC app reads what "Open Artemis"
  // needs. Vibepollo keeps Apollo's folder.
  hostConfigFolder: string;
  // The projects, in no particular order in the file (`order` sorts them).
  projects: Project[];
  // The phone; until one is set, every device is refused.
  allowedPhone: AllowedPhone | null;
  // The port the PC app listens on, on the PC's Tailscale address.
  port: number;
}

// What a setting is when nothing (or nothing usable) has been saved.
export const DEFAULTS: Settings = {
  hostConfigFolder: 'C:\\Program Files\\Apollo\\config',
  projects: [],
  allowedPhone: null,
  port: 4870,
};

const settingsFile = (folder: string) => path.join(folder, 'settings.json');

const isObject = (value: unknown): value is Saved =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

// A project this version can use, or undefined. `order` falls back to its
// place in the file.
const readProject = (saved: unknown, index: number): Project | undefined => {
  if (
    !isObject(saved) ||
    !isText(saved.id) ||
    !isText(saved.name) ||
    !isText(saved.folder) ||
    !isText(saved.command)
  ) {
    return undefined;
  }
  return {
    id: saved.id,
    name: saved.name,
    folder: saved.folder,
    command: saved.command,
    order: Number.isFinite(saved.order) ? (saved.order as number) : index,
  };
};

// The settings this version knows, each read over its default on its own: a
// missing setting (one a newer version added) or one of the wrong kind gets
// its default, and the rest keep their saved values. One broken project
// costs only that project.
const known = (saved: Saved): Settings => ({
  hostConfigFolder: isText(saved.hostConfigFolder)
    ? saved.hostConfigFolder
    : DEFAULTS.hostConfigFolder,
  projects: Array.isArray(saved.projects)
    ? saved.projects.map(readProject).filter((project) => project !== undefined)
    : DEFAULTS.projects,
  allowedPhone:
    isObject(saved.allowedPhone) &&
    isText(saved.allowedPhone.id) &&
    typeof saved.allowedPhone.name === 'string'
      ? { id: saved.allowedPhone.id, name: saved.allowedPhone.name }
      : DEFAULTS.allowedPhone,
  port:
    Number.isInteger(saved.port) &&
    (saved.port as number) > 0 &&
    (saved.port as number) < 65536
      ? (saved.port as number)
      : DEFAULTS.port,
});

// What a save writes back of the known settings. Not the project list
// unless it's being changed: the file's own list keeps projects this version
// can't use, and the fields of each project it doesn't know.
const knownToWrite = (saved: Saved): Partial<Settings> => {
  const settings: Partial<Settings> = known(saved);
  delete settings.projects;
  return settings;
};

/** The saved settings, or their defaults. */
export const readSettings = (folder: string): Settings =>
  known(readSaved(settingsFile(folder)));

/**
 * The saved settings, or undefined while the file is missing or half
 * written (mid-edit), which is then left alone. For reading the file again
 * after a change. (`a ? b : c` reads "if a, then b, else c".)
 */
export const rereadSettings = (folder: string): Settings | undefined => {
  const saved = readSavedIfWhole(settingsFile(folder));
  return saved ? known(saved) : undefined;
};

/** Saves changes to the settings, keeping every other field in the file. */
export const saveSettings = (folder: string, changes: Partial<Settings>) =>
  saveChanges(settingsFile(folder), knownToWrite, changes);
