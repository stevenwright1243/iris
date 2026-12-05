// Seam 2: the real Windows port on this PC. The tailnet lookups need
// Tailscale running, so they skip where it isn't (GitHub's runners). They
// only read from Tailscale. The process tests need Windows; the dummy
// project lives in a temporary folder deleted after.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { dataFolder, prepareFolder } from './app-data';
import { createIrisCore, type IrisCore } from './iris-core';
import { realWindowsPort } from './real-windows-port';
import { shownWindowsOf } from './win32';
import type { ProcessInfo } from './windows-port';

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
const until = async (
  check: () => boolean | Promise<boolean>,
  timeoutMs = 75_000,
) => {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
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

    it('gives the graphics memory each process holds, or nothing where Windows can’t say', async () => {
      // Whatever this PC has (GitHub's runners have no such counters, and
      // give none): whole amounts by process id, and never a failure.
      const held = await windows.gpuMemoryByProcess();
      for (const [id, mib] of held) {
        expect(Number.isInteger(id)).toBe(true);
        expect(mib).toBeGreaterThanOrEqual(0);
      }
    }, 90_000);

    it('runs a shortcut’s check command: its exit code, or null once it hangs', async () => {
      const folder = os.tmpdir();
      expect(await windows.runCheck('exit 0', folder, 10_000)).toBe(0);
      expect(
        await windows.runCheck('node -e "process.exit(3)"', folder, 10_000),
      ).toBe(3);
      expect(
        await windows.runCheck(
          'node -e "setTimeout(() => {}, 1000)"',
          folder,
          100,
        ),
      ).toBeNull();
    }, 30_000);

    it('makes a PNG of an icon in a Windows library, at the size asked', async () => {
      const png = await windows.iconPng(
        path.join(
          process.env.SystemRoot ?? 'C:\\Windows',
          'System32',
          'imageres.dll',
        ),
        104,
        256,
      );
      // A PNG starts with these eight bytes; its width and height follow.
      expect(png?.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
      expect(png?.readUInt32BE(16)).toBe(256);
      expect(png?.readUInt32BE(20)).toBe(256);
      expect(
        await windows.iconPng(path.join(os.tmpdir(), 'no-such.exe'), 0, 256),
      ).toBeUndefined();
    }, 30_000);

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

    it('ends a process by force only while it’s still the one listed', async () => {
      const child = spawn(
        process.execPath,
        ['-e', 'setInterval(() => {}, 1000)'],
        {
          stdio: 'ignore',
        },
      );
      try {
        const isRunning = () => {
          try {
            process.kill(child.pid!, 0);
            return true;
          } catch {
            return false;
          }
        };
        let listed: ProcessInfo | undefined;
        await until(async () => {
          listed = (await windows.listProcesses()).find(
            ({ id }) => id === child.pid,
          );
          return listed !== undefined;
        });
        // The same id with another creation time: an earlier owner of the
        // id, as far as the port can tell. Left alone.
        await windows.forceKill([
          { ...listed!, created: listed!.created - 1000 },
        ]);
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(isRunning()).toBe(true);
        await windows.forceKill([listed!]);
        await until(() => !isRunning());
      } finally {
        child.kill();
      }
    }, 90_000);
  },
);

// Only the LG's bounds: the clicks and typing would move the user's real
// mouse and type into whatever they're using, so they're tried by hand.
describe.runIf(process.platform === 'win32')(
  'the LG, through the real port',
  () => {
    it('is a monitor with a size', () => {
      const lg = windows.lgBounds();
      expect(lg).toBeDefined();
      expect(lg!.width).toBeGreaterThan(0);
      expect(lg!.height).toBeGreaterThan(0);
    });

    it('names the program in front, without its folder or .exe', () => {
      const name = windows.programInFront();
      // Whatever has focus while the tests run, or none.
      if (name !== undefined) {
        expect(name).toMatch(/^[^\\]+$/);
        expect(name).not.toMatch(/\.exe$/i);
      }
    });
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

    // The real port, with its force-kills counted.
    const counted = {
      ...windows,
      forceKill: vi.fn(windows.forceKill),
    };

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
      counted.forceKill.mockClear();
      core = createIrisCore(folder, counted, { pollMs: 200 });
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

    it('runs a launcher named on its own, even when the PC app was started where Windows skips the current folder', async () => {
      // An agent's shell sets this, so a PC app started from one handed it
      // to its projects, and `start-dummy.bat` alone was "not recognized".
      vi.stubEnv('NoDefaultCurrentDirectoryInExePath', '1');
      try {
        fs.writeFileSync(
          path.join(project, 'start-dummy.bat'),
          `@node ${scriptName}\r\n`,
        );
        coreWith('start-dummy.bat');
        expect((await core!.start('p-dummy')).ok).toBe(true);
        const log = path.join(folder, 'logs', 'p-dummy.log');
        await until(
          () =>
            fs.existsSync(log) &&
            fs.readFileSync(log, 'utf8').includes('dummy started'),
        );
      } finally {
        vi.unstubAllEnvs();
      }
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

    it('stops a windowless project by force', async () => {
      coreWith(`node ${scriptName}`);
      await core!.start('p-dummy');
      await until(() => dummyState()?.state === 'running');
      expect((await core!.stop('p-dummy')).ok).toBe(true);
      await until(() => dummyState()?.state === 'stopped');
      expect(counted.forceKill).toHaveBeenCalled();
      const left = (await windows.listProcesses()).filter((each) =>
        each.commandLine?.includes(scriptName),
      );
      expect(left).toEqual([]);
    }, 180_000);

    it('stops a project with a window by asking it to close, without force', async () => {
      // A small window (a PowerShell form) that closes when asked, titled
      // with the script's name so the cleanup can find it.
      coreWith(
        'powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; ' +
          `$form = New-Object System.Windows.Forms.Form; $form.Text = '${scriptName}'; ` +
          '[System.Windows.Forms.Application]::Run($form)"',
      );
      await core!.start('p-dummy');
      await until(() => dummyState()?.state === 'running');
      // Waits until the form's window shows (PowerShell takes a moment).
      await until(async () => {
        const shell = (await windows.listProcesses()).filter((each) =>
          each.commandLine?.includes(scriptName),
        );
        return shownWindowsOf(shell.map(({ id }) => id)).length > 0;
      });
      expect((await core!.stop('p-dummy')).ok).toBe(true);
      await until(() => dummyState()?.state === 'stopped');
      expect(counted.forceKill).not.toHaveBeenCalled();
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
