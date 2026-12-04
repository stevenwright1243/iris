import { describe, expect, it } from 'vitest';
import { appVolumeCommand, volumeNotice } from './app-volume';

describe("the app in focus's volume", () => {
  it('says its level, that it is muted, or that it makes no sound', () => {
    expect(volumeNotice('chrome', 'ok 45 0')).toBe('chrome 45%');
    expect(volumeNotice('vlc', 'ok 80 1')).toBe('vlc muted (80%)');
    expect(volumeNotice('notepad', 'none')).toBe(
      "notepad isn't playing any sound",
    );
  });

  it("asks for the program's name only, and nothing else gets in", () => {
    expect(appVolumeCommand('chrome', 'up')).toContain(
      "[IrisAudio.Mixer]::Change('chrome', 'up', 0.05)",
    );
    expect(appVolumeCommand("a'; Stop-Computer; '", 'mute')).toContain(
      "Change('aStop-Computer', 'mute'",
    );
  });
});
