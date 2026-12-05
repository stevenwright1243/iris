// The user's own shortcuts (tools/shortcuts/shortcuts.json, written by hand
// and copied into the PC app's settings.json) read the way the PC app reads
// them: an entry it can't use would only show as a line in its log, so a
// typo fails here instead.
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readSettings, unusableEntries } from './settings';

const SHORTCUTS = path.join(
  import.meta.dirname,
  '..',
  '..',
  'tools',
  'shortcuts',
  'shortcuts.json',
);

it('the user’s shortcuts are all usable', () => {
  const shortcuts = JSON.parse(fs.readFileSync(SHORTCUTS, 'utf8')) as unknown[];
  // The test's own data folder (test-data-folder.ts), never the real one.
  const folder = process.env.IRIS_DATA_DIR!;
  fs.writeFileSync(
    path.join(folder, 'settings.json'),
    JSON.stringify({ shortcuts }),
  );
  expect(unusableEntries(folder)).toEqual([]);
  // Each entry is one of the list's own shortcuts or a place for a stack
  // entry (`{ "stack": "<id>" }`).
  const { shortcuts: own, stackShortcuts } = readSettings(folder);
  expect(own.length + stackShortcuts.length).toBe(shortcuts.length);
});
