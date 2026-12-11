// Discord's streams (discord-streams.ts), with a fake of what its class
// answers from Discord's window.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  discordStreams,
  streamsIn,
  streamsNotice,
  streamVolumeIn,
  type CallNames,
} from './discord-streams';

describe("the class's answers", () => {
  it('list the streams, each watched or not', () => {
    expect(
      streamsIn('streams\nstream watched taco00442\r\nstream unwatched .amy\n'),
    ).toEqual({
      state: 'inCall',
      partial: false,
      streams: [
        { id: 'taco00442', watching: true },
        { id: '.amy', watching: false },
      ],
    });
    expect(streamsIn('streams partial\n').partial).toBe(true);
    expect(streamsIn('notShown\n').state).toBe('notShown');
    expect(streamsIn('').state).toBe('failed');
  });

  it("say a volume, and what went wrong in the user's words", () => {
    expect(streamVolumeIn('volume 75\n')).toBe(75);
    expect(streamVolumeIn('missing Stream Volume\n')).toBeUndefined();
    expect(streamsNotice('ok\n')).toBeUndefined();
    expect(streamsNotice('missing stream\n')).toBe(
      "That stream isn't in Discord's call any more",
    );
    expect(streamsNotice('missing Start watching multiple streams\n')).toBe(
      'Discord\'s "Start watching multiple streams" wasn\'t found',
    );
  });
});

describe("Discord's streams", () => {
  // What the window shows, and each call on the class.
  let window: string;
  let volume: string;
  let asked: string[];
  const names: CallNames = {
    own: 'teq',
    names: new Map([
      ['teq', 'Teq'],
      ['taco00442', 'Taco'],
    ]),
  };
  const create = () =>
    discordStreams({
      ask: async (call) => {
        const name = /::(\w+)\(/.exec(call)![1]!;
        asked.push(name);
        return name === 'List' ? window : name === 'Volume' ? volume : 'ok\n';
      },
      callNames: async () => names,
      bringForward: async () => void asked.push('forward'),
    });

  beforeEach(() => {
    window =
      'streams\nstream watched taco00442\nstream unwatched zed\nstream watched teq\n';
    volume = 'volume 75\n';
    asked = [];
  });

  it("go by Discord's names, the user's own left out, with the volume of one being watched", async () => {
    expect(await create().list(true)).toEqual({
      state: 'inCall',
      streams: [
        { id: 'taco00442', name: 'Taco', watching: true, volume: 75 },
        { id: 'zed', name: 'zed', watching: false, volume: null },
      ],
    });
  });

  it('have their volume read once, and again when shown afresh', async () => {
    const streams = create();
    await streams.list();
    await streams.list();
    expect(asked).toEqual(['List', 'Volume', 'List']);
    await streams.list(true);
    expect(asked.slice(3)).toEqual(['List', 'Volume']);
  });

  it('take the volume they are set to', async () => {
    const streams = create();
    await streams.list();
    volume = 'volume 40\n';
    await streams.setVolume('taco00442', 40);
    expect((await streams.list()).streams[0]).toMatchObject({ volume: 40 });
    expect(asked).toEqual(['List', 'Volume', 'Volume', 'List']);
  });

  it('stay listed while the page hides their tiles, or a menu covers it', async () => {
    const streams = create();
    await streams.list();
    window = 'streams partial\nstream watched taco00442\n';
    expect((await streams.list()).streams).toHaveLength(2);
    window = 'busy\n';
    expect((await streams.list()).streams).toHaveLength(2);
    window = 'notInVoice\n';
    expect(await streams.list()).toEqual({ state: 'notInVoice', streams: [] });
  });

  it('are watched with Discord brought to the front, and closed where it is', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const streams = create();
    expect(await streams.act('watch', ['taco00442'])).toBeUndefined();
    expect(await streams.act('close', ['taco00442'])).toBeUndefined();
    expect(asked).toEqual(['forward', 'Watch', 'Close']);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
