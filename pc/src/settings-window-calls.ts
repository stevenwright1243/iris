// What the settings window can ask of the main process, through the preload
// bridge (bridge.ts, preload.ts): the same commands and state as the
// phone's API (commands.ts), plus what only the PC may do, picking the
// allowed phone from the tailnet's devices. main.ts hands each call to IPC;
// tests call them directly, as the window would. Each call is Iris core's,
// the server's or the Windows port's; the one check here is that a picked
// phone is a device Tailscale lists (Iris core doesn't ask Tailscale).
import { commandIn, replyTo, type Reply } from './commands';
import { BAD_REQUEST } from './contract';
import type { IrisCore } from './iris-core';
import type { RunningServer } from './server';
import type { WindowsPort } from './windows-port';

/** What picking the phone answers: done, or why not in words. */
export type PhoneAnswer = { ok: true } | { ok: false; message: string };

/** Every call the settings window can make, by name. */
export const settingsWindowCalls = (
  core: IrisCore,
  windows: WindowsPort,
  server: RunningServer,
) => ({
  fullState: () => core.fullState(),
  /** Any command the phone app can give, answered as the server would. */
  send: async (command: unknown): Promise<Reply> => {
    const known = commandIn(command);
    return known ? replyTo(core, known) : { ok: false, error: BAD_REQUEST };
  },
  status: () => server.status(),
  phone: () => core.settings().allowedPhone,
  /** The saved projects and shortcuts Iris can't use, a line each. */
  unusableEntries: () => core.unusableEntries(),
  /** The tailnet's devices, or undefined while Tailscale is down. */
  tailnetDevices: () => windows.tailnetDevices(),
  /**
   * Makes the tailnet device with this id the allowed phone, under its
   * Tailscale name. Anything sent over IPC is checked: only a device
   * Tailscale lists now can be picked.
   */
  setPhone: async (deviceId: unknown): Promise<PhoneAnswer> => {
    const devices = await windows.tailnetDevices();
    if (!devices) {
      return { ok: false, message: 'Tailscale is not running.' };
    }
    const device = devices.find(({ id }) => id === deviceId);
    if (!device) {
      return { ok: false, message: "That device isn't on the tailnet now." };
    }
    const answer = core.setAllowedPhone({ id: device.id, name: device.name });
    return answer.ok
      ? { ok: true }
      : { ok: false, message: answer.error.message };
  },
});

/** The calls, as the main process implements them. */
export type SettingsWindowCalls = ReturnType<typeof settingsWindowCalls>;
