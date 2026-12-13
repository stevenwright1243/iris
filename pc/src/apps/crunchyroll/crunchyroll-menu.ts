// Crunchyroll's menu on the Picture page: the theater's dubs and subtitles
// (crunchyroll.ts).
import type { PictureAppControl } from '../../contract';
import {
  MAX_TEXT,
  type AppMenu,
  type AppMenuContext,
  type Readers,
} from '../app-menu';

export type CrunchyrollMessage = Extract<
  PictureAppControl,
  { type: 'askCrunchyroll' | 'crunchyrollTrack' }
>;

export const crunchyrollReaders: Readers<CrunchyrollMessage> = {
  askCrunchyroll: () => ({ type: 'askCrunchyroll' }),
  crunchyrollTrack: ({ kind, name }) =>
    (kind === 'audio' || kind === 'subtitles') &&
    typeof name === 'string' &&
    name !== '' &&
    name.length <= MAX_TEXT
      ? { type: 'crunchyrollTrack', kind, name }
      : undefined,
};

export const crunchyrollMenu = ({
  windows,
  toViewer,
  notify,
  run,
}: AppMenuContext): AppMenu<CrunchyrollMessage> => {
  // Crunchyroll's dubs and subtitles (crunchyroll.ts), one picked first if
  // given. Not a click, so it doesn't wait its turn among them.
  const crunchyroll = async (pick?: {
    kind: 'audio' | 'subtitles';
    name: string;
  }) => {
    const tracks = await windows.crunchyroll(pick);
    if (
      tracks &&
      pick &&
      !tracks[pick.kind].some(
        ({ name, playing }) => playing && name === pick.name,
      )
    ) {
      notify(`Crunchyroll didn't change to ${pick.name}`);
    }
    toViewer({
      type: 'crunchyroll',
      state: tracks ? 'open' : 'noPlayer',
      audio: tracks?.audio ?? [],
      subtitles: tracks?.subtitles ?? [],
    });
  };

  return {
    take: (message) => {
      switch (message.type) {
        case 'askCrunchyroll':
          return run("Reading Crunchyroll's languages", () => crunchyroll());
        case 'crunchyrollTrack':
          return run("Changing Crunchyroll's language", () =>
            crunchyroll({ kind: message.kind, name: message.name }),
          );
      }
    },
  };
};
