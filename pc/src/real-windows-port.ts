// The real Windows port (see windows-port.ts). This is its core half and the
// putting together of the parts; each app's part is in its own folder
// (apps/<app>/<app>-port.ts, and media-port.ts), and the Tailscale, T3 Code
// and Claude Code halves in tailscale.ts, t3-code.ts and claude-check.ts.
// Iris only reads from Tailscale; it never changes a Tailscale setting.
// The process list comes from Windows' `Win32_Process`, read by one hidden
// PowerShell kept running (powershell-session.ts; about 60 ms a look on this
// PC; a fresh PowerShell each time would cost about 270 ms). The picture's
// clicks and typing are Windows' own SendInput (win32.ts), as the real mouse
// and keyboard.
import { runRouter } from './agent-routing';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeCheck } from './claude-check';
import { t3Code } from './t3-code';
import { tailscalePort } from './tailscale';
import {
  closeWindow,
  currentDisplayMode,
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
  setWholeDisplayMode,
  shownWindowsOf,
  terminateIfSame,
  turnWheel,
  typeUnicode,
  windowTitle,
} from './win32';
import { warnIfBlocked } from './blocked-input';
import { isCrunchyroll } from './apps/crunchyroll/crunchyroll';
import { realChromePort } from './apps/chrome/chrome-port';
import { realCrunchyrollPort } from './apps/crunchyroll/crunchyroll-port';
import {
  pressDiscordStreamFullScreen,
  realDiscordPort,
} from './apps/discord/discord-port';
import {
  explorerInFocus,
  realExplorerPort,
} from './apps/explorer/explorer-port';
import { realProtonVpnPort } from './apps/proton-vpn/proton-vpn-port';
import { realQbittorrentPort } from './apps/qbittorrent/qbittorrent-port';
import { realVlcPort } from './apps/vlc/vlc-port';
import { realMediaPort } from './media-port';
import { powerShellSession, quietAsk } from './powershell-session';
import { otherMonitor, windowMover } from './window-mover';
import type {
  KeyName,
  ProcessInfo,
  WindowsCorePort,
  WindowsPort,
} from './windows-port';

/** The real port, plus ending the PowerShell it keeps (when the app quits). */
export type RealWindowsPort = WindowsPort & { close(): void };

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
  | 'hpDisplay'
  | 'monitorBounds'
  | 'setDisplayMode'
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
  hpDisplay: () => {
    const hp = otherMonitor();
    const mode = hp && currentDisplayMode(hp.device);
    return hp && mode ? { device: hp.device, mode } : undefined;
  },
  monitorBounds: (device) => {
    const found = monitors().find((each) => each.device === device);
    if (!found) {
      return undefined;
    }
    const { device: _device, work: _work, ...bounds } = found;
    return bounds;
  },
  // As `setLgResolution`, for turning the HP as it becomes the active
  // monitor, and back.
  setDisplayMode: async (device, mode) => {
    const code = setWholeDisplayMode(device, mode);
    if (code !== 0) {
      return code === -2
        ? "the HP doesn't take that mode."
        : (MODE_REFUSALS[code] ?? `Windows refused (code ${code}).`);
    }
    for (let waited = 0; waited < 5000; waited += 100) {
      const now = monitors().find((each) => each.device === device);
      if (now?.width === mode.width && now.height === mode.height) {
        return undefined;
      }
      await sleep(100);
    }
    return "the HP didn't show its new size within 5 seconds.";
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

/**
 * The real port; `discordApiFile` is where Discord's local API's app and
 * token are kept (`discord-api.json` in the data folder), without which
 * Discord's call says it isn't set up.
 */
export const realWindowsPort = ({
  discordApiFile,
}: { discordApiFile?: string } = {}): RealWindowsPort => {
  const powerShell = powerShellSession();
  // A second one for media sessions and File Explorer's windows, so a slow
  // one never holds up the process list (asked every 2 s).
  const mediaShell = powerShellSession();
  const askMedia = quietAsk(mediaShell);
  // A third for Discord's buttons, which can take a few seconds (UI
  // Automation over Discord's whole window), and Crunchyroll's menu.
  const uiShell = powerShellSession();
  const askUi = quietAsk(uiShell);
  // The active monitor (GLOSSARY.md): the one the monitor switch names while
  // it's on the desktop, else the LG. The window mover acts on it; the LG's own
  // calls (`lgBounds`, `setLgResolution`) stay on the LG.
  let activeDevice: string | undefined;
  const activeMonitor = () =>
    monitors().find((each) => each.device === activeDevice) ?? lgMonitor();
  const mover = windowMover(activeMonitor, pressDiscordStreamFullScreen(askUi));
  // `close` ends what Discord's part keeps, so it's taken out of its part.
  const { close: closeDiscord, ...discord } = realDiscordPort({
    discordApiFile,
    askUi,
    bringDiscordForward: mover.bringDiscordForward,
  });
  // The core half: Windows itself, as far as it isn't one app's.
  const core: WindowsCorePort = {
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
    // `...`: the Tailscale half's three functions, copied in; T3 Code's and
    // Claude Code's; the picture's mouse and keyboard; and the LG's window
    // mover.
    ...tailscalePort,
    runRouter,
    ...t3Code(),
    ...claudeCheck(),
    ...inputPort,
    ...mover,
    setActiveMonitor: (device) => {
      activeDevice = device;
    },
  };
  return {
    ...core,
    // The apps' parts, each in its own folder.
    ...realChromePort(),
    ...realCrunchyrollPort({ askUi }),
    ...discord,
    ...realExplorerPort({ askMedia }),
    ...realMediaPort({
      mediaShell,
      askMedia,
      askUi,
      programInFront: inputPort.programInFront,
    }),
    ...realProtonVpnPort(),
    ...realQbittorrentPort(),
    ...realVlcPort(),
    close: () => {
      powerShell.close();
      mediaShell.close();
      uiShell.close();
      closeDiscord();
    },
  };
};
