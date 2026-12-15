// The phone's mic: what it asks voice-mic.ps1 (a fake run here), what it
// sets in Discord (a fake of the Windows port's Discord part) and puts back,
// what it tells the user, and that switches run one at a time, in order.
// Its files are in this test's own temporary folder (test-data-folder.ts).
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiscordDevices } from './apps/discord/discord-api';
import {
  discordPhoneMic,
  type RunScript,
  type ScriptRun,
  STEAM_MIC,
} from './phone-mic';

// Device ids as Windows and Discord give them (read off the user's PC,
// 2026-12-15).
const STEAM = '{0.0.1.00000000}.{d97eb365-602c-4d2d-b965-da30c6ee714f}';
const ARCTIS_MIC = '{0.0.1.00000000}.{24d283f3-04b1-4f07-926d-df01a6616cea}';
const PEBBLE = '{0.0.0.00000000}.{33b880f1-96ef-4702-ae0d-f862783516e3}';
const ARCTIS = '{0.0.0.00000000}.{e4c469b2-c44f-4e2f-86c5-409d33599094}';
const DUALSENSE = '{0.0.0.00000000}.{0b20bc6c-2080-41ed-99ea-d8ba22f0d038}';

const PREPARED: ScriptRun = {
  code: 0,
  lastLine: `{"speaker":"${PEBBLE}","mic":"${STEAM}"}`,
};

let folder: string;
let file: string;
let windowsFile: string;
// Discord's devices (undefined: Discord isn't open), and each set asked of it.
let discord: DiscordDevices | undefined;
let sets: Partial<DiscordDevices>[];
let runs: string[][];

beforeEach(() => {
  folder = process.env.IRIS_DATA_DIR ?? '';
  file = path.join(folder, 'discord-devices.json');
  windowsFile = path.join(folder, 'voice-devices.json');
  discord = { input: ARCTIS_MIC, output: ARCTIS };
  sets = [];
  runs = [];
});

const makeMic = (
  run: RunScript = async (args) => {
    runs.push(args);
    return args[0] === '-Prepare' ? PREPARED : { code: 0, lastLine: '' };
  },
) =>
  discordPhoneMic({
    run,
    discord: {
      discordDevices: async () => discord,
      setDiscordDevices: async (devices) => {
        sets.push(devices);
        if (discord) {
          discord = { ...discord, ...devices };
        }
        return discord;
      },
    },
    file,
    windowsFile,
  });

describe("the phone's mic", () => {
  it("sets Discord's mic to Steam's and its speaker to Windows', and puts back what it had", async () => {
    const mic = makeMic();
    expect(await mic.switchTo(true)).toBeUndefined();
    expect(discord).toEqual({ input: STEAM, output: PEBBLE });
    expect(runs).toEqual([['-Prepare', '-VirtualMic', STEAM_MIC]]);
    expect(await mic.switchTo(false)).toBeUndefined();
    expect(discord).toEqual({ input: ARCTIS_MIC, output: ARCTIS });
    expect(fs.existsSync(file)).toBe(false);
  });

  it('leaves alone a device the user picked while the mic was on', async () => {
    const mic = makeMic();
    await mic.switchTo(true);
    discord = { input: STEAM, output: DUALSENSE };
    await mic.switchTo(false);
    expect(discord).toEqual({ input: ARCTIS_MIC, output: DUALSENSE });
    expect(sets.at(-1)).toEqual({ input: ARCTIS_MIC });
  });

  it('puts the devices back after the PC app ended with them switched', async () => {
    await makeMic().switchTo(true);
    // A new PC app (nothing in memory), as when it starts.
    expect(await makeMic().switchTo(false)).toBeUndefined();
    expect(discord).toEqual({ input: ARCTIS_MIC, output: ARCTIS });
  });

  it('keeps the devices from before through a second switch that was never put back', async () => {
    await makeMic().switchTo(true);
    await makeMic().switchTo(true);
    await makeMic().switchTo(false);
    expect(discord).toEqual({ input: ARCTIS_MIC, output: ARCTIS });
  });

  it("waits to put them back while Discord's API isn't there", async () => {
    const mic = makeMic();
    await mic.switchTo(true);
    discord = undefined;
    expect(await mic.switchTo(false)).toBeUndefined();
    expect(fs.existsSync(file)).toBe(true);
    discord = { input: STEAM, output: PEBBLE };
    await mic.switchTo(false);
    expect(discord).toEqual({ input: ARCTIS_MIC, output: ARCTIS });
  });

  it('does nothing when it was never switched', async () => {
    expect(await makeMic().switchTo(false)).toBeUndefined();
    expect(sets).toEqual([]);
    expect(runs).toEqual([]);
  });

  it("puts back Windows' devices the PC app switched before it switched Discord", async () => {
    fs.writeFileSync(windowsFile, '{}');
    await makeMic().switchTo(false);
    expect(runs).toEqual([['-Restore', '-VirtualMic', STEAM_MIC]]);
  });

  it("says why when Discord's API isn't there", async () => {
    discord = undefined;
    expect(await makeMic().switchTo(true)).toBe(
      "Discord isn't open, or Iris isn't connected to it (open Discord's menu on the Picture page to connect), so Discord can't hear your phone's mic.",
    );
  });

  it("says so when Discord doesn't take the phone's mic", async () => {
    const mic = discordPhoneMic({
      run: async () => PREPARED,
      discord: {
        discordDevices: async () => ({ input: ARCTIS_MIC, output: ARCTIS }),
        setDiscordDevices: async () => ({ input: ARCTIS_MIC, output: PEBBLE }),
      },
      file,
      windowsFile,
    });
    expect(await mic.switchTo(true)).toBe(
      "Discord didn't take your phone's mic as its mic.",
    );
  });

  it('says what went wrong when Discord says no', async () => {
    const mic = discordPhoneMic({
      run: async () => PREPARED,
      discord: {
        discordDevices: async () => ({ input: ARCTIS_MIC, output: ARCTIS }),
        setDiscordDevices: () => Promise.reject(new Error('Unknown device')),
      },
      file,
      windowsFile,
    });
    expect(await mic.switchTo(true)).toBe(
      "Discord couldn't be switched to your phone's mic: Unknown device",
    );
  });

  it("says the script's last line, without its time, when it fails", async () => {
    const mic = makeMic(async () => ({
      code: 2,
      lastLine: "2026-12-09 00:00:00 Steam's virtual mic isn't on this PC.",
    }));
    expect(await mic.switchTo(true)).toBe(
      "Steam's virtual mic isn't on this PC.",
    );
    expect(sets).toEqual([]);
  });

  it("says what failed when the script couldn't run", async () => {
    const mic = makeMic(() => Promise.reject(new Error('no shell')));
    expect(await mic.switchTo(true)).toBe('Error: no shell');
    const silent = makeMic(async () => ({ code: 0, lastLine: '' }));
    expect(await silent.switchTo(true)).toBe(
      "Steam's virtual mic couldn't be readied for the phone's mic.",
    );
  });

  it('runs one switch at a time, in order', async () => {
    const order: string[] = [];
    let finishFirst: () => void = () => {};
    let calls = 0;
    const mic = makeMic((args) => {
      calls += 1;
      order.push(`start ${args[0]}`);
      if (calls === 1) {
        return new Promise((resolve) => {
          finishFirst = () => {
            order.push(`end ${args[0]}`);
            resolve(PREPARED);
          };
        });
      }
      order.push(`end ${args[0]}`);
      return Promise.resolve({ code: 0, lastLine: '' });
    });
    const on = mic.switchTo(true);
    const off = mic.switchTo(false);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual(['start -Prepare']);
    expect(sets).toEqual([]);
    finishFirst();
    await Promise.all([on, off]);
    expect(order).toEqual(['start -Prepare', 'end -Prepare']);
    // On, then off: set, then put back.
    expect(sets).toEqual([
      { input: STEAM, output: PEBBLE },
      { input: ARCTIS_MIC, output: ARCTIS },
    ]);
  });
});
