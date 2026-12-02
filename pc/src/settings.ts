// What the PC app's settings hold, read from and saved to `settings.json` in
// the data folder (app-data.ts does the safe reading and writing). Later
// tickets add the spec's other settings (projects, project folders, the
// allowed phone, the port, start at sign-in), each read the same way, and
// each named in the data folder's ABOUT.md (in app-data.ts).
import path from 'node:path';
import { readSaved, saveChanges, type Saved } from './app-data';

export interface Settings {
  // The host's config folder, where the PC app reads what "Open Artemis"
  // needs. Vibepollo keeps Apollo's folder.
  hostConfigFolder: string;
}

// What a setting is when nothing (or nothing usable) has been saved.
export const DEFAULTS: Settings = {
  hostConfigFolder: 'C:\\Program Files\\Apollo\\config',
};

const settingsFile = (folder: string) => path.join(folder, 'settings.json');

// The settings this version knows, each read over its default on its own: a
// missing setting (one a newer version added) or one of the wrong kind gets
// its default, and the rest keep their saved values.
const known = (saved: Saved): Settings => ({
  hostConfigFolder:
    typeof saved.hostConfigFolder === 'string' && saved.hostConfigFolder !== ''
      ? saved.hostConfigFolder
      : DEFAULTS.hostConfigFolder,
});

/** The saved settings, or their defaults. */
export const readSettings = (folder: string): Settings =>
  known(readSaved(settingsFile(folder)));

/** Saves changes to the settings, keeping every other field in the file. */
export const saveSettings = (folder: string, changes: Partial<Settings>) =>
  saveChanges(settingsFile(folder), known, changes);
