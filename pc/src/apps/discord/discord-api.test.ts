// Discord's local API (discord-api.ts): its messages, its volume curve, the
// call in its answers, signing in, and what it does, against a fake Discord on a pipe of
// the test's own.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  amplitudeOf,
  callIn,
  callNamesIn,
  discordApi,
  frameBytes,
  framesIn,
  percentOf,
  type DiscordApi,
} from './discord-api';

describe('messages', () => {
  it('go out with their op and length, and come back whole, a part left for later', () => {
    const one = frameBytes(1, { cmd: 'AUTHENTICATE', nonce: 'a' });
    const two = frameBytes(3, { ping: 'é' });
    expect(one.readUInt32LE(0)).toBe(1);
    expect(one.readUInt32LE(4)).toBe(one.length - 8);
    const bytes = Buffer.concat([one, two]);
    const { frames, rest } = framesIn(bytes.subarray(0, bytes.length - 3));
    expect(frames).toEqual([
      { op: 1, body: { cmd: 'AUTHENTICATE', nonce: 'a' } },
    ]);
    expect(framesIn(Buffer.concat([rest, bytes.subarray(-3)])).frames).toEqual([
      { op: 3, body: { ping: 'é' } },
    ]);
  });
});

describe("Discord's volume curve", () => {
  it("matches Discord's menu, as read off the user's Discord", () => {
    expect(amplitudeOf(100)).toBeCloseTo(100);
    expect(amplitudeOf(50)).toBeCloseTo(14.36, 2);
    expect(amplitudeOf(150)).toBeCloseTo(141.25, 2);
    expect(percentOf(19.95262336730957)).toBe(56);
    expect(percentOf(14.358729362487793)).toBe(50);
    expect(percentOf(141.25375366210938)).toBe(150);
    expect(amplitudeOf(0)).toBe(0);
    expect(amplitudeOf(200)).toBeLessThanOrEqual(200);
    expect(percentOf(100)).toBe(100);
    expect(percentOf(110)).toBe(114);
    expect(percentOf(200)).toBe(200);
    expect(percentOf(0)).toBe(0);
  });

  it('gives every percent back the same', () => {
    for (let percent = 0; percent <= 200; percent++) {
      expect(percentOf(amplitudeOf(percent))).toBe(percent);
    }
  });
});

const person = (id: string, user: object, more: object = {}) => ({
  user: { id, username: 'name', ...user },
  nick: '',
  volume: 100,
  mute: false,
  ...more,
});

describe('the call in an answer', () => {
  it('is not in voice without a channel', () => {
    expect(callIn(null)).toEqual({
      state: 'notInVoice',
      channel: null,
      people: [],
    });
  });

  it('names each as Discord shows them, by name, the user left out', () => {
    const channel = {
      name: 'General',
      voice_states: [
        person('1', { username: 'teq' }),
        person('2', { username: 'zed', global_name: 'Zed' }, { volume: 50 }),
        person('3', { username: 'amy' }, { nick: 'Amy (mod)', mute: true }),
        { user: { username: 'no id' } },
      ],
    };
    expect(callIn(channel, '1')).toEqual({
      state: 'inCall',
      channel: 'General',
      people: [
        { id: '3', name: 'Amy (mod)', volume: 100, muted: true },
        { id: '2', name: 'Zed', volume: percentOf(50), muted: false },
      ],
    });
  });
});

describe("the call's names", () => {
  it('are by username, as Discord shows them, with which is the user', () => {
    const channel = {
      voice_states: [
        person('1', { username: 'teq', global_name: 'Teq' }),
        person('2', { username: 'taco00442' }, { nick: 'Taco' }),
      ],
    };
    const { own, names } = callNamesIn(channel, '1');
    expect(own).toBe('teq');
    expect([...names]).toEqual([
      ['teq', 'Teq'],
      ['taco00442', 'Taco'],
    ]);
    expect(callNamesIn(null, '1').names.size).toBe(0);
  });
});

// A fake Discord: answers the handshake, AUTHORIZE with a code,
// AUTHENTICATE for the token "good" only, and the call; records the
// commands it was sent.
const fakeDiscord = async () => {
  const pipe = `\\\\?\\pipe\\iris-test-discord-${randomUUID()}`;
  const sent: { cmd: string; args: Record<string, unknown> }[] = [];
  const fake = {
    pipe,
    sent,
    channel: {
      name: 'General',
      voice_states: [person('1', {}), person('2', { username: 'teq' })],
    } as object | null,
    settings: { mute: false, deaf: false } as object,
    // Held until the test lets it go, as the user takes a moment.
    approve: undefined as (() => void) | undefined,
    // Discord quitting: its pipe closed, and gone.
    stop: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) {
          socket.destroy();
        }
        server.close(() => resolve());
      }),
  };
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    let bytes = Buffer.alloc(0) as Buffer<ArrayBufferLike>;
    const reply = (body: object) => socket.write(frameBytes(1, body));
    socket.on('data', (chunk) => {
      const { frames, rest } = framesIn(Buffer.concat([bytes, chunk]));
      bytes = rest;
      for (const { op, body } of frames) {
        if (op === 0) {
          reply({ cmd: 'DISPATCH', evt: 'READY', data: { v: 1 } });
          continue;
        }
        const { cmd, args, nonce } = body as {
          cmd: string;
          args: Record<string, unknown>;
          nonce: string;
        };
        sent.push({ cmd, args });
        const answer = (data: unknown) =>
          reply({ cmd, data, nonce, evt: null });
        if (cmd === 'AUTHORIZE') {
          fake.approve = () => answer({ code: 'the code' });
        } else if (cmd === 'AUTHENTICATE') {
          if (args.access_token === 'good') {
            answer({ user: { id: '1' } });
          } else {
            reply({
              cmd,
              nonce,
              evt: 'ERROR',
              data: { code: 4009, message: 'Invalid token' },
            });
          }
        } else if (cmd === 'GET_SELECTED_VOICE_CHANNEL') {
          answer(fake.channel);
        } else if (cmd === 'GET_VOICE_SETTINGS') {
          answer(fake.settings);
        } else if (cmd === 'SET_VOICE_SETTINGS') {
          fake.settings = { ...fake.settings, ...args };
          answer(fake.settings);
        } else if (cmd === 'GET_GUILD') {
          answer({ id: args.guild_id, name: 'serfer' });
        } else {
          answer({});
        }
      }
    });
    socket.on('error', () => {});
  });
  server.on('connection', (socket) => sockets.add(socket));
  await new Promise<void>((resolve) => server.listen(pipe, resolve));
  closers.push(() => fake.stop());
  return fake;
};

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) {
    await close();
  }
});

const until = async (check: () => boolean) => {
  for (let tries = 0; !check(); tries++) {
    if (tries > 200) {
      throw new Error('waited too long');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const fileIn = () =>
  path.join(process.env.IRIS_DATA_DIR ?? '', 'discord-api.json');

const save = (saved: object) =>
  fs.writeFileSync(
    fileIn(),
    JSON.stringify({ clientId: '123', clientSecret: 'shh', ...saved }),
  );

describe('signing in', () => {
  const forms: Record<string, string>[] = [];
  const open = (pipes: string[]): DiscordApi => {
    forms.length = 0;
    const api = discordApi({
      file: fileIn(),
      pipes,
      fetchTokens: async (form) => {
        forms.push(form);
        return {
          access_token: 'good',
          refresh_token: 'again',
          expires_in: 604800,
        };
      },
    });
    closers.push(() => api.close());
    return api;
  };

  it("says when the app isn't set up, or Discord isn't running", async () => {
    const fake = await fakeDiscord();
    expect((await open([fake.pipe]).call()).state).toBe('notSetUp');
    save({});
    expect((await open([`${fake.pipe}-gone`]).call()).state).toBe('noDiscord');
  });

  it("asks Discord's approval only when asked to, then keeps the token", async () => {
    const fake = await fakeDiscord();
    save({});
    const api = open([fake.pipe]);
    expect((await api.call()).state).toBe('needsApproval');
    expect((await api.call(true)).state).toBe('approving');
    expect((await api.call()).state).toBe('approving');
    await until(() => fake.approve !== undefined);
    fake.approve!();
    await until(() => fake.sent.some((each) => each.cmd === 'AUTHENTICATE'));
    expect(await api.call()).toEqual({
      state: 'inCall',
      channel: 'General',
      people: [{ id: '2', name: 'teq', volume: 100, muted: false }],
    });
    expect(forms).toEqual([
      {
        client_id: '123',
        client_secret: 'shh',
        grant_type: 'authorization_code',
        code: 'the code',
        redirect_uri: 'http://localhost',
      },
    ]);
    expect(fake.sent[0]).toEqual({
      cmd: 'AUTHORIZE',
      args: {
        client_id: '123',
        scopes: ['rpc', 'rpc.voice.read', 'rpc.voice.write'],
      },
    });
    const kept = JSON.parse(fs.readFileSync(fileIn(), 'utf8'));
    expect(kept).toMatchObject({
      clientId: '123',
      clientSecret: 'shh',
      accessToken: 'good',
      refreshToken: 'again',
    });
  });

  it('uses a kept token, refreshing one running out', async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() });
    expect((await open([fake.pipe]).call()).state).toBe('inCall');
    expect(forms).toEqual([
      {
        client_id: '123',
        client_secret: 'shh',
        grant_type: 'refresh_token',
        refresh_token: 'r1',
      },
    ]);
  });

  it("sets a person's volume as Discord's amplitude, and their mute", async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'good' });
    const api = open([fake.pipe]);
    fake.channel = null;
    expect((await api.setPerson('2', { volume: 99 })).state).toBe('notInVoice');
    await api.setPerson('2', { muted: true });
    const sets = fake.sent.filter(
      (each) => each.cmd === 'SET_USER_VOICE_SETTINGS',
    );
    expect(sets.map((each) => each.args)).toEqual([
      { user_id: '2', volume: amplitudeOf(99) },
      { user_id: '2', mute: true },
    ]);
  });

  it('mutes and deafens the user, the other way round from now', async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'good' });
    const api = open([fake.pipe]);
    fake.settings = { mute: false, deaf: true };
    expect(await api.voice()).toEqual({
      found: true,
      muted: false,
      deafened: true,
    });
    await api.toggle('mute');
    await api.toggle('deafen');
    expect(
      fake.sent
        .filter((each) => each.cmd === 'SET_VOICE_SETTINGS')
        .map((each) => each.args),
    ).toEqual([{ mute: true }, { deaf: false }]);
    expect(await api.voice()).toEqual({
      found: true,
      muted: true,
      deafened: false,
    });
  });

  it('hushes the user only in a call, where they can be heard', async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'good' });
    const api = open([fake.pipe]);
    const sets = () =>
      fake.sent
        .filter((each) => each.cmd === 'SET_VOICE_SETTINGS')
        .map((each) => each.args);
    fake.channel = null;
    expect(await api.hush()).toBe(false);
    fake.channel = { id: '20', name: 'General' };
    fake.settings = { mute: true, deaf: false };
    expect(await api.hush()).toBe(false);
    fake.settings = { mute: false, deaf: true };
    expect(await api.hush()).toBe(false);
    expect(sets()).toEqual([]);
    fake.settings = { mute: false, deaf: false };
    expect(await api.hush()).toBe(true);
    await api.unhush();
    // Unmuted by the user meanwhile: nothing more to do.
    await api.unhush();
    expect(sets()).toEqual([{ mute: true }, { mute: false }]);
  });

  it("tells the user's voice channel and its server", async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'good' });
    const api = open([fake.pipe]);
    fake.channel = { id: '20', name: 'General', guild_id: '10' };
    const inGeneral = {
      muted: false,
      deafened: false,
      voice: {
        channel: 'General',
        server: 'serfer',
        live: false,
        link: 'https://discord.com/channels/10/20',
      },
    };
    expect(await api.panel()).toEqual(inGeneral);
    expect(await api.panel()).toEqual(inGeneral);
    // The server's name is asked for once.
    expect(fake.sent.filter((each) => each.cmd === 'GET_GUILD')).toHaveLength(
      1,
    );
    fake.channel = null;
    expect(await api.panel()).toEqual({ muted: false, deafened: false });
  });

  it('joins and leaves a voice channel', async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'good' });
    const api = open([fake.pipe]);
    fake.channel = { id: '20', name: 'General', guild_id: '10' };
    expect(await api.join('20')).toBe('already');
    expect(await api.join('30')).toBe('done');
    expect(await api.join(null)).toBe('done');
    fake.channel = null;
    expect(await api.join(null)).toBe('already');
    expect(
      fake.sent
        .filter((each) => each.cmd === 'SELECT_VOICE_CHANNEL')
        .map((each) => each.args),
    ).toEqual([{ channel_id: '30', force: true }, { channel_id: null }]);
  });

  it('rests after Discord refuses, until the user looks', async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'bad' });
    const api = open([fake.pipe]);
    expect(await api.voice()).toBeUndefined();
    expect(await api.voice()).toBeUndefined();
    expect(
      fake.sent.filter((each) => each.cmd === 'AUTHENTICATE'),
    ).toHaveLength(1);
    save({ accessToken: 'good' });
    expect((await api.call()).state).toBe('inCall');
    expect(await api.voice()).toMatchObject({ found: true });
  });

  it('says Discord has gone once it quits', async () => {
    const fake = await fakeDiscord();
    save({ accessToken: 'good' });
    const api = open([fake.pipe]);
    expect((await api.call()).state).toBe('inCall');
    await fake.stop();
    // A moment for the pipe's closing to arrive.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await api.call()).state).toBe('noDiscord');
  });
});
