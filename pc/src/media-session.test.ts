import { describe, expect, it } from 'vitest';
import { playPauseWay, togglePlayPauseCommand } from './media-session';

describe('play/pause for the app in focus', () => {
  it("goes to VLC's remote control, and to every other app's own media session", () => {
    expect(playPauseWay('vlc')).toBe('vlcRemote');
    expect(playPauseWay('chrome')).toBe('session');
    expect(playPauseWay('Spotify')).toBe('session');
  });

  it("looks for the app's name in the session's app id, and nothing else gets in", () => {
    expect(togglePlayPauseCommand('chrome')).toContain("-like '*chrome*'");
    expect(togglePlayPauseCommand("a'; Stop-Computer; '")).toContain(
      "-like '*aStop-Computer*'",
    );
  });
});
