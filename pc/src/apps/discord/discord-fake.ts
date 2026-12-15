// The fake of Discord's part of the Windows port (discord-port.ts), for the
// tests: its fields in the fake PC, and the fake port that reads and records
// them. Only tests import it (through test-server.ts).
import type {
  DiscordAction,
  DiscordCall,
  DiscordInfo,
  DiscordStreams,
  DiscordStreamsAction,
} from '../../contract';
import type { DiscordVoice } from '../../discord';
import type { SharedFakeState } from '../../fake-shared';
import type { DiscordDevices } from './discord-api';
import type { DiscordPort } from './discord-port';

/** What Discord's fake was asked to do. */
export type DiscordInput =
  | { discord: DiscordAction; channel?: string }
  | { discordApprove: true }
  | { showDiscordCall: true }
  | { discordStreams: DiscordStreamsAction; ids: string[] };

export interface DiscordFakeState {
  // Discord's voice state, and what its other actions say (a notice).
  discord: DiscordVoice;
  discordNotice: string | undefined;
  // Discord's call, as its local API gives it.
  discordCall: DiscordCall;
  // The streams in it, as Discord's window shows them, and what watching or
  // closing them says (a notice).
  discordStreams: DiscordStreams;
  discordStreamsNotice: string | undefined;
  // Discord's voice panel (undefined: Discord isn't open).
  discordPanel: DiscordInfo | undefined;
  // How many times the PC's status has been read (through that panel).
  pcLooks: number;
  // Discord's mic and speaker, as its local API gives them (undefined:
  // Discord isn't open, or Iris isn't signed in to it).
  discordDevices: DiscordDevices | undefined;
}

export const freshDiscordFake = (): DiscordFakeState => ({
  discord: { found: true, muted: false, deafened: false },
  discordNotice: undefined,
  discordCall: { state: 'notInVoice', channel: null, people: [] },
  discordStreams: { state: 'notInVoice', streams: [] },
  discordStreamsNotice: undefined,
  discordPanel: undefined,
  pcLooks: 0,
  discordDevices: { input: 'default', output: 'default' },
});

/**
 * The fake Discord part. `panelRead` is told after each look at the voice
 * panel (the PC's status look), for the test server's wait for one.
 */
export const fakeDiscordPort = (
  fake: DiscordFakeState & Pick<SharedFakeState, 'input'>,
  panelRead: () => void,
): DiscordPort => ({
  discordVoice: async () => fake.discord,
  hushDiscord: async () => false,
  unhushDiscord: async () => {},
  // Discord's mic and speaker: undefined while Discord's "closed".
  discordDevices: async () => fake.discordDevices,
  setDiscordDevices: async (devices) => {
    if (fake.discordDevices) {
      fake.discordDevices = { ...fake.discordDevices, ...devices };
    }
    return fake.discordDevices;
  },
  discordPanel: async () => {
    fake.pcLooks++;
    panelRead();
    return fake.discordPanel;
  },
  // Mute and Deafen toggle the fake's state; the rest answer its notice.
  discord: async (action, channel) => {
    fake.input.push({
      discord: action,
      ...(channel && { channel: channel.link }),
    });
    if (action === 'mute' || action === 'deafen') {
      const key = action === 'mute' ? 'muted' : 'deafened';
      fake.discord = { ...fake.discord, [key]: !fake.discord[key] };
      return { voice: fake.discord };
    }
    return { notice: fake.discordNotice };
  },
  // Discord's call: asking with `approve` is noted; a change is made to the
  // fake's call.
  discordCall: async (approve) => {
    if (approve) {
      fake.input.push({ discordApprove: true });
    }
    return fake.discordCall;
  },
  setDiscordPerson: async (id, change) => {
    fake.discordCall = {
      ...fake.discordCall,
      people: fake.discordCall.people.map((person) =>
        person.id === id
          ? {
              ...person,
              ...(change.volume !== undefined && { volume: change.volume }),
              ...(change.muted !== undefined && { muted: change.muted }),
            }
          : person,
      ),
    };
    return fake.discordCall;
  },
  // Discord's streams: what's asked is noted, and a change is made to the
  // fake's.
  discordStreams: async (show) => {
    if (show) {
      fake.input.push({ showDiscordCall: true });
    }
    return fake.discordStreams;
  },
  discordStreamsDo: async (action, ids) => {
    fake.input.push({ discordStreams: action, ids });
    fake.discordStreams = {
      ...fake.discordStreams,
      streams: fake.discordStreams.streams.map((stream) => ({
        ...stream,
        watching:
          action === 'watch'
            ? ids.includes(stream.id)
            : stream.watching && !ids.includes(stream.id),
      })),
    };
    return fake.discordStreamsNotice;
  },
  setDiscordStream: async (id, volume) => {
    fake.discordStreams = {
      ...fake.discordStreams,
      streams: fake.discordStreams.streams.map((stream) =>
        stream.id === id ? { ...stream, volume } : stream,
      ),
    };
  },
});
