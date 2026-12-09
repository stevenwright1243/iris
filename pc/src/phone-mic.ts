// The phone's mic (.scratch/phone-mic/spec.md): while the phone sends it,
// the picture helper plays it into Steam's virtual mic (mic.rs), and this
// makes that mic Windows' default mic, and the Pebble its speakers, by the
// Voice tools' tools/voice/voice-mic.ps1, which keeps the devices from
// before and puts them back.
import { execFile } from 'node:child_process';

/** Switches Windows' devices for the phone's mic. */
export interface PhoneMic {
  /**
   * On: the virtual mic becomes the default mic. Off: the devices from
   * before come back, if the virtual mic is still the default. Resolves
   * with a problem in words for the user, or undefined. Never rejects;
   * calls run one at a time, in order.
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

/** The phone's mic, switched by `run` (voice-mic.ps1). */
export const scriptPhoneMic = (run: RunScript): PhoneMic => {
  let last: Promise<unknown> = Promise.resolve();
  const switchTo = async (on: boolean) => {
    const args = [on ? '-SwitchOn' : '-Restore', '-VirtualMic', STEAM_MIC];
    const { code, lastLine } = await run(args).catch((error: unknown) => ({
      code: 1,
      lastLine: String(error),
    }));
    console.log(`The phone's mic ${on ? 'on' : 'off'}: ${lastLine}`);
    if (code === 0) {
      return undefined;
    }
    return lastLine === ''
      ? `Windows' mic couldn't be switched ${on ? 'to' : 'back from'} the phone's.`
      : withoutTime(lastLine);
  };
  return {
    switchTo: (on) => {
      const next = last.then(() => switchTo(on));
      last = next;
      return next;
    },
  };
};
