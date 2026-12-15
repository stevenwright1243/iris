// The phone's mic (.scratch/phone-mic/spec.md): while the phone sends it,
// the picture helper plays it into Steam's virtual mic (mic.rs), and this
// sets Discord's own mic to that virtual mic and Discord's speaker to
// Windows' default speakers (what the helper captures, so the phone hears
// the call), through Discord's local API; then puts back what Discord had.
// Windows' own defaults are left alone (the user's choice, 2026-12-15:
// switching them made the PC's devices jump about, and Discord, set to the
// Arctis by name, didn't follow them, so the phone's mic went unheard).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { readSaved, writeSaved } from './app-data';
import type { DiscordDevices } from './apps/discord/discord-api';
import type { WindowsPort } from './windows-port';

/** Switches Discord to the phone's mic and back. */
export interface PhoneMic {
  /**
   * On: Discord hears the phone's mic and plays where the phone hears it.
   * Off: Discord's devices from before come back, each one only if it's
   * still the one Iris set. Resolves with a problem in words for the user,
   * or undefined. Never rejects; calls run one at a time, in order.
   */
  switchTo(on: boolean): Promise<string | undefined>;
}

/** The capture end of Steam's virtual mic (a pattern: Windows may number it). */
export const STEAM_MIC = 'Microphone (*Steam Streaming Microphone)';

/** What a run of the script left: its exit code and its last line. */
export interface ScriptRun {
  code: number;
  lastLine: string;
}

/** Runs voice-mic.ps1 with `args`. */
export type RunScript = (args: string[]) => Promise<ScriptRun>;

/** voice-mic.ps1 at `script`, run by Windows PowerShell, hidden. */
export const powerShellScript =
  (script: string): RunScript =>
  (args) =>
    new Promise((resolve) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          script,
          ...args,
        ],
        { windowsHide: true, timeout: 30_000 },
        (error, stdout, stderr) => {
          const lines = `${stdout}\n${stderr}`
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line !== '');
          const code =
            error === null
              ? 0
              : typeof error.code === 'number'
                ? error.code
                : 1;
          resolve({ code, lastLine: lines.at(-1) ?? '' });
        },
      );
    });

// The script's lines start with the time ("2026-12-09 00:26:26 ..."): the
// user gets the rest.
const withoutTime = (line: string) =>
  line.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /, '');

// The two device ids in -Prepare's last line, or undefined.
const preparedIn = (line: string): DiscordDevices | undefined => {
  try {
    const { mic, speaker } = JSON.parse(line) as Record<string, unknown>;
    return typeof mic === 'string' && typeof speaker === 'string'
      ? { input: mic, output: speaker }
      : undefined;
  } catch {
    return undefined;
  }
};

const devicesIn = (value: unknown): DiscordDevices | undefined => {
  const { input, output } = (value ?? {}) as Record<string, unknown>;
  return typeof input === 'string' && typeof output === 'string'
    ? { input, output }
    : undefined;
};

const WHY_NOT_DISCORD =
  "Discord isn't open, or Iris isn't connected to it (open Discord's menu on the Picture page to connect), so Discord can't hear your phone's mic.";

export interface PhoneMicOptions {
  /** Runs voice-mic.ps1. */
  run: RunScript;
  /** Discord's devices, through its local API. */
  discord: Pick<WindowsPort, 'discordDevices' | 'setDiscordDevices'>;
  /**
   * `discord-devices.json` in the data folder: Discord's devices from
   * before (`before`) and the ones Iris set (`set`), kept until they're
   * put back, so a PC app that ended with them switched puts them back
   * when it starts.
   */
  file: string;
  /**
   * `voice-devices.json` in the data folder, where the Voice tools keep
   * Windows' devices from before: while it's there, mic off also runs
   * voice-mic.ps1 -Restore for Steam's mic, putting back what the PC app
   * switched in Windows before 2026-12-15.
   */
  windowsFile: string;
}

/** The phone's mic, switched in Discord. */
export const discordPhoneMic = ({
  run,
  discord,
  file,
  windowsFile,
}: PhoneMicOptions): PhoneMic => {
  const switchOn = async () => {
    const { code, lastLine } = await run([
      '-Prepare',
      '-VirtualMic',
      STEAM_MIC,
    ]).catch((error: unknown) => ({ code: 1, lastLine: String(error) }));
    const wanted = code === 0 ? preparedIn(lastLine) : undefined;
    if (!wanted) {
      console.log(`The phone's mic on: ${lastLine}`);
      return lastLine === '' || code === 0
        ? "Steam's virtual mic couldn't be readied for the phone's mic."
        : withoutTime(lastLine);
    }
    const now = await discord.discordDevices();
    if (!now) {
      console.log("The phone's mic on: Discord's API isn't there");
      return WHY_NOT_DISCORD;
    }
    // Kept before Discord is touched, so it can be put back even if Iris
    // ends next. A switch that was never put back (the PC app ended first)
    // keeps its `before`: that's what the user had.
    const kept = readSaved(file);
    const before = devicesIn(kept.before) ?? now;
    writeSaved(file, { ...kept, before, set: wanted });
    const after = await discord.setDiscordDevices(wanted);
    console.log(
      `The phone's mic on: Discord's mic ${now.input} -> ${after?.input}, speaker ${now.output} -> ${after?.output}`,
    );
    if (after?.input !== wanted.input) {
      return "Discord didn't take your phone's mic as its mic.";
    }
    if (after.output !== wanted.output) {
      return "Discord didn't take Windows' speakers as its own, so you may not hear the call on your phone.";
    }
    return undefined;
  };

  const switchOff = async () => {
    if (fs.existsSync(windowsFile)) {
      const { lastLine } = await run([
        '-Restore',
        '-VirtualMic',
        STEAM_MIC,
      ]).catch((error: unknown) => ({ lastLine: String(error) }));
      console.log(`The phone's mic off, Windows' devices: ${lastLine}`);
    }
    if (!fs.existsSync(file)) {
      return undefined;
    }
    const kept = readSaved(file);
    const before = devicesIn(kept.before);
    const set = devicesIn(kept.set);
    if (!before || !set) {
      fs.rmSync(file, { force: true });
      return undefined;
    }
    const now = await discord.discordDevices();
    if (!now) {
      // Kept for the next try (Discord keeps its devices while closed).
      console.log(
        "The phone's mic off: Discord's API isn't there, so its devices wait",
      );
      return undefined;
    }
    // Each side back only if it's still what Iris set: one the user picked
    // since stays.
    const back: Partial<DiscordDevices> = {
      ...(now.input === set.input && { input: before.input }),
      ...(now.output === set.output && { output: before.output }),
    };
    if (back.input !== undefined || back.output !== undefined) {
      await discord.setDiscordDevices(back);
    }
    fs.rmSync(file, { force: true });
    console.log(
      `The phone's mic off: Discord's mic ${back.input ?? `left on ${now.input}`}, speaker ${back.output ?? `left on ${now.output}`}`,
    );
    return undefined;
  };

  const switchTo = async (on: boolean) => {
    try {
      return await (on ? switchOn() : switchOff());
    } catch (error) {
      console.error(`The phone's mic ${on ? 'on' : 'off'}:`, error);
      const reason = error instanceof Error ? error.message : String(error);
      return `Discord couldn't be switched ${on ? 'to' : 'back from'} your phone's mic: ${reason}`;
    }
  };

  // Each switch waits for the one before (a chain of promises), so an off
  // right after an on can't overtake it.
  let last: Promise<unknown> = Promise.resolve();
  return {
    switchTo: (on) => {
      const next = last.then(() => switchTo(on));
      last = next;
      return next;
    },
  };
};
