// The Windows port's part for Discord (see windows-port.ts): its voice state,
// the call's people and the streams in it. Mostly through Discord's local
// API (discord-api.ts), and for what it can't do, by pressing Discord's own
// buttons with UI Automation (../../discord.ts). Its fake, for the tests, is
// discord-fake.ts.
import type {
  DiscordAction,
  DiscordCall,
  DiscordInfo,
  DiscordStreams,
  DiscordStreamsAction,
} from '../../contract';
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
  type DiscordVoice,
  type VoiceChannelSeen,
} from '../../discord';
import type { QuietAsk } from '../../powershell-session';
import {
  discordApi,
  type DiscordApi,
  type DiscordDevices,
} from './discord-api';
import { discordStreams } from './discord-streams';

export interface DiscordPort {
  /** Whether Discord is muted and deafened. */
  discordVoice(): Promise<DiscordVoice>;
  /**
   * Mutes the user in Discord if they're in a voice call and can be heard
   * there (through its local API only); whether it did.
   */
  hushDiscord(): Promise<boolean>;
  /** Unmutes the user in Discord, if they're muted. */
  unhushDiscord(): Promise<void>;
  /**
   * Discord's mic and speaker, through its local API only; undefined when
   * Discord isn't open or Iris isn't signed in to it. Rejects when Discord
   * says no.
   */
  discordDevices(): Promise<DiscordDevices | undefined>;
  /** Sets Discord's mic, speaker or both, likewise; answers how they are after. */
  setDiscordDevices(
    devices: Partial<DiscordDevices>,
  ): Promise<DiscordDevices | undefined>;
  /**
   * Discord's voice: muted, deafened and the voice channel it's in;
   * undefined without Discord. Never rejects.
   */
  discordPanel(): Promise<DiscordInfo | undefined>;
  /**
   * One of Discord's menu's actions, through Discord's local API
   * (discord-api.ts) or, for what it can't do, by pressing Discord's own
   * buttons (discord.ts): what to tell the user, if anything, and the voice
   * state after Mute or Deafen. Reconnect joins `channel`.
   */
  discord(
    action: DiscordAction,
    channel?: VoiceChannelSeen,
  ): Promise<{ notice?: string; voice?: DiscordVoice }>;
  /**
   * The people in Discord's call, through Discord's local API
   * (discord-api.ts); with `approve`, Discord asks the user to let Iris's
   * Discord app in first, if it hasn't. Never rejects.
   */
  discordCall(approve?: boolean): Promise<DiscordCall>;
  /** Sets one person's volume (Discord's percent) or mute, for this PC; answers the call after. Never rejects. */
  setDiscordPerson(
    id: string,
    change: { volume?: number; muted?: boolean },
  ): Promise<DiscordCall>;
  /**
   * The streams in Discord's call, from Discord's window
   * (discord-streams.ts); with `show`, its window opens the call's page
   * first, if it shows another. Never rejects.
   */
  discordStreams(show?: boolean): Promise<DiscordStreams>;
  /**
   * Watches just the streams `ids` (one full screen, several together), or
   * closes them, back to the call's page; what to tell the user, if
   * anything.
   */
  discordStreamsDo(
    action: DiscordStreamsAction,
    ids: string[],
  ): Promise<string | undefined>;
  /** Sets a watched stream's volume (Discord's percent, 0 to 200). */
  setDiscordStream(id: string, volume: number): Promise<void>;
}

// Watching several streams waits for each to start.
const STREAMS_ANSWER_MS = 60_000;

/**
 * Presses the Full Screen button of the stream being watched in Discord's
 * window `hwnd`, or its Exit Full Screen (`on` false), through UI
 * Automation; answers whether there was one, or (leaving) that Discord is
 * `stuck`: full screen without one, which only Esc leaves. The window mover
 * (window-mover.ts) calls it.
 */
export const pressDiscordStreamFullScreen =
  (askUi: QuietAsk) =>
  async (hwnd: number, on: boolean): Promise<'pressed' | 'none' | 'stuck'> => {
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
  };

/**
 * The real Discord part, plus ending what it keeps (its local API's
 * connection). `discordApiFile` is where Discord's local API's app and token
 * are kept (`discord-api.json` in the data folder), without which Discord's
 * call says it isn't set up; `askUi` asks the PowerShell kept for Discord's
 * buttons, which can take a few seconds (UI Automation over Discord's whole
 * window); `bringDiscordForward` brings Discord's window to the front on the
 * LG (the window mover's).
 */
export const realDiscordPort = ({
  discordApiFile,
  askUi,
  bringDiscordForward,
}: {
  discordApiFile?: string;
  askUi: QuietAsk;
  bringDiscordForward: () => Promise<void>;
}): DiscordPort & { close(): void } => {
  const discordCalls =
    discordApiFile === undefined
      ? undefined
      : discordApi({ file: discordApiFile });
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
  const streams = discordStreams({
    ask: (call, what) =>
      askUi(discordCallCommand(call), what, STREAMS_ANSWER_MS),
    callNames: () => fromDiscordApi((api) => api.callNames()),
    bringForward: bringDiscordForward,
  });
  return {
    // Discord's local API's answers, or its buttons' without it.
    discordVoice: async () =>
      (await fromDiscordApi((api) => api.voice())) ??
      voiceIn(await askUi(discordStateCommand(), "Reading Discord's state")),
    hushDiscord: async () => (await discordCalls?.hush()) ?? false,
    unhushDiscord: async () => discordCalls?.unhush(),
    discordDevices: async () => discordCalls?.devices(),
    setDiscordDevices: async (devices) => discordCalls?.setDevices(devices),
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
    close: () => discordCalls?.close(),
  };
};
