// The Windows port's part for Crunchyroll, which runs in Chrome (see
// windows-port.ts): the dubs and subtitles of its player. Its fake, for the
// tests, is crunchyroll-fake.ts.
import { nameOf } from '../../app-windows';
import type { QuietAsk } from '../../powershell-session';
import { topLevelWindows } from '../../win32';
import {
  crunchyrollCommand,
  crunchyrollTracksIn,
  isCrunchyroll,
  type CrunchyrollTracks,
} from './crunchyroll';

export interface CrunchyrollPort {
  /**
   * The dubs and subtitles of the episode Crunchyroll's player has open in
   * Chrome (crunchyroll.ts), having first picked `pick` if given;
   * undefined without one. Never rejects.
   */
  crunchyroll(pick?: {
    kind: 'audio' | 'subtitles';
    name: string;
  }): Promise<CrunchyrollTracks | undefined>;
}

/**
 * The real Crunchyroll part; `askUi` asks the PowerShell kept for the
 * buttons of Discord and Crunchyroll (UI Automation over a whole window).
 */
export const realCrunchyrollPort = ({
  askUi,
}: {
  askUi: QuietAsk;
}): CrunchyrollPort => ({
  // In the front-most Chrome window showing Crunchyroll.
  crunchyroll: async (pick) => {
    const window = topLevelWindows().find(
      ({ exe, title }) =>
        exe !== null &&
        nameOf(exe).toLowerCase() === 'chrome' &&
        isCrunchyroll(title),
    );
    if (!window) {
      return undefined;
    }
    const answer = await askUi(
      crunchyrollCommand(window.hwnd, pick),
      "Crunchyroll's dubs and subtitles",
    );
    const tracks = crunchyrollTracksIn(answer);
    if (!tracks && !/noPlayer/.test(answer)) {
      console.error(`Crunchyroll's dubs and subtitles: ${answer.trim()}`);
    }
    return tracks;
  },
});
