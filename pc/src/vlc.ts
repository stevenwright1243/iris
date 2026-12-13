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
import { execFile, spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PictureVlc, SkipName, VlcButtonName } from './contract';
import {
  openFileAddress,
  openFileName,
  playbackIn,
  trackLists,
  volumeIn,
} from './apps/vlc/vlc-tracks';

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

/** Runs a Windows command, answering what it printed ('' if it failed). */
export const runCommand = (command: string, args: string[]) =>
  new Promise<string>((resolve) => {
    execFile(command, args, { windowsHide: true }, (error, stdout) =>
      resolve(error ? '' : stdout),
    );
  });

/**
 * How many copies of VLC `tasklist`'s CSV lines list (one line each, the
 * name first, in quotes; with none, a line starting "INFO:").
 */
export const vlcCopiesIn = (tasklist: string) =>
  tasklist
    .split(/\r?\n/)
    .filter((line) => line.toLowerCase().startsWith('"vlc.exe"')).length;

const vlcCopies = async () =>
  vlcCopiesIn(
    await runCommand('tasklist', [
      '/FI',
      'IMAGENAME eq vlc.exe',
      '/FO',
      'CSV',
      '/NH',
    ]),
  );

/**
 * Closes every copy of VLC: asked first (`taskkill` without /F, which VLC
 * takes as its window's Close, so it remembers where each video was), then
 * ended after 5 s if one is still there.
 */
const closeAllVlc = async () => {
  await runCommand('taskkill', ['/IM', 'vlc.exe']);
  for (let waited = 0; waited < 5000; waited += 250) {
    if ((await vlcCopies()) === 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await runCommand('taskkill', ['/IM', 'vlc.exe', '/F']);
};

/**
 * Plays videos through Iris: in the one VLC open, through `play`; or, with
 * none or more than one open, in a VLC started for them, the others closed
 * first. Two copies both listen on the rc port, and only the older one
 * answers, so Iris's buttons would work the wrong one (the user's ask,
 * 2026-12-12: a second VLC stays possible, opened another way).
 */
const playThroughIris = async (
  files: string[],
  play: (ask: Ask) => Promise<void>,
) => {
  if ((await vlcCopies()) > 1) {
    await closeAllVlc();
    return startDetached(VLC, files);
  }
  const answer = await withVlc(play);
  return answer === 'noVlc' ? startDetached(VLC, files) : true;
};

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
 * What VLC is playing and how far in, for the stall watcher (vlc-stall.ts);
 * 'paused' while paused (it refuses then) or stopped.
 */
export const vlcPlayback = async (): Promise<
  { file: string; seconds: number } | 'paused' | undefined
> => {
  const answer = await withVlc((ask) =>
    ask(['is_playing', 'get_time', 'status']),
  );
  if (answer === 'noVlc') {
    return undefined;
  }
  if (refused(answer)) {
    return 'paused';
  }
  const { playing, seconds, address } = playbackIn(answer);
  if (!playing) {
    return 'paused';
  }
  if (seconds === undefined || !address?.startsWith('file:')) {
    return undefined;
  }
  try {
    return { file: fileURLToPath(address), seconds };
  } catch {
    return undefined;
  }
};

/**
 * Closes VLC, forced if it won't quit (a stalled one ignores Quit), and opens
 * `file` in a new one at `seconds` (VLC's own --start-time). Answers whether
 * it started.
 */
export const reopenVlcAt = async (file: string, seconds: number) => {
  await closeAllVlc();
  return startDetached(VLC, [
    `--start-time=${Math.max(0, Math.trunc(seconds))}`,
    file,
  ]);
};

/**
 * Asks VLC, unpausing the video first if it refuses because it's paused
 * (`resume` remembers that, to pause it again at the end).
 */
const askPlaying = async (
  ask: Ask,
  commands: string[],
  resume: { paused: boolean },
) => {
  const answer = await ask(commands);
  if (!refused(answer)) {
    return answer;
  }
  resume.paused = true;
  await ask(['pause']);
  // A moment for VLC to be playing again.
  await new Promise((resolve) => setTimeout(resolve, 300));
  return ask(commands);
};

/** VLC's state for the panel, as the contract's `vlc` message (less its type). */
export type VlcState = Omit<PictureVlc, 'type'>;

// Runs `talk` over a connection, then answers VLC's state, pausing the
// video again if it was unpaused for a command.
const talkThenState = async (
  talk: (ask: Ask, resume: { paused: boolean }) => Promise<void>,
): Promise<VlcState> => {
  const answer = await withVlc(async (ask): Promise<VlcState> => {
    const resume = { paused: false };
    await talk(ask, resume);
    const lines = await askPlaying(ask, ['status', 'atrack', 'strack'], resume);
    if (resume.paused) {
      await ask(['pause']);
    }
    const file = openFileName(lines);
    if (file === undefined) {
      return { state: 'nothingOpen' };
    }
    const [audio = [], subtitles = []] = trackLists(lines);
    const volume = volumeIn(lines);
    return {
      state: 'open',
      file,
      audio,
      subtitles,
      ...(volume === undefined ? {} : { volume }),
    };
  });
  return answer === 'noVlc' ? { state: 'noVlc' } : answer;
};

/** The open video's state: its tracks and VLC's volume. */
export const vlcState = () => talkThenState(async () => {});

/** Picks a track (by VLC's id; -1 turns them off), answering the new state. */
export const setVlcTrack = (kind: 'audio' | 'subtitles', id: number) =>
  talkThenState(async (ask, resume) => {
    await askPlaying(
      ask,
      [`${kind === 'audio' ? 'atrack' : 'strack'} ${Math.trunc(id)}`],
      resume,
    );
  });

// VLC's own hotkey actions (their names in VLC 3.0.x's actions.c, with the
// `key-` the rc interface's `key` wants). Unlike the rc interface's own
// commands, they work while paused (VLC's hotkeys module has no pause
// check), need no focus, and VLC shows its volume or position bar. The
// very short jump is 5 s in the user's VLC (`extrashort-jump-size=5`).
const HOTKEYS: Partial<Record<VlcButtonName, string>> = {
  back5: 'key-jump-extrashort',
  forward5: 'key-jump+extrashort',
  volumeDown: 'key-vol-down',
  volumeUp: 'key-vol-up',
  previousChapter: 'key-chapter-prev',
  nextChapter: 'key-chapter-next',
};
// The rc interface's own commands.
const COMMANDS: Partial<Record<VlcButtonName, string>> = {
  previousVideo: 'prev',
  nextVideo: 'next',
};
// The line VLC sends, unasked, whenever its volume changes.
const VOLUME_LINE = /\( audio volume: -?\d+ \)$/;

/**
 * One of the VLC panel's buttons that VLC's rc interface does (not the Open
 * ones, which are keys in VLC's window): answers VLC's state after a
 * change of video or Close, just the volume after a volume button, or
 * undefined when nothing the panel shows changed.
 */
export const pressVlcButton = async (
  button: VlcButtonName,
): Promise<VlcState | { volume: number } | undefined> => {
  if (button === 'playPause') {
    // `pause` toggles, and is the one command VLC takes while paused.
    await withVlc((ask) => ask(['pause']));
    return undefined;
  }
  const hotkey = HOTKEYS[button];
  if (hotkey && (button === 'volumeDown' || button === 'volumeUp')) {
    const answer = await withVlc((ask) => ask([`key ${hotkey}`], VOLUME_LINE));
    const volume = answer === 'noVlc' ? undefined : volumeIn(answer);
    return volume === undefined ? undefined : { volume };
  }
  if (hotkey) {
    // `key` answers nothing; `status` after it says it's done.
    await withVlc((ask) => ask([`key ${hotkey}`, 'status']));
    return undefined;
  }
  if (button === 'close') {
    // VLC closes the connection as it quits, so no answer is waited for.
    await withVlc(async (ask) => {
      await ask(['quit']).catch(() => []);
    });
    return { state: 'noVlc' };
  }
  const command = COMMANDS[button];
  if (!command) {
    return undefined;
  }
  return talkThenState(async (ask, resume) => {
    await askPlaying(ask, [command], resume);
    // A moment for the next video to open, so its tracks are listed.
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
};

/**
 * The keys bar's skip buttons in VLC: its own 5 s jumps (the VLC panel's
 * hotkeys, which work while paused), back to the start (`seek 0`, which
 * VLC refuses while paused, so it's unpaused for it and paused again), or
 * on to the next video (the VLC panel's), or past the intro (its next
 * chapter, the VLC panel's too). Answers whether VLC answered.
 */
export const skipInVlc = async (skip: SkipName) => {
  if (skip === 'nextMedia' || skip === 'skipIntro') {
    const now = await pressVlcButton(
      skip === 'nextMedia' ? 'nextVideo' : 'nextChapter',
    );
    return !(now && 'state' in now && now.state === 'noVlc');
  }
  const answer = await withVlc(async (ask) => {
    if (skip !== 'restart') {
      // `key` answers nothing; `status` after it says it's done.
      await ask([`key ${HOTKEYS[skip]}`, 'status']);
      return;
    }
    const resume = { paused: false };
    await askPlaying(ask, ['seek 0'], resume);
    if (resume.paused) {
      await ask(['pause']);
    }
  });
  return answer !== 'noVlc';
};

/**
 * Plays the first of some videos in VLC with the rest queued after it, in
 * place of VLC's playlist (`clear`, `add`, then `enqueue` each), so VLC's
 * Next video goes through them; or starts VLC with them all (see
 * `playThroughIris`). Answers whether VLC took them.
 */
export const playVideosInVlc = async (files: string[]) => {
  const [first, ...rest] = files.map((file) => pathToFileURL(file).href);
  if (first === undefined) {
    return false;
  }
  return playThroughIris(files, async (ask) => {
    await askPlaying(
      ask,
      ['clear', `add ${first}`, ...rest.map((each) => `enqueue ${each}`)],
      { paused: false },
    );
  });
};

/**
 * Plays a file in VLC (the watch history's tap): added to VLC's playlist
 * and played (unpausing first if VLC refuses), or VLC started with it if
 * it isn't answering (see `playThroughIris`).
 */
export const playInVlc = async (file: string) => {
  const address = pathToFileURL(file).href;
  return playThroughIris([file], async (ask) => {
    // Unpaused first if need be; the new video plays either way.
    await askPlaying(ask, [`add ${address}`], { paused: false });
  });
};
