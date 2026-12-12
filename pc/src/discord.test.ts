// What the user is told after Discord's menu's actions (discord.ts), from
// the answers its C# class gives.
import { describe, expect, it } from 'vitest';
import { discordCommand, discordNotice } from './discord';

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
