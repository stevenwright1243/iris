// VLC on the PC (main process), through its rc ("remote control")
// interface, from Hermit Purple's vlc.ts: a text connection on this PC
// only, which the user's VLC has turned on in its settings (vlcrc:
// `extraintf=oldrc`, `rc-host=127.0.0.1:4212`, `rc-quiet=1`; set up for
// Hermit Purple). What it's like (seen with the user's VLC 3.0.23):
// - one command per line; each answer ends with a line like
//   "status: returned 0 (no error)", and no prompt;
// - one connection at a time (a second waits), so each use connects, asks,
//   and logs out (Hermit Purple, while it runs, asks too: one waits);
// - lines starting "status change:" arrive unasked when VLC plays, pauses
//   or opens a video;
// - while the video is paused, it refuses nearly everything ("Press pause
//   to continue." or "Type 'pause' to continue."), `status` included.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PORT = 4212;
/** Where VLC's installer puts it. */
export const VLC = 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe';
// How long VLC has to answer, each time.
const ANSWER_MS = 2000;

// VLC's refusals while paused.
const REFUSALS = ['Press pause to continue.', "Type 'pause' to continue."];
/** Whether VLC refused an answer because the video is paused. */
export const refused = (answer: string[]) =>
  answer.some((line) => REFUSALS.includes(line));

/**
 * Asks VLC: sends the commands and answers every line up to the last
 * command's "returned" line, or, given `ends`, up to the first line it
 * matches. Lines that came before they were sent are dropped.
 */
export type Ask = (commands: string[], ends?: RegExp) => Promise<string[]>;

/**
 * Connects to VLC, hands `talk` a way to ask it things, then logs out.
 * Answers 'noVlc' when nothing answers on the port (VLC isn't running, or
 * its rc interface is off).
 */
export const withVlc = <T>(talk: (ask: Ask) => Promise<T>) =>
  new Promise<T | 'noVlc'>((resolve) => {
    const socket = net.connect(PORT, '127.0.0.1');
    socket.setEncoding('utf8');
    let connected = false;
    // Lines that came, not yet handed out, and the end of a partial line.
    let lines: string[] = [];
    let partial = '';
    let onLine: (() => void) | undefined;

    socket.on('data', (chunk: string) => {
      const parts = (partial + chunk).split(/\r?\n/);
      partial = parts.pop() ?? '';
      lines.push(...parts);
      onLine?.();
    });
    let finished = false;
    const finish = (answer: T | 'noVlc') => {
      if (finished) {
        return;
      }
      finished = true;
      if (connected) {
        socket.write('logout\r\n');
      }
      socket.destroy();
      resolve(answer);
    };
    socket.on('error', () => finish('noVlc'));
    socket.setTimeout(ANSWER_MS * 3, () => finish('noVlc'));

    const ask: Ask = (commands, ends) =>
      new Promise((answered, failed) => {
        lines = [];
        // The last command's name, e.g. "atrack" for "atrack 2".
        const returned = `${commands.at(-1)?.split(' ')[0]}: returned `;
        const isEnd = (line: string) =>
          ends ? ends.test(line) : line.startsWith(returned);
        const timer = setTimeout(() => {
          onLine = undefined;
          failed(new Error(`VLC didn't answer ${commands.join(', ')}`));
        }, ANSWER_MS);
        onLine = () => {
          const end = lines.findIndex(isEnd);
          if (end === -1) {
            return;
          }
          clearTimeout(timer);
          onLine = undefined;
          const answer = lines.slice(0, end + 1);
          lines = lines.slice(end + 1);
          answered(answer);
        };
        socket.write(commands.map((c) => `${c}\r\n`).join(''));
      });

    socket.on('connect', () => {
      connected = true;
      talk(ask).then(finish, (error: unknown) => {
        console.error('Talking to VLC failed:', error);
        finish('noVlc');
      });
    });
    socket.on('close', () => finish('noVlc'));
  });

/** The address of the input VLC has open (from `status`), or undefined. */
export const openFileAddress = (lines: string[]) =>
  lines
    .map((line) => /\( new input: (.*) \)$/.exec(line)?.[1])
    .filter((found) => found !== undefined)
    .at(-1);

/**
 * Starts a program from its .exe in its own folder with `args`, on its own
 * so it outlives the PC app; resolves whether it started.
 */
export const startDetached = (exe: string, args: string[] = []) =>
  new Promise<boolean>((resolve) => {
    const program = spawn(exe, args, {
      cwd: path.dirname(exe),
      detached: true,
      stdio: 'ignore',
    });
    program.once('spawn', () => resolve(true));
    // Without a listener, a failed start would crash the main process.
    program.once('error', (error) => {
      console.error(`Starting ${exe} failed:`, error);
      resolve(false);
    });
    program.unref();
  });

/** The file VLC has open, for the watch history (see the Windows port). */
export const vlcOpenFile = async (): Promise<string | 'paused' | undefined> => {
  const answer = await withVlc((ask) => ask(['status']));
  if (answer === 'noVlc') {
    return undefined;
  }
  if (refused(answer)) {
    return 'paused';
  }
  const address = openFileAddress(answer);
  if (address === undefined || !address.startsWith('file:')) {
    return undefined;
  }
  try {
    return fileURLToPath(address);
  } catch {
    return undefined;
  }
};

/**
 * Plays a file in VLC (the watch history's tap): added to VLC's playlist
 * and played (unpausing first if VLC refuses), or VLC started with it if
 * it isn't answering.
 */
export const playInVlc = async (file: string) => {
  const address = pathToFileURL(file).href;
  const answer = await withVlc(async (ask) => {
    const first = await ask([`add ${address}`]);
    if (refused(first)) {
      await ask(['pause']);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await ask([`add ${address}`]);
    }
  });
  return answer === 'noVlc' ? startDetached(VLC, [file]) : true;
};
