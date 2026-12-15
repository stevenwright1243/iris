// Discord's call on the Picture page (the user's ask, 2026-12-09): the people
// in the voice channel, each one's volume and mute as this PC hears them, and
// changing those; and the user's own mute, deafen and voice channel (the
// user's ask, 2026-12-09: Discord's window hides its buttons for those while
// a stream is full screen); through Discord's local API (its "RPC", over a
// named pipe). It has no command for the status, so that's still done by
// pressing buttons (discord.ts), and Go Live too. Mute and deafen stay as
// set when Iris's pipe closes (read in Discord's code, 2026-12-09, though
// its docs say settings go back), so a restart of Iris never unmutes the
// user.
// Discord's window doesn't show volumes (they're in each person's right-click
// menu, which a background click doesn't open: tried 2026-12-09), so this is
// the user's choice over pressing buttons.
//
// The API takes a Discord app of the user's own (made once on Discord's
// developer site, with `http://localhost` as its redirect), whose id and
// secret are in `discord-api.json` in the data folder. Discord calls these
// scopes partners-only, but lets an app's owner and testers use them
// (research, 2026-12-09: discord-api-docs #5750 and #7511; Bitfocus
// Companion's and Touch Portal's Discord modules work this way), and says
// it's unsupported, so a Discord update could break it. The phone's mic
// (phone-mic.ts) sets Discord's mic and speaker through it too. Discord asks the
// user once, in its window, before the app may (AUTHORIZE); the token it
// gives is kept in the same file and refreshed when it runs out.
//
// The protocol: each message an 8-byte header (its op and length, little
// endian) and JSON. HANDSHAKE (op 0) with the app's id, answered with a READY
// event; then commands (op 1) with a nonce, each answered with the same nonce
// (`evt: "ERROR"` when it failed). Volumes go over it as the sound's
// amplitude (0 to 200); Discord's menu shows a perceptual percent, so they're
// converted both ways with the curve its menu uses. That isn't the 50 dB one
// in Discord's perceptual library: read off the user's Discord (2026-12-09),
// its 50% is 14.36 and its 56% 19.95 (the percent to the power 2.8), and its
// 150% is 141.25 (100% to 200% adds up to 6 dB, as the library has it).
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { readSaved, writeSaved } from '../../app-data';
import type {
  DiscordCall,
  DiscordCallPerson,
  DiscordInfo,
} from '../../contract';
import type { DiscordVoice } from '../../discord';
import type { CallNames } from './discord-streams';

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;

/** Discord's pipes: it takes the first free one, so each is tried in turn. */
export const DISCORD_PIPES = Array.from(
  { length: 10 },
  (_, n) => `\\\\?\\pipe\\discord-ipc-${n}`,
);

const SCOPES = ['rpc', 'rpc.voice.read', 'rpc.voice.write'];
const REDIRECT = 'http://localhost';
const TOKEN_URL = 'https://discord.com/api/oauth2/token';

// How long Discord has to answer a command: it's on this PC, so longer
// means stuck. The user has two minutes to answer Discord's "Authorize?".
const ANSWER_MS = 5000;
const APPROVE_MS = 120_000;
// A token this close to running out is refreshed first.
const REFRESH_BEFORE_MS = 60 * 60 * 1000;
// How long after a failed sign-in before Iris tries again by itself.
const REST_MS = 60_000;

/** One message: its op and its JSON. */
export interface Frame {
  op: number;
  body: unknown;
}

/** A message as bytes: the header, then the JSON. */
export const frameBytes = (op: number, body: unknown) => {
  const json = Buffer.from(JSON.stringify(body), 'utf8');
  const header = Buffer.alloc(8);
  header.writeUInt32LE(op, 0);
  header.writeUInt32LE(json.length, 4);
  return Buffer.concat([header, json]);
};

/** The whole messages at the start of `bytes`, and what's left (part of the next). */
export const framesIn = (bytes: Buffer) => {
  const frames: Frame[] = [];
  let at = 0;
  while (bytes.length - at >= 8) {
    const op = bytes.readUInt32LE(at);
    const length = bytes.readUInt32LE(at + 4);
    if (bytes.length - at - 8 < length) {
      break;
    }
    const text = bytes.subarray(at + 8, at + 8 + length).toString('utf8');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    frames.push({ op, body });
    at += 8 + length;
  }
  return { frames, rest: bytes.subarray(at) };
};

// Up to 100%, the amplitude is the percent to this power; above, the boost.
const CURVE_POWER = 2.8;
const BOOST_DB = 6;

/** Discord's menu's percent (0 to 200) as the API's amplitude, by its menu's curve. */
export const amplitudeOf = (percent: number) => {
  if (percent <= 0) {
    return 0;
  }
  const amplitude =
    percent > 100
      ? 100 * 10 ** (((percent / 100 - 1) * BOOST_DB) / 20)
      : 100 * (percent / 100) ** CURVE_POWER;
  return Math.min(200, amplitude);
};

/** The API's amplitude as the whole percent Discord's menu shows (0 to 200). */
export const percentOf = (amplitude: number) => {
  if (amplitude <= 0) {
    return 0;
  }
  const percent =
    amplitude > 100
      ? ((20 * Math.log10(amplitude / 100)) / BOOST_DB + 1) * 100
      : 100 * (amplitude / 100) ** (1 / CURVE_POWER);
  return Math.round(Math.min(200, Math.max(0, percent)));
};

const record = (value: unknown) =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;

const text = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined;

/** One person in the API's `voice_states`, or undefined if it lacks what's shown. */
export const personIn = (state: unknown): DiscordCallPerson | undefined => {
  const { user, nick, volume, mute } = record(state) ?? {};
  const { id, global_name, username } = record(user) ?? {};
  const name = text(nick) ?? text(global_name) ?? text(username);
  if (typeof id !== 'string' || name === undefined) {
    return undefined;
  }
  return {
    id,
    name,
    volume: typeof volume === 'number' ? percentOf(volume) : 100,
    muted: mute === true,
  };
};

/**
 * The call in GET_SELECTED_VOICE_CHANNEL's answer (null: not in one): its
 * channel's name and the people in it but `selfId` (whose volume isn't
 * theirs to set), by name.
 */
export const callIn = (channel: unknown, selfId?: string): DiscordCall => {
  const found = record(channel);
  if (!found) {
    return { state: 'notInVoice', channel: null, people: [] };
  }
  const states = Array.isArray(found.voice_states) ? found.voice_states : [];
  const people = states
    .map(personIn)
    .filter((each) => each !== undefined && each.id !== selfId)
    .sort((a, b) => a!.name.localeCompare(b!.name)) as DiscordCallPerson[];
  return { state: 'inCall', channel: text(found.name) ?? null, people };
};

/**
 * What the people in GET_SELECTED_VOICE_CHANNEL's answer go by, by their
 * usernames (which name their streams in Discord's window), and the
 * username of `selfId`.
 */
export const callNamesIn = (channel: unknown, selfId?: string): CallNames => {
  const states = record(channel)?.voice_states;
  const found: CallNames = { names: new Map() };
  for (const state of Array.isArray(states) ? states : []) {
    const username = text(record(record(state)?.user)?.username);
    const person = personIn(state);
    if (username && person) {
      found.names.set(username, person.name);
      if (person.id === selfId) {
        found.own = username;
      }
    }
  }
  return found;
};

/** The app's id and secret, and the token once Discord has given one. */
export interface DiscordApiSaved {
  clientId: string;
  clientSecret: string;
  accessToken?: string;
  refreshToken?: string;
  /** When the access token runs out, in ms since 1970. */
  expiresAt?: number;
}

/** What `discord-api.json` holds, or undefined without the app's id and secret. */
export const savedIn = (saved: Record<string, unknown>) => {
  const clientId = text(saved.clientId);
  const clientSecret = text(saved.clientSecret);
  if (!clientId || !/^\d+$/.test(clientId) || !clientSecret) {
    return undefined;
  }
  return {
    clientId,
    clientSecret,
    accessToken: text(saved.accessToken),
    refreshToken: text(saved.refreshToken),
    expiresAt:
      typeof saved.expiresAt === 'number' ? saved.expiresAt : undefined,
  } satisfies DiscordApiSaved;
};

/** A command Discord answered with an error: its code and words. */
class DiscordError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** An open pipe to Discord, past its handshake. */
interface Link {
  request(command: string, args: object, ms?: number): Promise<unknown>;
  close(): void;
  readonly open: boolean;
}

// Opens the first of Discord's pipes that answers, and shakes hands; undefined
// when none does (Discord isn't running). Rejects if Discord refuses the
// app's id.
const openLink = async (
  pipes: string[],
  clientId: string,
): Promise<Link | undefined> => {
  for (const pipe of pipes) {
    const socket = await new Promise<net.Socket | undefined>((resolve) => {
      const tried = net.connect(pipe);
      tried.once('connect', () => resolve(tried));
      tried.once('error', () => resolve(undefined));
    });
    if (socket) {
      return shakeHands(socket, clientId);
    }
  }
  return undefined;
};

const shakeHands = (socket: net.Socket, clientId: string) =>
  new Promise<Link>((resolve, reject) => {
    const waiting = new Map<
      string,
      { resolve: (data: unknown) => void; reject: (error: Error) => void }
    >();
    let open = true;
    // `<ArrayBufferLike>`: a part of a bigger buffer, as `framesIn` leaves it.
    let bytes: Buffer<ArrayBufferLike> = Buffer.alloc(0);
    const end = (why: Error) => {
      if (!open) {
        return;
      }
      open = false;
      socket.destroy();
      for (const each of waiting.values()) {
        each.reject(why);
      }
      waiting.clear();
      reject(why);
    };
    const handshake = setTimeout(
      () => end(new Error("Discord didn't answer its handshake")),
      ANSWER_MS,
    );
    const link: Link = {
      get open() {
        return open;
      },
      close: () => end(new Error('Closed')),
      request: (command, args, ms = ANSWER_MS) =>
        new Promise((done, fail) => {
          if (!open) {
            fail(new Error('Discord closed the pipe'));
            return;
          }
          const nonce = randomUUID();
          const timer = setTimeout(() => {
            waiting.delete(nonce);
            fail(new Error(`Discord didn't answer ${command}`));
          }, ms);
          waiting.set(nonce, {
            resolve: (data) => {
              clearTimeout(timer);
              done(data);
            },
            reject: (error) => {
              clearTimeout(timer);
              fail(error);
            },
          });
          socket.write(frameBytes(OP_FRAME, { cmd: command, args, nonce }));
        }),
    };
    socket.on('data', (chunk) => {
      const { frames, rest } = framesIn(Buffer.concat([bytes, chunk]));
      bytes = rest;
      for (const { op, body } of frames) {
        const message = record(body) ?? {};
        if (op === OP_PING) {
          socket.write(frameBytes(OP_PONG, body));
        } else if (op === OP_CLOSE) {
          end(new Error(`Discord closed the pipe: ${String(message.message)}`));
        } else if (message.evt === 'READY') {
          clearTimeout(handshake);
          resolve(link);
        } else if (typeof message.nonce === 'string') {
          const answer = waiting.get(message.nonce);
          waiting.delete(message.nonce);
          const data = record(message.data) ?? {};
          if (message.evt === 'ERROR') {
            answer?.reject(
              new DiscordError(Number(data.code), String(data.message)),
            );
          } else {
            answer?.resolve(message.data);
          }
        }
      }
    });
    socket.on('error', (error) => end(error));
    socket.on('close', () => end(new Error('Discord closed the pipe')));
    socket.write(frameBytes(OP_HANDSHAKE, { v: 1, client_id: clientId }));
  });

export interface DiscordApiOptions {
  /** `discord-api.json` in the data folder. */
  file: string;
  /** Discord's pipes (tests use their own). */
  pipes?: string[];
  /** Asks Discord's web API for tokens (tests fake it). */
  fetchTokens?: (form: Record<string, string>) => Promise<unknown>;
}

/** Discord's call through its local API (see the top of this file). */
export interface DiscordApi {
  /** The call now; with `approve`, asks Discord's "Authorize?" first if it's needed. Never rejects. */
  call(approve?: boolean): Promise<DiscordCall>;
  /** Sets one person's volume (Discord's percent) or mute, for this PC; answers the call after. Never rejects. */
  setPerson(
    id: string,
    change: { volume?: number; muted?: boolean },
  ): Promise<DiscordCall>;
  // The rest answer undefined while Iris isn't signed in to Discord (the
  // caller presses Discord's buttons instead), and reject when Discord
  // says no.
  /** What the people in the call go by, by their usernames, and the user's own username. */
  callNames(): Promise<CallNames | undefined>;
  /** Whether the user is muted and deafened. */
  voice(): Promise<DiscordVoice | undefined>;
  /** The same, with the voice channel they're in (`live` always false: the API doesn't say). */
  panel(): Promise<DiscordInfo | undefined>;
  /** Mutes or deafens the user, or undoes it; answers how it is after. */
  toggle(which: 'mute' | 'deafen'): Promise<DiscordVoice | undefined>;
  /** Mutes the user if they're in a voice channel and can be heard there; whether it did. */
  hush(): Promise<boolean | undefined>;
  /** Unmutes the user, if they're muted. */
  unhush(): Promise<void>;
  /** Joins a voice channel, or leaves the one they're in (null). `already`: there was nothing to do. */
  join(channelId: string | null): Promise<'done' | 'already' | undefined>;
  /** Discord's mic and speaker. */
  devices(): Promise<DiscordDevices | undefined>;
  /** Sets Discord's mic, speaker or both; answers how they are after. */
  setDevices(
    devices: Partial<DiscordDevices>,
  ): Promise<DiscordDevices | undefined>;
  close(): void;
}

/**
 * Discord's mic (`input`) and speaker (`output`), by their device ids:
 * Windows' own ids for its sound devices (`{0.0.1.00000000}.{…}`), or
 * `default`, Discord's "Windows Default".
 */
export interface DiscordDevices {
  input: string;
  output: string;
}

/** The devices in GET_VOICE_SETTINGS' answer (SET_VOICE_SETTINGS' is the same). */
const devicesOf = (settings: unknown): DiscordDevices | undefined => {
  const { input, output } = record(settings) ?? {};
  const mic = text(record(input)?.device_id);
  const speaker = text(record(output)?.device_id);
  return mic && speaker ? { input: mic, output: speaker } : undefined;
};

/** The state in GET_VOICE_SETTINGS' answer (SET_VOICE_SETTINGS' is the same). */
const voiceOf = (settings: unknown): DiscordVoice => {
  const { mute, deaf } = record(settings) ?? {};
  return {
    found: true,
    muted: typeof mute === 'boolean' ? mute : null,
    deafened: typeof deaf === 'boolean' ? deaf : null,
  };
};

const postTokens = async (form: Record<string, string>) => {
  const answer = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) {
    throw new Error(`Discord's token answer was ${answer.status}`);
  }
  return answer.json() as Promise<unknown>;
};

const failedCall = (state: DiscordCall['state']): DiscordCall => ({
  state,
  channel: null,
  people: [],
});

export const discordApi = ({
  file,
  pipes = DISCORD_PIPES,
  fetchTokens = postTokens,
}: DiscordApiOptions): DiscordApi => {
  // The pipe, once signed in, and whose account it is.
  let link: Link | undefined;
  let selfId: string | undefined;
  // While Discord asks the user (its "Authorize?" waits on them).
  let approving = false;
  // One sign-in at a time: the phone asks every few seconds.
  let signingIn: Promise<DiscordCall['state'] | undefined> | undefined;

  // Asks for a token and keeps it (beside the app's id and secret, and
  // anything else the file has).
  const newTokens = async (form: Record<string, string>) => {
    const body = record(await fetchTokens(form)) ?? {};
    const accessToken = text(body.access_token);
    if (!accessToken) {
      throw new Error("Discord's token answer had no token");
    }
    const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 0;
    writeSaved(file, {
      ...readSaved(file),
      accessToken,
      refreshToken: text(body.refresh_token),
      expiresAt: Date.now() + expiresIn * 1000,
    });
    return accessToken;
  };

  const authenticate = async (open: Link, token: string) => {
    const answer = record(
      await open.request('AUTHENTICATE', { access_token: token }),
    );
    selfId = text(record(answer?.user)?.id);
    link = open;
  };

  // Signs in with the kept token, refreshed if need be; undefined when
  // signed in, else why not.
  const signIn = async (
    approve: boolean,
  ): Promise<DiscordCall['state'] | undefined> => {
    const saved = savedIn(readSaved(file));
    if (!saved) {
      return 'notSetUp';
    }
    const open = await openLink(pipes, saved.clientId);
    if (!open) {
      return 'noDiscord';
    }
    const app = {
      client_id: saved.clientId,
      client_secret: saved.clientSecret,
    };
    let token = saved.accessToken;
    const runningOut =
      saved.expiresAt !== undefined &&
      saved.expiresAt - Date.now() < REFRESH_BEFORE_MS;
    if (saved.refreshToken && (!token || runningOut)) {
      token = await newTokens({
        ...app,
        grant_type: 'refresh_token',
        refresh_token: saved.refreshToken,
      }).catch(() => undefined);
    }
    if (token) {
      try {
        await authenticate(open, token);
        return undefined;
      } catch (error) {
        console.error("Discord's API refused the token:", error);
      }
    }
    if (!approve) {
      open.close();
      return 'needsApproval';
    }
    // Discord asks the user in its window; the answer comes when they've
    // chosen, so the call says "approving" meanwhile.
    approving = true;
    void (async () => {
      try {
        const answer = record(
          await open.request(
            'AUTHORIZE',
            { client_id: saved.clientId, scopes: SCOPES },
            APPROVE_MS,
          ),
        );
        const code = text(answer?.code);
        if (!code) {
          throw new Error('Discord gave no code');
        }
        const fresh = await newTokens({
          ...app,
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT,
        });
        await authenticate(open, fresh);
      } catch (error) {
        console.error("Discord's API wasn't approved:", error);
        open.close();
      } finally {
        approving = false;
      }
    })();
    return 'approving';
  };

  // Signed in, or why not.
  const ready = async (approve: boolean) => {
    if (link?.open) {
      return undefined;
    }
    link = undefined;
    if (approving) {
      return 'approving';
    }
    signingIn ??= signIn(approve)
      .catch((error: unknown) => {
        console.error("Discord's API couldn't be reached:", error);
        return 'failed' as const;
      })
      .finally(() => {
        signingIn = undefined;
      });
    return signingIn;
  };

  const call = async (approve = false): Promise<DiscordCall> => {
    const notReady = await ready(approve);
    if (notReady || !link) {
      return failedCall(notReady ?? 'failed');
    }
    try {
      return callIn(
        await link.request('GET_SELECTED_VOICE_CHANNEL', {}),
        selfId,
      );
    } catch (error) {
      console.error("Discord's call couldn't be read:", error);
      return failedCall('failed');
    }
  };

  // The pipe, signed in, for what's asked unseen every few seconds: after a
  // sign-in that failed it rests a while, rather than asking Discord's web
  // API for a token each time. (`call` still tries when the user looks.)
  let restUntil = 0;
  const signedIn = async () => {
    if (!link?.open && Date.now() < restUntil) {
      return undefined;
    }
    const notReady = await ready(false);
    if (notReady === 'needsApproval' || notReady === 'failed') {
      restUntil = Date.now() + REST_MS;
    }
    return notReady ? undefined : link;
  };

  const channelNow = async (open: Link) =>
    record(await open.request('GET_SELECTED_VOICE_CHANNEL', {}));

  // Servers' names, by id: they're asked for once.
  const servers = new Map<string, string>();
  const serverName = async (open: Link, id: string) => {
    const known = servers.get(id);
    if (known !== undefined) {
      return known;
    }
    const guild = record(await open.request('GET_GUILD', { guild_id: id }));
    const name = text(guild?.name) ?? '';
    servers.set(id, name);
    return name;
  };

  return {
    call,
    callNames: async () => {
      const open = await signedIn();
      return open && callNamesIn(await channelNow(open), selfId);
    },
    voice: async () => {
      const open = await signedIn();
      return open && voiceOf(await open.request('GET_VOICE_SETTINGS', {}));
    },
    panel: async () => {
      const open = await signedIn();
      if (!open) {
        return undefined;
      }
      const { muted, deafened } = voiceOf(
        await open.request('GET_VOICE_SETTINGS', {}),
      );
      const channel = await channelNow(open);
      const id = text(channel?.id);
      if (!channel || !id) {
        return { muted, deafened };
      }
      // A call with a friend is in no server.
      const guild = text(channel.guild_id);
      return {
        muted,
        deafened,
        voice: {
          channel: text(channel.name) ?? '',
          server: guild ? await serverName(open, guild) : '',
          live: false,
          ...(guild && {
            link: `https://discord.com/channels/${guild}/${id}`,
          }),
        },
      };
    },
    toggle: async (which) => {
      const open = await signedIn();
      if (!open) {
        return undefined;
      }
      const now = voiceOf(await open.request('GET_VOICE_SETTINGS', {}));
      return voiceOf(
        await open.request(
          'SET_VOICE_SETTINGS',
          which === 'mute' ? { mute: !now.muted } : { deaf: !now.deafened },
        ),
      );
    },
    hush: async () => {
      const open = await signedIn();
      if (!open) {
        return undefined;
      }
      if (!text((await channelNow(open))?.id)) {
        return false;
      }
      const now = voiceOf(await open.request('GET_VOICE_SETTINGS', {}));
      // Deafened, they can't be heard either.
      if (now.muted !== false || now.deafened) {
        return false;
      }
      await open.request('SET_VOICE_SETTINGS', { mute: true });
      return true;
    },
    unhush: async () => {
      const open = await signedIn();
      const now = open && voiceOf(await open.request('GET_VOICE_SETTINGS', {}));
      if (now?.muted) {
        await open?.request('SET_VOICE_SETTINGS', { mute: false });
      }
    },
    join: async (channelId) => {
      const open = await signedIn();
      if (!open) {
        return undefined;
      }
      const now = text((await channelNow(open))?.id) ?? null;
      if (now === channelId) {
        return 'already';
      }
      // `force`: even out of another channel.
      await open.request('SELECT_VOICE_CHANNEL', {
        channel_id: channelId,
        ...(channelId !== null && { force: true }),
      });
      return 'done';
    },
    devices: async () => {
      const open = await signedIn();
      return open && devicesOf(await open.request('GET_VOICE_SETTINGS', {}));
    },
    setDevices: async ({ input, output }) => {
      const open = await signedIn();
      if (!open) {
        return undefined;
      }
      // Each side only if it's given (`&&` spreads nothing when it isn't).
      return devicesOf(
        await open.request('SET_VOICE_SETTINGS', {
          ...(input !== undefined && { input: { device_id: input } }),
          ...(output !== undefined && { output: { device_id: output } }),
        }),
      );
    },
    setPerson: async (id, { volume, muted }) => {
      const notReady = await ready(false);
      if (notReady || !link) {
        return failedCall(notReady ?? 'failed');
      }
      try {
        await link.request('SET_USER_VOICE_SETTINGS', {
          user_id: id,
          ...(volume !== undefined && { volume: amplitudeOf(volume) }),
          ...(muted !== undefined && { mute: muted }),
        });
      } catch (error) {
        console.error("Discord's volume couldn't be set:", error);
      }
      return call();
    },
    close: () => {
      link?.close();
      link = undefined;
    },
  };
};
