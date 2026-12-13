// The fake of VLC's part of the Windows port (vlc-port.ts), for the tests:
// its fields in the fake PC, and the fake port that reads and records them.
// Only tests import it (through test-server.ts).
import type { VlcButtonName } from '../../contract';
import type { SharedFakeState } from '../../fake-shared';
import type { VlcState } from '../../vlc';
import type { VlcPort } from './vlc-port';

/** What VLC's fake was asked to do. */
export type VlcInput =
  | { play: string }
  | { playAll: string[] }
  | { vlcTrack: 'audio' | 'subtitles'; id: number }
  | { vlcButton: VlcButtonName }
  | { vlcForward: true };

export interface VlcFakeState {
  // What VLC says of itself.
  vlc: VlcState;
  // VLC's window title and what it says of its file.
  vlcTitle: string | undefined;
  vlcFile: string | 'paused' | undefined;
}

export const freshVlcFake = (): VlcFakeState => ({
  vlc: { state: 'noVlc' },
  vlcTitle: undefined,
  vlcFile: undefined,
});

export const fakeVlcPort = (
  fake: VlcFakeState & Pick<SharedFakeState, 'input'>,
): VlcPort => ({
  vlcTitle: () => fake.vlcTitle,
  vlcOpenFile: async () => fake.vlcFile,
  // The stall watcher isn't run by the test server (main.ts starts it).
  vlcPlayback: async () => undefined,
  reopenVlcAt: async () => false,
  playInVlc: async (file) => {
    fake.input.push({ play: file });
    return true;
  },
  vlcState: async () => fake.vlc,
  vlcTrack: async (kind, id) => {
    fake.input.push({ vlcTrack: kind, id });
    return fake.vlc;
  },
  vlcButton: async (button) => {
    fake.input.push({ vlcButton: button });
    if (button === 'volumeUp') {
      return { volume: 105 };
    }
    return button === 'nextVideo' ? fake.vlc : undefined;
  },
  bringVlcForward: async () => {
    fake.input.push({ vlcForward: true });
    return true;
  },
  playVideosInVlc: async (files) => {
    fake.input.push({ playAll: files });
    return true;
  },
});
