// Discord hushed while the user dictates (discord-hush.ts), with a fake
// Discord.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDiscordHush } from './discord-hush';

// Whether Discord would mute (in a call and not muted already), and what
// was asked of it.
let mutes = true;
let asked: string[];

const windows = {
  hushDiscord: async () => {
    // A moment, as Discord takes.
    await new Promise((resolve) => setTimeout(resolve, 5));
    asked.push('mute');
    return mutes;
  },
  unhushDiscord: async () => void asked.push('unmute'),
};

beforeEach(() => {
  mutes = true;
  asked = [];
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

describe('Discord, while the user dictates', () => {
  it('is muted, and unmuted after', async () => {
    const end = createDiscordHush(windows, 10).begin();
    await settled();
    expect(asked).toEqual(['mute']);
    end();
    end();
    await settled();
    expect(asked).toEqual(['mute', 'unmute']);
  });

  it('is left muted if it was already', async () => {
    mutes = false;
    const end = createDiscordHush(windows, 10).begin();
    await settled();
    end();
    await settled();
    expect(asked).toEqual(['mute']);
  });

  it('is unmuted even when the dictation ends before it has muted', async () => {
    const end = createDiscordHush(windows, 0).begin();
    // Asked by now, and not yet done.
    await new Promise((resolve) => setTimeout(resolve, 1));
    end();
    await settled();
    expect(asked).toEqual(['mute', 'unmute']);
  });

  it('stays muted until every dictation is over', async () => {
    const hush = createDiscordHush(windows, 10);
    const first = hush.begin();
    const second = hush.begin();
    first();
    await settled();
    expect(asked).toEqual(['mute']);
    second();
    await settled();
    expect(asked).toEqual(['mute', 'unmute']);
  });

  it('is unmuted when Iris closes', async () => {
    const hush = createDiscordHush(windows, 10);
    hush.begin();
    await settled();
    hush.close();
    await settled();
    expect(asked).toEqual(['mute', 'unmute']);
  });

  it('going wrong stops nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = {
      ...windows,
      hushDiscord: async () => {
        throw new Error('no Discord');
      },
    };
    const end = createDiscordHush(broken, 10).begin();
    await settled();
    end();
    await settled();
    expect(asked).toEqual([]);
    vi.restoreAllMocks();
  });
});
