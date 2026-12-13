// The fake of the media part of the Windows port (media-port.ts), for the
// tests: its fields in the fake PC, and the fake port that reads and records
// them. Only tests import it (through test-server.ts).
import type { SkipName } from './contract';
import type { SharedFakeState } from './fake-shared';
import type { MediaPort, MediaSession } from './media-port';

/** What the media fake was asked to do. */
export type MediaInput =
  | { playPause: true }
  | { skip: SkipName }
  | { appVolume: 'up' | 'down' | 'mute' };

export interface MediaFakeState {
  // Windows' media sessions.
  mediaSessions: MediaSession[];
  // What play/pause says when the app in focus has nothing to play.
  playPauseNotice: string | undefined;
  // What a skip button says (VLC not answering).
  skipNotice: string | undefined;
}

export const freshMediaFake = (): MediaFakeState => ({
  mediaSessions: [],
  playPauseNotice: undefined,
  skipNotice: undefined,
});

export const fakeMediaPort = (
  fake: MediaFakeState & Pick<SharedFakeState, 'input'>,
): MediaPort => ({
  mediaSessions: async () => fake.mediaSessions,
  playPause: async () => {
    fake.input.push({ playPause: true });
    return fake.playPauseNotice;
  },
  skip: async (skip) => {
    fake.input.push({ skip });
    return fake.skipNotice;
  },
  appVolume: async (what) => {
    fake.input.push({ appVolume: what });
    return `chrome ${what}`;
  },
});
