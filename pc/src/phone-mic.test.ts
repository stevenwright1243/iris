// The phone's mic: what it asks voice-mic.ps1 (a fake run here), what it
// tells the user, and that switches run one at a time, in order.
import { describe, expect, it } from 'vitest';
import { type ScriptRun, scriptPhoneMic, STEAM_MIC } from './phone-mic';

describe("the phone's mic", () => {
  it("switches Windows to Steam's virtual mic, and back", async () => {
    const runs: string[][] = [];
    const mic = scriptPhoneMic(async (args) => {
      runs.push(args);
      return { code: 0, lastLine: '2026-12-09 00:00:00 Mic on: ...' };
    });
    expect(await mic.switchTo(true)).toBeUndefined();
    expect(await mic.switchTo(false)).toBeUndefined();
    expect(runs).toEqual([
      ['-SwitchOn', '-VirtualMic', STEAM_MIC],
      ['-Restore', '-VirtualMic', STEAM_MIC],
    ]);
  });

  it("says the script's last line, without its time, when it fails", async () => {
    const mic = scriptPhoneMic(async () => ({
      code: 2,
      lastLine: "2026-12-09 00:00:00 Steam's virtual mic isn't on this PC.",
    }));
    expect(await mic.switchTo(true)).toBe(
      "Steam's virtual mic isn't on this PC.",
    );
  });

  it("says what failed when the script couldn't run", async () => {
    const mic = scriptPhoneMic(() => Promise.reject(new Error('no shell')));
    expect(await mic.switchTo(false)).toBe('Error: no shell');
    const silent = scriptPhoneMic(async () => ({ code: 1, lastLine: '' }));
    expect(await silent.switchTo(true)).toBe(
      "Windows' mic couldn't be switched to the phone's.",
    );
  });

  it('runs one switch at a time, in order', async () => {
    const order: string[] = [];
    let finishFirst: (run: ScriptRun) => void = () => {};
    let calls = 0;
    const mic = scriptPhoneMic((args) => {
      calls += 1;
      order.push(`start ${args[0]}`);
      if (calls === 1) {
        return new Promise((resolve) => {
          finishFirst = (run) => {
            order.push(`end ${args[0]}`);
            resolve(run);
          };
        });
      }
      order.push(`end ${args[0]}`);
      return Promise.resolve({ code: 0, lastLine: '' });
    });
    const on = mic.switchTo(true);
    const off = mic.switchTo(false);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual(['start -SwitchOn']);
    finishFirst({ code: 0, lastLine: '' });
    await Promise.all([on, off]);
    expect(order).toEqual([
      'start -SwitchOn',
      'end -SwitchOn',
      'start -Restore',
      'end -Restore',
    ]);
  });
});
