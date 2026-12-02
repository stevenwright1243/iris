// Runs before every test (vitest.config.mts's `setupFiles`): points
// IRIS_DATA_DIR at a fresh folder in the system's temp folder, and deletes it
// after the test. Whatever a test saves through `dataFolder` lands there,
// never in the user's real `Documents\Apps\Iris`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';

let folder: string | undefined;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-test-'));
  vi.stubEnv('IRIS_DATA_DIR', folder);
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (folder) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
