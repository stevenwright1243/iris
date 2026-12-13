// The hidden PowerShell the real Windows port keeps running (see
// real-windows-port.ts), shared by its parts: the process list asks it, and
// File Explorer, the media sessions and Discord's buttons each have one of
// their own so a slow answer never holds up another.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

// Windows PowerShell 5.1, which every Windows 10 and 11 has.
const POWERSHELL = path.join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);

// How long one answer may take before the PowerShell counts as stuck. A new
// PowerShell's first answer gets longer: it loads its modules first, which
// took over 10 s on GitHub's fresh Windows runner (and could at sign-in,
// while Windows is busy). Killed at 10 s, it would start cold every time.
const ANSWER_MS = 10_000;
const FIRST_ANSWER_MS = 60_000;

// The PowerShell ended (died, was killed, or couldn't start).
class EndedError extends Error {}

/**
 * One hidden PowerShell, kept running and asked one command at a time on its
 * input; each answer ends with a marker line. If it dies or gets stuck, the
 * next command starts a new one. It also ends by itself when the PC app
 * does (its input closes).
 */
export const powerShellSession = () => {
  let shell:
    | {
        child: ChildProcess;
        // Everything read since the last answer.
        output: string;
        // Whether it has answered anything yet.
        answered: boolean;
        // The command waiting for its answer, if any.
        waiting?: {
          resolve: (answer: string) => void;
          reject: (error: Error) => void;
        };
      }
    | undefined;
  // Ends every answer. Random, so no process's command line can fake it.
  const marker = `<<iris-${randomUUID()}>>`;
  // Commands go one after another: each waits for the one before.
  let queue: Promise<unknown> = Promise.resolve();

  const start = () => {
    const child = spawn(
      POWERSHELL,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const started: NonNullable<typeof shell> = {
      child,
      output: '',
      answered: false,
    };
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      started.output += chunk;
      const end = started.output.indexOf(marker);
      if (end >= 0) {
        const answer = started.output.slice(0, end);
        started.output = started.output.slice(end + marker.length);
        started.answered = true;
        const waiting = started.waiting;
        started.waiting = undefined;
        waiting?.resolve(answer);
      }
    });
    // Read and dropped, so a full error pipe can't stall it.
    child.stderr?.resume();
    // Writing to a PowerShell that has just died: its exit says so.
    child.stdin?.on('error', () => {});
    const ended = (why: string) => {
      if (shell === started) {
        shell = undefined;
      }
      started.waiting?.reject(new EndedError(`PowerShell ${why}`));
      started.waiting = undefined;
    };
    child.on('error', (error) => ended(`couldn't run: ${error.message}`));
    child.on('exit', (code) => ended(`ended (exit code ${code})`));
    // Answers in UTF-8, so command lines in any language come through, and
    // no progress bars.
    child.stdin?.write(
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ProgressPreference = 'SilentlyContinue'\n",
    );
    return started;
  };

  // Set by `close`: no new PowerShell is started after it.
  let closed = false;

  const askNow = (command: string, answerMs: number) =>
    new Promise<string>((resolve, reject) => {
      if (closed) {
        reject(new Error('The Windows port is closed'));
        return;
      }
      // `??=`: start one only if there's none (`shell` is undefined).
      shell ??= start();
      const current = shell;
      const limit = current.answered
        ? answerMs
        : Math.max(answerMs, FIRST_ANSWER_MS);
      const timer = setTimeout(() => {
        // Stuck: forgotten and ended, so the next command starts afresh.
        if (shell === current) {
          shell = undefined;
        }
        current.child.kill();
        reject(new Error(`PowerShell didn't answer in ${limit} ms`));
      }, limit);
      current.waiting = {
        resolve: (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      current.child.stdin?.write(`${command}; '${marker}'\n`);
    });

  // A PowerShell that died while asked (perhaps already dying when asked,
  // before Node heard of it) gets one more try, in a fresh one. Only for
  // commands that change nothing, which every command here is.
  const askOnceMore = (command: string, answerMs: number) =>
    askNow(command, answerMs).catch((error: Error) => {
      if (error instanceof EndedError) {
        return askNow(command, answerMs);
      }
      throw error;
    });

  return {
    /** Runs `command`; resolves with everything it printed. Counts as stuck after `answerMs`. */
    ask: (command: string, answerMs = ANSWER_MS): Promise<string> => {
      const answer = queue.then(() => askOnceMore(command, answerMs));
      queue = answer.catch(() => {});
      return answer;
    },
    close: () => {
      closed = true;
      shell?.child.stdin?.end();
      shell?.child.kill();
      shell = undefined;
    },
  };
};

/** One kept PowerShell, as `powerShellSession` makes it. */
export type PowerShellSession = ReturnType<typeof powerShellSession>;

/**
 * Asks one command and logs, naming `what`, when it goes wrong; the answer
 * is then `''`, so a caller reads a failure as an empty answer.
 */
export type QuietAsk = (
  command: string,
  what: string,
  answerMs?: number,
) => Promise<string>;

/** A `QuietAsk` on the given PowerShell. */
export const quietAsk =
  (shell: PowerShellSession): QuietAsk =>
  (command, what, answerMs) =>
    shell.ask(command, answerMs).catch((error: unknown) => {
      console.error(`${what} went wrong:`, error);
      return '';
    });
