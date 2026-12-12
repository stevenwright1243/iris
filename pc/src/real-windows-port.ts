// The real Windows port (see windows-port.ts). The Tailscale parts run the
// documented `tailscale` commands (about 30 ms each). The local API's named
// pipe would be quicker, but it refuses Node's connections (ticket 03).
// Iris only reads from Tailscale; it never changes a Tailscale setting.
// The process list comes from Windows' `Win32_Process`, read by one hidden
// PowerShell kept running (about 60 ms a look on this PC; a fresh
// PowerShell each time would cost about 270 ms). The picture's clicks and
// typing are Windows' own SendInput (win32.ts), as the real mouse and
// keyboard.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DiscordAction } from './contract';
import { claudeCheck } from './claude-check';
import { t3Code } from './t3-code';
import {
  closeWindow,
  foregroundRoot,
  isKeyDown,
  monitorPath,
  monitors,
  mouseButton,
  moveCursorTo,
  pressVirtualKey,
  programInFront,
  sendKeyPresses,
  setDisplayMode,
  shownWindowsOf,
  terminateIfSame,
  topLevelWindows,
  turnWheel,
  typeUnicode,
  windowClassName,
  windowTitle,
} from './win32';
import { nameOf } from './app-windows';
import {
  explorerFolderCommand,
  explorerSelectionCommand,
  filesIn,
  folderIn,
  keyboardFocusCommand,
  openInExplorerCommand,
  showInExplorerCommand,
  waitForTextBoxCommand,
} from './explorer-folder';
import { pressesForSkip, pressesWith } from './keys';
import { appVolumeCommand, volumeNotice } from './app-volume';
import { localStateFile, readGpuSetting, writeGpuSetting } from './chrome-gpu';
import {
  crunchyrollCommand,
  crunchyrollNextCommand,
  crunchyrollSkipCommand,
  crunchyrollTracksIn,
  isCrunchyroll,
} from './crunchyroll';
import {
  channelIdOf,
  discordCallCommand,
  discordCommand,
  discordFullScreenCommand,
  discordLiveCommand,
  discordNotice,
  discordPanelCommand,
  discordStateCommand,
  liveIn,
  panelIn,
  voiceIn,
  type VoiceChannelSeen,
} from './discord';
import { discordApi, type DiscordApi } from './discord-api';
import { discordStreams } from './discord-streams';
import {
  browserOf,
  listSessionsCommand,
  playPauseWay,
  restartCommand,
  sessionsIn,
  skipNextCommand,
  togglePlayPauseCommand,
} from './media-session';
import { protonVpnPort } from './proton-vpn';
import { qbittorrentPort } from './qbittorrent';
import {
  playInVlc,
  playVideosInVlc,
  pressVlcButton,
  reopenVlcAt,
  setVlcTrack,
  skipInVlc,
  vlcOpenFile,
  vlcPlayback,
  vlcState,
  startDetached,
  withVlc,
} from './vlc';
import { windowMover } from './window-mover';
import type {
  KeyName,
  ProcessInfo,
  TailnetDevice,
  TailnetPeer,
  WindowsPort,
} from './windows-port';

/** The real port, plus ending the PowerShell it keeps (when the app quits). */
export type RealWindowsPort = WindowsPort & { close(): void };

// Where Tailscale's installer puts its command, or else whatever `tailscale`
// is on the PATH.
const TAILSCALE = (() => {
  const installed = path.join(
    process.env.ProgramFiles ?? 'C:\\Program Files',
    'Tailscale',
    'tailscale.exe',
  );
  return fs.existsSync(installed) ? installed : 'tailscale';
})();

// Runs `tailscale <args>`; resolves with its output, or undefined if it
// failed (Tailscale stopped, an address it doesn't know).
const tailscale = (args: string[]) =>
  new Promise<string | undefined>((resolve) => {
    execFile(
      TAILSCALE,
      args,
      { windowsHide: true, timeout: 5000 },
      (error, stdout) => resolve(error ? undefined : stdout),
    );
  });

// The Tailscale half of the real port.
const tailscalePort: Pick<
  WindowsPort,
  'tailscaleAddress' | 'whoIs' | 'tailnetDevices'
> = {
  tailscaleAddress: async () => {
    const output = await tailscale(['ip', '-4']);
    const address = output?.trim().split(/\s+/)[0];
    return address && /^\d+\.\d+\.\d+\.\d+$/.test(address)
      ? address
      : undefined;
  },

  whoIs: async (address): Promise<TailnetDevice | undefined> => {
    const output = await tailscale(['whois', '--json', address]);
    if (!output) {
      return undefined;
    }
    try {
      // Only the fields used; whois answers with much more.
      const { Node } = JSON.parse(output) as {
        Node?: { StableID?: string; ComputedName?: string; Name?: string };
      };
      if (!Node?.StableID) {
        return undefined;
      }
      return {
        id: Node.StableID,
        // ComputedName is the short name (`stevens-s24`); Name the full one.
        name: Node.ComputedName ?? Node.Name ?? '',
      };
    } catch {
      return undefined;
    }
  },

  tailnetDevices: async (): Promise<TailnetPeer[] | undefined> => {
    const output = await tailscale(['status', '--json']);
    if (!output) {
      return undefined;
    }
    try {
      // Only the fields used. `Peer` holds every device but this PC (which
      // is `Self`), by its key; `ID` is the same stable id whois gives.
      const { Peer } = JSON.parse(output) as {
        Peer?: Record<
          string,
          {
            ID?: string;
            HostName?: string;
            DNSName?: string;
            OS?: string;
            Online?: boolean;
          }
        >;
      };
      // `flatMap`: each device gives a list of none or one, joined into one
      // list, so one without an id is simply left out.
      return Object.values(Peer ?? {}).flatMap((peer) => {
        if (!peer.ID) {
          return [];
        }
        // The short name (`stevens-s24`), as whois gives it: the first part
        // of the device's MagicDNS name.
        const name = peer.DNSName?.split('.')[0] || peer.HostName || peer.ID;
        return [
          {
            id: peer.ID,
            name,
            hostName: peer.HostName ?? name,
            os: peer.OS ?? '',
            online: peer.Online === true,
          },
        ];
      });
    } catch {
      return undefined;
    }
  },
};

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
const STREAMS_ANSWER_MS = 60_000;

// Every process, one line of JSON: an array of {i: id, p: parent id,
// x: program path, c: command line, t: started, in ms since 1970, m: its
// memory in RAM (working set), in MiB}. Short names keep the answer small.
// `-InputObject @(...)` keeps it an array even for one process.
const LIST_PROCESSES =
  'ConvertTo-Json -Compress -InputObject @(' +
  'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,ExecutablePath,CommandLine,CreationDate,WorkingSetSize | ' +
  'ForEach-Object { [pscustomobject]@{ ' +
  'i = $_.ProcessId; p = $_.ParentProcessId; x = $_.ExecutablePath; c = $_.CommandLine; ' +
  't = if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }; ' +
  'm = [math]::Round($_.WorkingSetSize / 1MB) ' +
  '} })';

// How much of the graphics cards' own memory each process holds (what Task
// Manager shows; nvidia-smi can't say on Windows), from Windows' performance
// counters: one row for each process and graphics adapter, as JSON: {n: the
// row's name (`pid_<id>_luid_..._phys_0`), d: MiB of dedicated memory}.
const GPU_BY_PROCESS =
  'ConvertTo-Json -Compress -InputObject @(' +
  'Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -Property Name,DedicatedUsage | ' +
  'ForEach-Object { [pscustomobject]@{ n = $_.Name; d = [math]::Round($_.DedicatedUsage / 1MB) } })';

// The PowerShell ended (died, was killed, or couldn't start).
class EndedError extends Error {}

/**
 * One hidden PowerShell, kept running and asked one command at a time on its
 * input; each answer ends with a marker line. If it dies or gets stuck, the
 * next command starts a new one. It also ends by itself when the PC app
 * does (its input closes).
 */
const powerShellSession = () => {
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

// Windows' command interpreter, which runs a project's command as typed in
// a terminal (`npm start` needs it: npm is a .cmd file).
const CMD = path.join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'cmd.exe',
);

// The environment a project gets: the PC app's own, less the setting that
// stops Windows looking in the current folder for a program named on its
// own (`start-comfyui.bat`), which an agent's shell sets and a PC app
// started from one would pass on. Windows' names ignore case, so this
// copy's names are compared that way.
const projectEnvironment = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name.toLowerCase() !== 'nodefaultcurrentdirectoryinexepath',
    ),
  );

// Starts `command` in `folder` (see windows-port.ts). Not `detached`: that
// makes the command's own children open console windows. Only the `cmd.exe`
// is tied to the PC app (Node ends it when the PC app quits); what it starts
// keeps running (ticket 03).
const startCommand: WindowsPort['startCommand'] = async (
  command,
  folder,
  logFile,
) => {
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Its folder, ${folder}, isn't there.`);
  }
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  // The log file is opened here and handed to the command for both its
  // outputs; once it has its own copy, this one is closed.
  const log = fs.openSync(logFile, 'w');
  try {
    const child = spawn(
      CMD,
      // `/d`: no AutoRun commands from the registry; `/s /c "<command>"`:
      // run the command, the outer quotes taken off and nothing else
      // changed, so quotes inside it reach the program as typed.
      ['/d', '/s', '/c', `"${command}"`],
      {
        cwd: folder,
        env: projectEnvironment(),
        windowsHide: true,
        // Passed as written: Node would otherwise escape the quotes for
        // programs that read their arguments the C way, which cmd.exe
        // doesn't.
        windowsVerbatimArguments: true,
        stdio: ['ignore', log, log],
      },
    );
    // Resolves once Windows has started it, or rejects if it couldn't.
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    const exited = new Promise<number | null>((resolve) =>
      child.once('exit', (code) => resolve(code)),
    );
    return { id: child.pid!, exited };
  } finally {
    fs.closeSync(log);
  }
};

// Runs a shortcut's check command (see windows-port.ts): the same `cmd.exe`
// as a start, but its output is dropped, and it's ended if it hangs.
const runCheck: WindowsPort['runCheck'] = (command, folder, timeoutMs) =>
  new Promise((resolve) => {
    const child = spawn(CMD, ['/d', '/s', '/c', `"${command}"`], {
      cwd: folder,
      env: projectEnvironment(),
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, timeoutMs);
    child.once('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });

// Prints, as base64, a PNG of one icon from a file: an .ico, or an .exe or
// .dll's icon number IRIS_ICON_INDEX (a negative number is a resource id, as
// in "imageres.dll,-104"), at IRIS_ICON_SIZE pixels; nothing if the file has
// no such icon. Windows' PrivateExtractIcons scales the icon to the size
// asked, and .NET turns it into a PNG, keeping its see-through parts. The
// file and numbers come in environment variables, so no path needs quoting.
const ICON_TO_PNG = `
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class IrisIcon {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern uint PrivateExtractIcons(string file, int index, int cx, int cy,
        IntPtr[] icons, uint[] ids, uint count, uint flags);

    [DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr icon);

    public static string Png(string file, int index, int size) {
        var icons = new IntPtr[1];
        var ids = new uint[1];
        uint got = PrivateExtractIcons(file, index, size, size, icons, ids, 1, 0);
        if (got == 0 || got == 0xFFFFFFFF || icons[0] == IntPtr.Zero) return "";
        try {
            using (var icon = Icon.FromHandle(icons[0]))
            using (var bitmap = icon.ToBitmap())
            using (var png = new MemoryStream()) {
                bitmap.Save(png, ImageFormat.Png);
                return Convert.ToBase64String(png.ToArray());
            }
        } finally {
            DestroyIcon(icons[0]);
        }
    }
}
'@
[IrisIcon]::Png($env:IRIS_ICON_FILE, [int]$env:IRIS_ICON_INDEX, [int]$env:IRIS_ICON_SIZE)
`;

// RAM from Node (Windows' available memory is what `os.freemem` gives), and
// the graphics card's from nvidia-smi (about 60 ms), its first card only.
const MIB = 1024 * 1024;
const memoryUse: WindowsPort['memoryUse'] = () =>
  new Promise((resolve) => {
    const ram = {
      ramUsedMiB: Math.round((os.totalmem() - os.freemem()) / MIB),
      ramTotalMiB: Math.round(os.totalmem() / MIB),
    };
    execFile(
      'nvidia-smi',
      ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 5000 },
      (error, stdout) => {
        const numbers = /^\s*(\d+)\s*,\s*(\d+)/.exec(error ? '' : stdout);
        resolve(
          numbers
            ? {
                ...ram,
                gpuUsedMiB: Number(numbers[1]),
                gpuTotalMiB: Number(numbers[2]),
              }
            : ram,
        );
      },
    );
  });

// The processor's use since the last ask, from Node's count of each core's
// time busy and idle.
const cpuTimes = () =>
  os.cpus().reduce(
    (sum, { times }) => {
      const all = times.user + times.nice + times.sys + times.irq + times.idle;
      return { idle: sum.idle + times.idle, all: sum.all + all };
    },
    { idle: 0, all: 0 },
  );
let lastCpu: { idle: number; all: number } | undefined;
const cpuPercent: WindowsPort['cpuPercent'] = () => {
  const now = cpuTimes();
  const before = lastCpu;
  lastCpu = now;
  if (!before || now.all === before.all) return undefined;
  const busy = 1 - (now.idle - before.idle) / (now.all - before.all);
  return Math.round(Math.min(100, Math.max(0, busy * 100)));
};

// An icon as a PNG (see windows-port.ts), by a fresh hidden PowerShell
// running ICON_TO_PNG (about a quarter of a second), not the one kept for
// the process list, so a slow icon never holds up a look at the processes.
// `-EncodedCommand` takes the script as base64 of its UTF-16 text, so
// nothing in it needs quoting.
const iconPng: WindowsPort['iconPng'] = (file, index, size) =>
  new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(ICON_TO_PNG, 'utf16le').toString('base64'),
      ],
      {
        windowsHide: true,
        timeout: 20_000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          IRIS_ICON_FILE: file,
          IRIS_ICON_INDEX: String(index),
          IRIS_ICON_SIZE: String(size),
        },
      },
      (error, stdout) => {
        const base64 = stdout.trim();
        resolve(error || !base64 ? undefined : Buffer.from(base64, 'base64'));
      },
    );
  });

// --- The picture's mouse and keyboard -------------------------------------------

// Windows' virtual-key codes for the keys the port can press.
const VIRTUAL_KEYS: Record<KeyName, number> = {
  enter: 0x0d,
  backspace: 0x08,
};

// One notch of the mouse wheel, in Windows' wheel units.
const NOTCH = 120;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Warns when Windows took fewer presses than sent: it blocks input to a
// program running as administrator in front. How many, never what: the log
// may be read by others.
const warnIfBlocked = (
  what: string,
  { taken, sent }: { taken: number; sent: number },
) => {
  if (taken < sent) {
    console.warn(
      `Windows took ${taken} of ${sent} presses for ${what} (a program running as administrator in front?)`,
    );
  }
};

// The LG: the monitor with the most pixels (as the picture sender picks
// it), with its device name; undefined if Windows lists none.
const lgMonitor = () =>
  monitors().reduce<ReturnType<typeof monitors>[number] | undefined>(
    (best, each) =>
      !best || each.width * each.height > best.width * best.height
        ? each
        : best,
    undefined,
  );

// The LG ULTRAGEAR+'s model code, in its device path (as tools/rgb's
// lg_screen.py finds it too).
const LG_MODEL = 'GSM7862';

// The LG by its model, for changing its resolution: the one with the most
// pixels is the HP while the LG is off, which mustn't be given the LG's mode.
const lgByModel = () =>
  monitors().find((each) => monitorPath(each.device).includes(LG_MODEL));

// What Windows' codes from setting a display's mode mean, for the user.
const MODE_REFUSALS: Record<number, string> = {
  1: 'Windows needs a restart to change it.',
  [-2]: "the LG doesn't take that mode.",
};

const inputPort: Pick<
  WindowsPort,
  | 'lgBounds'
  | 'click'
  | 'typeText'
  | 'pressKey'
  | 'sendKeys'
  | 'isKeyDown'
  | 'scroll'
  | 'pressLeft'
  | 'moveCursor'
  | 'releaseLeft'
  | 'programInFront'
  | 'setLgResolution'
> = {
  // Without its device name. (`...rest`: every field but those named.)
  lgBounds: () => {
    const lg = lgMonitor();
    if (!lg) {
      return undefined;
    }
    const { device: _device, work: _work, ...bounds } = lg;
    return bounds;
  },
  setLgResolution: async (width, height, refreshRate) => {
    const lg = lgByModel();
    if (!lg) {
      return "the LG isn't on the desktop.";
    }
    const code = setDisplayMode(lg.device, width, height, refreshRate);
    if (code !== 0) {
      return MODE_REFUSALS[code] ?? `Windows refused (code ${code}).`;
    }
    // The monitor can go dark for a moment while it changes.
    for (let waited = 0; waited < 5000; waited += 100) {
      const now = lgByModel();
      if (now?.width === width && now.height === height) {
        return undefined;
      }
      await sleep(100);
    }
    return "the LG didn't show the new resolution within 5 seconds.";
  },
  // The waits are the picture trial's (from Hermit Purple): long enough for
  // a program to see the hover before the press, and the press before the
  // release.
  click: async (x, y, button) => {
    moveCursorTo(x, y);
    await sleep(30);
    mouseButton(button, true);
    await sleep(50);
    mouseButton(button, false);
  },
  typeText: (text) => warnIfBlocked('typing', typeUnicode(text)),
  pressKey: (key, times) =>
    warnIfBlocked(key, pressVirtualKey(VIRTUAL_KEYS[key], times)),
  sendKeys: (presses) => warnIfBlocked('keys', sendKeyPresses(presses)),
  isKeyDown,
  scroll: (x, y, notches) => {
    moveCursorTo(x, y);
    turnWheel(notches * NOTCH);
  },
  pressLeft: async (x, y) => {
    moveCursorTo(x, y);
    await sleep(30);
    mouseButton('left', true);
  },
  moveCursor: (x, y) => moveCursorTo(x, y),
  releaseLeft: (x, y) => {
    moveCursorTo(x, y);
    mouseButton('left', false);
  },
  // The file's name, without its folder or `.exe`.
  programInFront: () =>
    programInFront()
      ?.split('\\')
      .pop()
      ?.replace(/\.exe$/i, ''),
};

// One process as LIST_PROCESSES prints it.
interface Listed {
  i: number;
  p: number;
  x: string | null;
  c: string | null;
  t: number;
  m?: number;
}

// File Explorer's windows' class (the taskbar's is Shell_TrayWnd, the
// desktop's Progman or WorkerW, all explorer.exe's too).
const EXPLORER_CLASS = 'CabinetWClass';

// How long File Explorer's search box has to take focus after Ctrl+E.
const SEARCH_FOCUS_MS = 600;

// The File Explorer window in focus, or undefined.
const explorerInFocus = () => {
  const root = foregroundRoot();
  return root !== 0 && windowClassName(root) === EXPLORER_CLASS
    ? root
    : undefined;
};

const isFolder = (folder: string) => {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
};

/**
 * The real port; `discordApiFile` is where Discord's local API's app and
 * token are kept (`discord-api.json` in the data folder), without which
 * Discord's call says it isn't set up.
 */
export const realWindowsPort = ({
  discordApiFile,
}: { discordApiFile?: string } = {}): RealWindowsPort => {
  const discordCalls =
    discordApiFile === undefined
      ? undefined
      : discordApi({ file: discordApiFile });
  const powerShell = powerShellSession();
  // A second one for media sessions and File Explorer's windows, so a slow
  // one never holds up the process list (asked every 2 s).
  const mediaShell = powerShellSession();
  const askMedia = (command: string, what: string) =>
    mediaShell.ask(command).catch((error: unknown) => {
      console.error(`${what} went wrong:`, error);
      return '';
    });
  // A third for Discord's buttons, which can take a few seconds (UI
  // Automation over Discord's whole window), and Crunchyroll's menu.
  const uiShell = powerShellSession();
  const askUi = (command: string, what: string, answerMs?: number) =>
    uiShell.ask(command, answerMs).catch((error: unknown) => {
      console.error(`${what} went wrong:`, error);
      return '';
    });
  // What Discord's local API answers; undefined without it, or when it
  // went wrong.
  const fromDiscordApi = async <T>(
    ask: (api: DiscordApi) => Promise<T | undefined>,
  ) => {
    try {
      return discordCalls && (await ask(discordCalls));
    } catch (error) {
      console.error("Discord's API couldn't be read:", error);
      return undefined;
    }
  };
  // One of Discord's menu's actions through its local API; undefined for
  // one that takes its buttons (Go Live, the status, or any without the
  // API). Rejects when Discord says no.
  const byDiscordApi = async (
    action: DiscordAction,
    channel?: VoiceChannelSeen,
  ) => {
    if (!discordCalls) {
      return undefined;
    }
    if (action === 'mute' || action === 'deafen') {
      const voice = await discordCalls.toggle(action);
      return voice && { voice };
    }
    if (action === 'disconnect') {
      const left = await discordCalls.join(null);
      return (
        left && {
          notice:
            left === 'done'
              ? 'Left the voice channel'
              : "Discord isn't in a voice channel",
        }
      );
    }
    const id = channel && channelIdOf(channel.link);
    if (action === 'reconnect' && channel && id !== undefined) {
      const joined = await discordCalls.join(id);
      return (
        joined && {
          notice:
            joined === 'already' ? `Already in ${channel.channel}` : undefined,
        }
      );
    }
    return undefined;
  };
  const mover = windowMover(lgMonitor, async (hwnd, on) => {
    const answer = await askUi(
      discordFullScreenCommand(hwnd, on),
      `Discord's stream ${on ? 'into' : 'out of'} full screen`,
    );
    if (/missing/.test(answer)) {
      console.error(`Discord's stream's full screen: ${answer.trim()}`);
    }
    if (/^stuck\s*$/m.test(answer)) {
      return 'stuck';
    }
    return /^ok\s*$/m.test(answer) ? 'pressed' : 'none';
  });
  const streams = discordStreams({
    // Watching several streams waits for each to start.
    ask: (call, what) =>
      askUi(discordCallCommand(call), what, STREAMS_ANSWER_MS),
    callNames: () => fromDiscordApi((api) => api.callNames()),
    bringForward: mover.bringDiscordForward,
  });
  return {
    // explorer.exe is also the taskbar and the desktop, which aren't apps.
    focusedProgram: () => {
      const exe = programInFront();
      if (!exe) {
        return undefined;
      }
      const name = path.win32.basename(exe).replace(/\.exe$/i, '');
      if (name.toLowerCase() === 'explorer' && !explorerInFocus()) {
        return undefined;
      }
      return name.toLowerCase() === 'chrome' &&
        isCrunchyroll(windowTitle(foregroundRoot()))
        ? { name, exe, site: 'crunchyroll' }
        : { name, exe };
    },
    // In the front-most Chrome window showing Crunchyroll.
    crunchyroll: async (pick) => {
      const window = topLevelWindows().find(
        ({ exe, title }) =>
          exe !== null &&
          nameOf(exe).toLowerCase() === 'chrome' &&
          isCrunchyroll(title),
      );
      if (!window) {
        return undefined;
      }
      const answer = await askUi(
        crunchyrollCommand(window.hwnd, pick),
        "Crunchyroll's dubs and subtitles",
      );
      const tracks = crunchyrollTracksIn(answer);
      if (!tracks && !/noPlayer/.test(answer)) {
        console.error(`Crunchyroll's dubs and subtitles: ${answer.trim()}`);
      }
      return tracks;
    },
    explorerFolder: async () => {
      const hwnd = explorerInFocus();
      if (hwnd === undefined) {
        return undefined;
      }
      const answer = await askMedia(
        explorerFolderCommand(hwnd),
        "Reading File Explorer's folder",
      );
      const folder = folderIn(answer);
      if (answer.includes('error ')) {
        console.error(
          `File Explorer's folder couldn't be read: ${answer.trim()}`,
        );
      }
      return folder && isFolder(folder) ? folder : undefined;
    },
    openInExplorer: async (folder) => {
      const hwnd = explorerInFocus();
      if (hwnd !== undefined) {
        const answer = await askMedia(
          openInExplorerCommand(hwnd, folder),
          'Opening a folder in File Explorer',
        );
        if (/^ok$/m.test(answer)) {
          return true;
        }
        console.error(`File Explorer didn't open ${folder}: ${answer.trim()}`);
      }
      return startDetached(
        path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'),
        [folder],
      );
    },
    showInExplorer: async (file) => {
      const hwnd = explorerInFocus();
      if (hwnd !== undefined) {
        const answer = await askMedia(
          showInExplorerCommand(hwnd, file),
          'Showing a file in File Explorer',
        );
        if (/^ok/m.test(answer)) {
          return true;
        }
        console.error(`File Explorer didn't show ${file}: ${answer.trim()}`);
      }
      // `/select,` then the file: File Explorer's own way to show one.
      return startDetached(
        path.join(process.env.SystemRoot ?? 'C:\\Windows', 'explorer.exe'),
        ['/select,', file],
      );
    },
    folderExists: isFolder,
    // Discord's local API's answers, or its buttons' without it.
    discordVoice: async () =>
      (await fromDiscordApi((api) => api.voice())) ??
      voiceIn(await askUi(discordStateCommand(), "Reading Discord's state")),
    hushDiscord: async () => (await discordCalls?.hush()) ?? false,
    unhushDiscord: async () => discordCalls?.unhush(),
    discordPanel: async () => {
      const info = await fromDiscordApi((api) => api.panel());
      if (!info) {
        return panelIn(
          await askUi(discordPanelCommand(), "Reading Discord's panel"),
        );
      }
      if (!info.voice) {
        return info;
      }
      const live = liveIn(
        await askUi(discordLiveCommand(), 'Reading whether Discord is live'),
      );
      return { ...info, voice: { ...info.voice, live } };
    },
    mediaSessions: async () =>
      sessionsIn(
        await mediaShell.ask(listSessionsCommand()).catch((error: unknown) => {
          console.error("Windows' media sessions couldn't be read:", error);
          return '';
        }),
      ),
    discord: async (action, channel) => {
      try {
        const done = await byDiscordApi(action, channel);
        if (done) {
          return done;
        }
      } catch (error) {
        // Not tried again by its buttons: Discord may have done it, and
        // then they'd undo it.
        console.error(`Discord's ${action} went wrong:`, error);
        const why = error instanceof Error ? `: ${error.message}` : '';
        return { notice: `Discord's ${action} went wrong${why}` };
      }
      const command = discordCommand(action, channel);
      if (command === undefined) {
        return { notice: "Iris can't open that voice channel" };
      }
      const answer = await askUi(command, `Discord's ${action}`);
      if (/error|missing/.test(answer)) {
        console.error(`Discord's ${action}: ${answer.trim()}`);
      }
      return {
        notice: discordNotice(action, answer),
        voice: /^state /m.test(answer) ? voiceIn(answer) : undefined,
      };
    },
    chromeGpu: () => readGpuSetting(localStateFile(process.env)),
    setChromeGpu: (on) => writeGpuSetting(localStateFile(process.env), on),
    explorerSelection: async () => {
      const hwnd = explorerInFocus();
      if (hwnd === undefined) {
        return undefined;
      }
      const answer = await askMedia(
        explorerSelectionCommand(hwnd),
        "Reading File Explorer's selection",
      );
      if (answer.includes('error ')) {
        console.error(
          `File Explorer's selection couldn't be read: ${answer.trim()}`,
        );
      }
      return filesIn(answer);
    },
    toExplorerSearch: async () => {
      if (explorerInFocus() === undefined) {
        return;
      }
      const where = await askMedia(
        keyboardFocusCommand(),
        "Reading File Explorer's keyboard focus",
      );
      // Already in a text box, or it couldn't be told: typed where it is.
      if (!/^other$/m.test(where)) {
        if (where.includes('error ')) {
          console.error(
            `File Explorer's keyboard focus couldn't be read: ${where.trim()}`,
          );
        }
        return;
      }
      warnIfBlocked('Ctrl+E', sendKeyPresses(pressesWith(['ctrl'], 0x45)));
      // The search box takes focus a moment later; text typed before then
      // would pick files in the list instead.
      await askMedia(
        waitForTextBoxCommand(SEARCH_FOCUS_MS),
        "Waiting for File Explorer's search box",
      );
    },
    appVolume: async (what) => {
      const program = programInFront()
        ?.split('\\')
        .pop()
        ?.replace(/\.exe$/i, '');
      if (!program) {
        return 'Nothing is in focus to change the volume of';
      }
      const answer = await mediaShell
        .ask(appVolumeCommand(program, what))
        .catch((error: unknown) => {
          console.error("An app's volume couldn't be changed:", error);
          return '';
        });
      if (answer.includes('error ')) {
        console.error(`An app's volume couldn't be changed: ${answer.trim()}`);
      }
      return volumeNotice(program, answer);
    },
    playPause: async () => {
      const program = programInFront()
        ?.split('\\')
        .pop()
        ?.replace(/\.exe$/i, '');
      if (!program) {
        return 'Nothing is in focus to play or pause';
      }
      if (playPauseWay(program) === 'vlcRemote') {
        // VLC's rc `pause`, which toggles (the VLC panel's play/pause).
        const answer = await withVlc((ask) => ask(['pause']));
        return answer === 'noVlc'
          ? "VLC isn't answering (its remote control may be off)"
          : undefined;
      }
      const answer = await mediaShell
        .ask(togglePlayPauseCommand(program))
        .catch((error: unknown) => {
          console.error("Windows' media sessions couldn't be asked:", error);
          return '';
        });
      if (/done|refused/.test(answer)) {
        return undefined;
      }
      // Chrome registers a media session only while a page has media; with
      // none, YouTube's own play/pause key.
      if (program.toLowerCase() === 'chrome') {
        warnIfBlocked('K', pressVirtualKey(0x4b, 1));
        return undefined;
      }
      return `${program} has nothing to play or pause`;
    },
    skip: async (skip) => {
      const program = programInFront()
        ?.split('\\')
        .pop()
        ?.replace(/\.exe$/i, '');
      if (!program) {
        return 'Nothing is in focus to skip in';
      }
      if (playPauseWay(program) === 'vlcRemote') {
        return (await skipInVlc(skip))
          ? undefined
          : "VLC isn't answering (its remote control may be off)";
      }
      // Back to the start through the app's media session if it can: it
      // works wherever its focus is, and on Crunchyroll, which has no Home
      // key (tried, 2026-12-10).
      if (skip === 'restart') {
        const answer = await askMedia(
          restartCommand(program),
          'Going back to the start',
        );
        if (answer.includes('done')) {
          return undefined;
        }
      }
      const front = foregroundRoot();
      // Past the intro: Crunchyroll's own skip prompt, while it shows (VLC's
      // next chapter is above); there's no key for it anywhere else.
      if (skip === 'skipIntro') {
        if (
          program.toLowerCase() !== 'chrome' ||
          !isCrunchyroll(windowTitle(front))
        ) {
          return 'Skipping the intro works in VLC and Crunchyroll';
        }
        const answer = await askUi(
          crunchyrollSkipCommand(front),
          "Crunchyroll's Skip Intro",
        );
        return /^ok\s*$/m.test(answer)
          ? undefined
          : 'Not in the opening or credits';
      }
      // Crunchyroll's next episode, by its player's own button, which works
      // wherever the page's focus is.
      if (
        skip === 'nextMedia' &&
        program.toLowerCase() === 'chrome' &&
        isCrunchyroll(windowTitle(front))
      ) {
        const answer = await askUi(
          crunchyrollNextCommand(front),
          "Crunchyroll's next episode",
        );
        return /^ok\s*$/m.test(answer)
          ? undefined
          : 'Crunchyroll has no next episode here';
      }
      // What's next, in an app that isn't a web browser: through its media
      // session, since Shift+N is for web pages' players.
      if (skip === 'nextMedia' && !browserOf(program)) {
        const answer = await askMedia(
          skipNextCommand(program),
          'Skipping to what is next',
        );
        return answer.includes('done')
          ? undefined
          : `${program} has nothing to skip to`;
      }
      warnIfBlocked(skip, sendKeyPresses(pressesForSkip(skip)));
      return undefined;
    },
    listProcesses: async (): Promise<ProcessInfo[]> => {
      const listed = JSON.parse(
        await powerShell.ask(LIST_PROCESSES),
      ) as Listed[];
      return listed.map(({ i, p, x, c, t, m }) => ({
        id: i,
        parentId: p,
        path: x ?? undefined,
        commandLine: c ?? undefined,
        created: t,
        ...(typeof m === 'number' && { memoryMiB: m }),
      }));
    },
    gpuMemoryByProcess: async () => {
      const held = new Map<number, number>();
      try {
        const rows = JSON.parse(await powerShell.ask(GPU_BY_PROCESS)) as {
          n?: unknown;
          d?: unknown;
        }[];
        for (const { n, d } of rows) {
          // A row is one process on one graphics adapter:
          // `pid_<id>_luid_..._phys_0`. A process's rows are added up.
          const id = typeof n === 'string' && /^pid_(\d+)_/.exec(n)?.[1];
          if (id && typeof d === 'number') {
            held.set(Number(id), (held.get(Number(id)) ?? 0) + d);
          }
        }
      } catch {
        // Windows can't say (no such counters, or its PowerShell ended):
        // nothing known.
      }
      return held;
    },
    startCommand,
    runCheck,
    iconPng,
    memoryUse,
    cpuPercent,
    closeWindowsOf: async (processIds) => {
      const windows = shownWindowsOf(processIds);
      for (const hwnd of windows) {
        closeWindow(hwnd);
      }
      return windows.length;
    },
    // Not `taskkill`: it takes only ids, and its `/T` follows parent ids
    // that may belong to an earlier owner; each process is checked as it's
    // ended instead.
    forceKill: async (processes) => {
      for (const { id, created } of processes) {
        terminateIfSame(id, created);
      }
    },
    close: () => {
      powerShell.close();
      mediaShell.close();
      uiShell.close();
      discordCalls?.close();
    },
    discordCall: async (approve) =>
      discordCalls
        ? discordCalls.call(approve)
        : { state: 'notSetUp', channel: null, people: [] },
    setDiscordPerson: async (id, change) =>
      discordCalls
        ? discordCalls.setPerson(id, change)
        : { state: 'notSetUp', channel: null, people: [] },
    discordStreams: streams.list,
    discordStreamsDo: streams.act,
    setDiscordStream: streams.setVolume,
    // `...`: the Tailscale half's two functions, copied in; T3 Code's; and
    // the picture's mouse and keyboard.
    ...tailscalePort,
    ...t3Code(),
    ...claudeCheck(),
    ...inputPort,
    ...mover,
    ...protonVpnPort,
    ...qbittorrentPort,
    vlcOpenFile,
    vlcPlayback,
    reopenVlcAt,
    playInVlc,
    vlcState,
    vlcTrack: setVlcTrack,
    vlcButton: pressVlcButton,
    playVideosInVlc,
  };
};
