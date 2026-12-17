// Only this Windows port adapter launches the local router. No shell.
import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { Conflict, record } from './agent-values';
import type { WindowsPort } from './windows-port';

const router = 'C:\\AI\\agent-config\\routing.py';
const execute = promisify(execFile);
function routerEnv() {
  const env = { ...process.env };
  // Every scratch app and test stays isolated even when the router is installed.
  if (env.IRIS_DATA_DIR !== undefined) {
    if (!path.isAbsolute(env.IRIS_DATA_DIR))
      throw new Error('Invalid scratch directory');
    env.AGENT_ROUTING_DATA_DIR = path.join(env.IRIS_DATA_DIR, 'agent-routing');
  }
  return env;
}

// The child holds the admission lock for new jobs until its pipe closes.
// If Iris quits during a graceful stop, Windows closes the pipe for us.
export const beginDrain: WindowsPort['beginDrain'] = () =>
  new Promise((resolve) => {
    const child = spawn('python', ['-B', '-X', 'utf8', router, 'drain'], {
      env: routerEnv(),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let live = false;
    const closed = new Promise<void>((done) =>
      child.once('close', () => done()),
    );
    const release = () => {
      live = false;
      child.stdin.end();
      return closed;
    };
    const timeout = setTimeout(() => {
      void release();
      resolve(undefined);
    }, 7000);
    const lost = () => {
      live = false;
      clearTimeout(timeout);
      resolve(undefined);
    };
    child.on('error', lost);
    child.on('exit', lost);
    child.stdin.on('error', lost);
    let buffer = '';
    child.stdout.on('data', (chunk) => {
      buffer += String(chunk);
      if (!live && buffer.trim() === 'ready') {
        clearTimeout(timeout);
        live = true;
        resolve({ active: () => live, release });
      }
    });
  });

export const runRouter: WindowsPort['runRouter'] = async (args) => {
  const env = routerEnv();
  try {
    const { stdout } = await execute(
      'python',
      ['-B', '-X', 'utf8', router, ...args],
      {
        env,
        windowsHide: true,
        timeout: 7000,
        maxBuffer: 512 * 1024,
        encoding: 'utf8',
      },
    );
    return JSON.parse(stdout);
  } catch (error) {
    // Never return Python diagnostics (they can include local paths).
    if (
      record(error) &&
      typeof error.stderr === 'string' &&
      /Stale revision|Stale collection|Settings changed/.test(error.stderr)
    )
      throw new Conflict();
    throw error;
  }
};
