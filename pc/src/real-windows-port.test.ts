// Seam 2: the real Windows port on this PC. The tailnet lookups need
// Tailscale running, so they skip where it isn't (GitHub's runners). They
// only read from Tailscale. The process tests need Windows; the dummy
// project lives in a temporary folder deleted after.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dataFolder, prepareFolder } from './app-data';
import { createIrisCore, type IrisCore } from './iris-core';
import { realWindowsPort } from './real-windows-port';

const windows = realWindowsPort();
const address = await windows.tailscaleAddress();

afterAll(() => windows.close());

describe.skipIf(address === undefined)(
  'the real port’s tailnet lookups',
  () => {
    it('give the PC’s Tailscale address, and say who owns it', async () => {
      expect(address).toMatch(/^100\.\d+\.\d+\.\d+$/);
      const device = await windows.whoIs(address!);
      expect(device?.id).toMatch(/^n\w+CNTRL$/);
      expect(device?.name).not.toBe('');
    });

    it('know nobody at an address outside the tailnet', async () => {
      expect(await windows.whoIs('127.0.0.1')).toBeUndefined();
    });
  },
);

// Resolves once `check` is true, looking every 100 ms; fails after
// `timeoutMs`.
// A new PowerShell's first answer can take up to a minute on a fresh
// Windows (GitHub's runners), so the time limits here allow for it.
const until = async (check: () => boolean, timeoutMs = 75_000) => {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

describe.runIf(process.platform === 'win32')(
  'the real port’s process list',
  () => {
    it('has this test’s own process, its parent, program and start time', async () => {
      const processes = await windows.listProcesses();
      const me = processes.find((each) => each.id === process.pid);
      expect(me?.parentId).toBe(process.ppid);
      expect(me?.path?.toLowerCase()).toBe(process.execPath.toLowerCase());
      expect(me?.commandLine).toContain('node');
      // Started before now, and not before this test run began.
      expect(me?.created).toBeLessThanOrEqual(Date.now());
      expect(me?.created).toBeGreaterThan(Date.now() - 10 * 60_000);
    }, 90_000);

    it('keeps answering after its PowerShell dies', async () => {
      const before = await windows.listProcesses();
      // The port's PowerShell: the one this test's process started. Killed
      // from outside, as a crash would end it; nothing else can make it die.
      const shell = before.find(
        (each) =>
          each.parentId === process.pid &&
          /powershell\.exe$/i.test(each.path ?? ''),
      );
      expect(shell).toBeDefined();
      process.kill(shell!.id);
      await until(() => {
        try {
          process.kill(shell!.id, 0);
          return false;
        } catch {
          return true;
        }
      });
      const after = await windows.listProcesses();
      expect(after.some((each) => each.id === process.pid)).toBe(true);
    }, 90_000);
  },
);

describe.runIf(process.platform === 'win32')(
  'a dummy project, through the real port',
  () => {
    let project: string;
    // The script's name, different in each test, so its processes can be
    // found by command line and ended after.
    let scriptName: string;
    let dummy: ChildProcess | undefined;
    let core: IrisCore | undefined;
    let folder: string;

    // Iris core over a fresh data folder holding one project: `command` run
    // in `projectFolder`.
    const coreWith = (command: string, projectFolder = project) => {
      // A fresh temporary folder: test-data-folder.ts points IRIS_DATA_DIR
      // there, so the Documents path given here is never used.
      folder = dataFolder(path.join(os.homedir(), 'Documents'), process.env);
      prepareFolder(folder);
      fs.writeFileSync(
        path.join(folder, 'settings.json'),
        JSON.stringify({
          projects: [
            {
              id: 'p-dummy',
              name: 'dummy',
              folder: projectFolder,
              command,
              order: 0,
            },
          ],
        }),
      );
      core = createIrisCore(folder, windows, { pollMs: 200 });
      return core;
    };
    const dummyState = () => core!.fullState().projects[0];

    beforeEach(() => {
      // A tiny project: a Node script that says it started, then keeps
      // running.
      project = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-dummy-project-'));
      scriptName = `keep-running-${path.basename(project)}.js`;
      fs.writeFileSync(
        path.join(project, scriptName),
        "console.log('dummy started');\nsetInterval(() => {}, 1000);\n",
      );
    });

    afterEach(async () => {
      core?.close();
      dummy?.kill();
      // Whatever a start left running: its cmd.exe and node name the script.
      for (const each of await windows.listProcesses()) {
        if (each.commandLine?.includes(scriptName)) {
          try {
            process.kill(each.id);
          } catch {
            // Already gone.
          }
        }
      }
      // Retried for a moment: a process just killed may still hold the
      // folder as its working folder.
      fs.rmSync(project, {
        recursive: true,
        force: true,
        maxRetries: 20,
        retryDelay: 100,
      });
    });

    it('started by hand, shows as running, then as stopped once it’s killed', async () => {
      coreWith(`node ${scriptName}`);
      await until(() => dummyState()?.state === 'stopped');

      // Started "by hand", as a terminal would: not through Iris.
      dummy = spawn(process.execPath, [path.join(project, scriptName)], {
        stdio: 'ignore',
      });
      await until(() => dummyState()?.state === 'running');

      dummy.kill();
      await until(() => dummyState()?.state === 'stopped');
    }, 180_000);

    it('started by Iris, shows as running, with what it printed in its log', async () => {
      // Named relative to its folder: only the started tree can find it.
      coreWith(`node ${scriptName}`);
      const answer = await core!.start('p-dummy');
      expect(answer.ok).toBe(true);
      await until(() => dummyState()?.state === 'running');
      const log = path.join(folder, 'logs', 'p-dummy.log');
      await until(
        () =>
          fs.existsSync(log) &&
          fs.readFileSync(log, 'utf8').includes('dummy started'),
      );
    }, 180_000);

    it('fails with the exit code when its command fails straight away', async () => {
      // Quotes inside the command reach node as typed.
      coreWith('node -e "process.exit(3)"');
      await core!.start('p-dummy');
      await until(() => dummyState()?.state === 'failed');
      expect(dummyState()?.failure).toMatch(
        /^It stopped straight away \(exit code 3\)/,
      );
    }, 180_000);

    it('fails, saying why, when its folder isn’t there', async () => {
      const missing = path.join(project, 'not-here');
      coreWith('node -e "1"', missing);
      await core!.start('p-dummy');
      expect(dummyState()).toMatchObject({
        state: 'failed',
        failure: `Its folder, ${missing}, isn't there.`,
      });
    }, 180_000);
  },
);
