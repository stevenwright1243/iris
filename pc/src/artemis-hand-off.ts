// What Open Artemis needs, read from the host's config folder (Apollo's, which
// Vibepollo keeps): the host's id, the `uniqueid` in its state file, and the
// id of its Desktop entry in its apps file. Read only, never written.
//
// The state file also holds the host's secrets (its password hash, salt and
// the paired devices' certificates), so only `uniqueid` is taken from it, and
// no error about it carries its text: a JSON reader's error quotes the text it
// choked on.
import fs from 'node:fs';
import path from 'node:path';
import type { ArtemisHandOff } from './contract';

const STATE_FILE = 'sunshine_state.json';
const APPS_FILE = 'apps.json';

// Checks on a value read from a file. `value is ...`: where a check passes,
// TypeScript then treats the value as that type.
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

// A JSON file's contents, or undefined if it's missing, unreadable or not
// JSON. (A byte-order mark at the start, which some editors add, is dropped.
// `catch {` with no name: the error itself isn't needed, nor shown.)
const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch {
    return undefined;
  }
};

// The host's id, or undefined.
const hostId = (folder: string) => {
  const state = readJson(path.join(folder, STATE_FILE));
  const id =
    isObject(state) && isObject(state.root) ? state.root.uniqueid : undefined;
  return isText(id) ? id : undefined;
};

// The host's apps, or undefined if the file can't be read.
const apps = (folder: string) => {
  const saved = readJson(path.join(folder, APPS_FILE));
  return isObject(saved) && Array.isArray(saved.apps) ? saved.apps : undefined;
};

/** What Open Artemis needs, from the host config folder `folder`. */
export const readHandOff = (folder: string): ArtemisHandOff => {
  // `throwIfNoEntry: false`: a missing folder gives undefined rather than an
  // error, and `?.` then stops there instead of failing.
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    return {
      problem: `Iris can't find the host's config folder, ${folder}. Is Apollo (or Vibepollo) installed? Another folder can be set as hostConfigFolder in the PC app's settings.json.`,
    };
  }
  const hostUuid = hostId(folder);
  if (!hostUuid) {
    return {
      problem: `Iris can't read the host's id (${STATE_FILE} in ${folder}). Has the host run since it was installed?`,
    };
  }
  const entries = apps(folder);
  if (!entries) {
    return {
      problem: `Iris can't read the host's apps (${APPS_FILE} in ${folder}).`,
    };
  }
  // The entry named Desktop that has an id. (`as`: the check inside `find`
  // proves it has a text `uuid`, which TypeScript can't follow on its own.)
  const desktop = entries.find(
    (entry) =>
      isObject(entry) &&
      typeof entry.name === 'string' &&
      entry.name.trim().toLowerCase() === 'desktop' &&
      isText(entry.uuid),
  ) as { uuid: string } | undefined;
  if (!desktop) {
    return {
      problem: `The host has no Desktop app to open (${APPS_FILE} in ${folder}). Add one in the host's web page, under Applications.`,
    };
  }
  return { hostUuid, desktopUuid: desktop.uuid };
};
