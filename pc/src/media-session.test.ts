import { describe, expect, it } from 'vitest';
import {
  playPauseWay,
  restartCommand,
  skipNextCommand,
  togglePlayPauseCommand,
} from './media-session';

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

  it('goes back to the start, or on to what is next, in that session', () => {
    expect(restartCommand('chrome')).toContain("-like '*chrome*'");
    expect(restartCommand('chrome')).toContain(
      'TryChangePlaybackPositionAsync(0)',
    );
    expect(skipNextCommand('Spotify')).toContain("-like '*Spotify*'");
    expect(skipNextCommand('Spotify')).toContain('TrySkipNextAsync()');
  });
});
