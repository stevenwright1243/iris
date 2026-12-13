// The fake of Crunchyroll's part of the Windows port (crunchyroll-port.ts),
// for the tests: its fields in the fake PC, and the fake port that reads
// them. Only tests import it (through test-server.ts).
import type { CrunchyrollTracks } from './crunchyroll';
import type { CrunchyrollPort } from './crunchyroll-port';

export interface CrunchyrollFakeState {
  // Crunchyroll's dubs and subtitles (undefined: no player), and whether a
  // pick there works.
  crunchyroll: CrunchyrollTracks | undefined;
  crunchyrollPicks: boolean;
}

export const freshCrunchyrollFake = (): CrunchyrollFakeState => ({
  crunchyroll: undefined,
  crunchyrollPicks: true,
});

export const fakeCrunchyrollPort = (
  fake: CrunchyrollFakeState,
): CrunchyrollPort => ({
  crunchyroll: async (pick) => {
    if (pick && fake.crunchyroll && fake.crunchyrollPicks) {
      fake.crunchyroll = {
        ...fake.crunchyroll,
        [pick.kind]: fake.crunchyroll[pick.kind].map(({ name }) => ({
          name,
          playing: name === pick.name,
        })),
      };
    }
    return fake.crunchyroll;
  },
});
