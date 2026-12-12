// What the user is told after Discord's menu's actions (discord.ts), from
// the answers its C# class gives.
import { describe, expect, it } from 'vitest';
import {
  discordCommand,
  discordNotice,
  withRecentVoice,
  type VoiceChannelSeen,
} from './discord';

const seen = (server: number, channel: number, name = 'General') => ({
  channel: name,
  server: `server ${server}`,
  link: `https://discord.com/channels/${server}/${channel}`,
});

describe('the recent server channels', () => {
  it('puts the newest first', () => {
    expect(withRecentVoice([seen(1, 10)], seen(2, 20))).toEqual([
      seen(2, 20),
      seen(1, 10),
    ]);
  });

  it("keeps one channel a server: a newer one replaces the server's earlier", () => {
    expect(
      withRecentVoice([seen(2, 20), seen(1, 10)], seen(1, 11, 'Games')),
    ).toEqual([seen(1, 11, 'Games'), seen(2, 20)]);
  });

  it('moves a channel seen again to the front', () => {
    expect(withRecentVoice([seen(2, 20), seen(1, 10)], seen(1, 10))).toEqual([
      seen(1, 10),
      seen(2, 20),
    ]);
  });

  it('keeps at most 5', () => {
    const six = [1, 2, 3, 4, 5].map((n) => seen(n, n));
    expect(withRecentVoice(six, seen(6, 6)).map((each) => each.server)).toEqual(
      ['server 6', 'server 1', 'server 2', 'server 3', 'server 4'],
    );
  });

  it("leaves a call's out", () => {
    const list: VoiceChannelSeen[] = [seen(1, 10)];
    const call = {
      channel: 'Mum',
      server: '',
      link: 'https://discord.com/channels/@me/55',
    };
    expect(withRecentVoice(list, call)).toEqual([seen(1, 10)]);
    expect(withRecentVoice(list, { ...call, link: '-' })).toEqual([
      seen(1, 10),
    ]);
  });
});

describe('Go Live', () => {
  it('says it went live', () => {
    expect(discordNotice('goLiveChrome', 'ok\n')).toBe(
      'Live on Discord with Chrome',
    );
    expect(discordNotice('goLiveVlc', 'ok\n')).toBe('Live on Discord with VLC');
  });

  it("says when the app to share isn't open", () => {
    expect(discordNotice('goLiveChrome', 'noWindow\n')).toBe(
      "Chrome isn't open",
    );
    expect(discordNotice('goLiveVlc', 'noWindow\n')).toBe("VLC isn't open");
  });

  it('says when a stream is already going', () => {
    expect(discordNotice('goLiveChrome', 'alreadyLive\n')).toBe(
      'Already live on Discord: stop that stream first',
    );
  });

  it('asks for a voice channel first', () => {
    expect(discordNotice('goLiveVlc', 'notInVoice\n')).toBe(
      'Join a voice channel in Discord first',
    );
  });

  it("looks for each app's window by its title", () => {
    expect(discordCommand('goLiveChrome')).toContain(
      "[IrisDiscord.Discord]::GoLive('Google Chrome')",
    );
    expect(discordCommand('goLiveVlc')).toContain(
      "[IrisDiscord.Discord]::GoLive('VLC media player')",
    );
  });
});
