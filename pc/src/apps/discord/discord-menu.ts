// Discord's menu on the Picture page: its voice controls (discord.ts), the
// voice channels of the servers last joined, the people in its call (through
// its local API, discord-api.ts) and the streams watched (discord-streams.ts).
import {
  DISCORD_ACTIONS,
  DISCORD_STREAMS_ACTIONS,
  type DiscordAction,
  type DiscordStreamsAction,
  type PictureAppControl,
} from '../../contract';
import type { DiscordVoice } from '../../discord';
import type { IrisCore } from '../../iris-core';
import {
  MAX_TEXT,
  type AppMenu,
  type AppMenuContext,
  type Readers,
} from '../app-menu';

export type DiscordMessage = Extract<
  PictureAppControl,
  {
    type:
      | 'askDiscord'
      | 'discord'
      | 'askDiscordServers'
      | 'discordJoin'
      | 'askDiscordCall'
      | 'setDiscordPerson'
      | 'askDiscordStreams'
      | 'discordStreamsDo'
      | 'setDiscordStream';
  }
>;

// The most of Discord's streams watched at once, and the longest id one
// goes by (Discord's own names are at most 32 characters).
const MAX_STREAMS = 25;
const MAX_STREAM_ID = 100;

const isStreamId = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_STREAM_ID;

export const discordReaders: Readers<DiscordMessage> = {
  askDiscord: () => ({ type: 'askDiscord' }),
  discord: ({ do: does }) =>
    DISCORD_ACTIONS.includes(does as DiscordAction)
      ? { type: 'discord', do: does as DiscordAction }
      : undefined,
  askDiscordServers: () => ({ type: 'askDiscordServers' }),
  // Only looked up in the saved list, so any text up to a web address's
  // length will do here.
  discordJoin: ({ link }) =>
    typeof link === 'string' && link !== '' && link.length <= MAX_TEXT
      ? { type: 'discordJoin', link }
      : undefined,
  askDiscordCall: ({ approve }) =>
    approve === true
      ? { type: 'askDiscordCall', approve: true }
      : { type: 'askDiscordCall' },
  // Discord's ids are numbers too big for JSON's, so they come as text.
  setDiscordPerson: ({ id, volume, muted }) =>
    typeof id === 'string' &&
    /^\d{1,25}$/.test(id) &&
    (volume === undefined ||
      (typeof volume === 'number' && volume >= 0 && volume <= 200)) &&
    (muted === undefined || typeof muted === 'boolean') &&
    (volume !== undefined || muted !== undefined)
      ? {
          type: 'setDiscordPerson',
          id,
          ...(volume !== undefined && { volume: volume as number }),
          ...(muted !== undefined && { muted: muted as boolean }),
        }
      : undefined,
  askDiscordStreams: ({ show }) =>
    show === true
      ? { type: 'askDiscordStreams', show: true }
      : { type: 'askDiscordStreams' },
  discordStreamsDo: ({ do: does, streams }) =>
    DISCORD_STREAMS_ACTIONS.includes(does as DiscordStreamsAction) &&
    Array.isArray(streams) &&
    streams.length <= MAX_STREAMS &&
    streams.every(isStreamId) &&
    // Closing none still goes back to the call's page.
    (streams.length > 0 || does === 'close')
      ? {
          type: 'discordStreamsDo',
          do: does as DiscordStreamsAction,
          streams,
        }
      : undefined,
  setDiscordStream: ({ id, volume }) =>
    isStreamId(id) && typeof volume === 'number' && volume >= 0 && volume <= 200
      ? { type: 'setDiscordStream', id, volume }
      : undefined,
};

export const discordMenu = (
  { windows, inTurn, toViewer, notify, run }: AppMenuContext,
  {
    core,
  }: {
    core: Pick<
      IrisCore,
      'lastVoiceChannel' | 'recentVoiceChannels' | 'rememberVoiceChannel'
    >;
  },
): AppMenu<DiscordMessage> => {
  // Discord's menu (discord.ts): Mute and Deafen answer the voice state,
  // the rest a notice. Each waits its turn among the clicks and keys.
  const sendDiscordVoice = (voice: DiscordVoice) =>
    toViewer({ type: 'discordVoice', ...voice });
  // Reconnect joins the voice channel Discord was last seen in; Disconnect
  // first notes the one it's in, so Reconnect can come back to it.
  // `last` is the channel Reconnect joins: the one last seen, or (the menu's
  // "Join a server") one of the saved server channels.
  const discord = async (
    action: DiscordAction,
    last = core.lastVoiceChannel(),
  ) => {
    if (action === 'reconnect' && !last) {
      notify("Iris hasn't seen Discord in a voice channel yet");
      return;
    }
    const { notice, voice } = await inTurn(
      `Discord's ${action}`,
      async () => {
        if (action === 'disconnect') {
          const now = (await windows.discordPanel())?.voice;
          if (now?.link) {
            core.rememberVoiceChannel({
              channel: now.channel,
              server: now.server,
              link: now.link,
            });
          }
        }
        return windows.discord(action, last);
      },
      { notice: `Discord's ${action} went wrong` },
    );
    if (notice) {
      notify(notice);
    } else if (action === 'reconnect' && last) {
      notify(
        `Joining ${last.channel}${last.server ? ` (${last.server})` : ''}`,
      );
    }
    if (voice) {
      sendDiscordVoice(voice);
    }
  };

  // The menu's "Join a server": the voice channels of the last servers
  // joined, and joining one. The link is looked up in that saved list, never
  // used as the phone sent it.
  const sendDiscordServers = () =>
    toViewer({ type: 'discordServers', servers: core.recentVoiceChannels() });
  const joinDiscordServer = async (link: string) => {
    const channel = core
      .recentVoiceChannels()
      .find((each) => each.link === link);
    if (channel) {
      await discord('reconnect', channel);
    } else {
      notify("Iris doesn't know that voice channel");
    }
    sendDiscordServers();
  };

  // The streams in Discord's call (discord-streams.ts), as they are now.
  const sendDiscordStreams = async (show?: boolean) =>
    toViewer({
      type: 'discordStreams',
      ...(await windows.discordStreams(show)),
    });

  return {
    take: (message) => {
      switch (message.type) {
        case 'askDiscord':
          return run("Reading Discord's state", async () =>
            sendDiscordVoice(await windows.discordVoice()),
          );
        case 'discord':
          return run(`Discord's ${message.do}`, () => discord(message.do));
        case 'askDiscordServers':
          return run("Reading Discord's servers", async () =>
            sendDiscordServers(),
          );
        case 'discordJoin':
          return run(`Joining a Discord server's voice channel`, () =>
            joinDiscordServer(message.link),
          );
        // Discord's call, through its local API (discord-api.ts): not a
        // click, so it doesn't wait its turn.
        case 'askDiscordCall':
          return run("Reading Discord's call", async () =>
            toViewer({
              type: 'discordCall',
              ...(await windows.discordCall(message.approve === true)),
            }),
          );
        case 'setDiscordPerson':
          return run("Setting a volume in Discord's call", async () =>
            toViewer({
              type: 'discordCall',
              ...(await windows.setDiscordPerson(message.id, {
                volume: message.volume,
                muted: message.muted,
              })),
            }),
          );
        case 'askDiscordStreams':
          return run("Reading Discord's streams", () =>
            sendDiscordStreams(message.show),
          );
        case 'discordStreamsDo':
          return run(`Discord's streams' ${message.do}`, async () => {
            const notice = await inTurn(
              `Discord's streams' ${message.do}`,
              () => windows.discordStreamsDo(message.do, message.streams),
              "Discord's streams went wrong",
            );
            if (notice) {
              notify(notice);
            }
            await sendDiscordStreams();
          });
        case 'setDiscordStream':
          return run("Setting a Discord stream's volume", async () => {
            await inTurn(
              "Setting a Discord stream's volume",
              () => windows.setDiscordStream(message.id, message.volume),
              undefined,
            );
            await sendDiscordStreams();
          });
      }
    },
  };
};
