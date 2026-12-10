import { describe, expect, it } from 'vitest';
import {
  crunchyrollCommand,
  crunchyrollTracksIn,
  isCrunchyroll,
} from './crunchyroll';

describe('a Chrome window showing Crunchyroll', () => {
  // Titles seen on the user's PC.
  it.each([
    'BOCCHI THE ROCK! Duodecimal Sunset - Watch on Crunchyroll - Google Chrome',
    'Watch Overgeared - Crunchyroll - Google Chrome',
  ])('is told by its title: %s', (title) => {
    expect(isCrunchyroll(title)).toBe(true);
  });

  it.each([
    'OneTab - Google Chrome',
    'Nick Creamer - Crunchyroll News - Google Chrome',
    'crunchyroll - Google Search - Google Chrome',
    'Sekiro: No Defeat | Official Trailer | Crunchyroll - YouTube - Google Chrome',
  ])('is not one titled: %s', (title) => {
    expect(isCrunchyroll(title)).toBe(false);
  });
});

describe("Crunchyroll's dubs and subtitles", () => {
  it('are read from the answer, names in any alphabet', () => {
    // "Japanese", "Русский" and "None" in base64; PowerShell ends its lines
    // with a carriage return.
    const answer =
      'menu\naudio on SmFwYW5lc2U=\nsubtitle off 0KDRg9GB0YHQutC40Lk=\nsubtitle on Tm9uZQ==\n\r\n';
    expect(crunchyrollTracksIn(answer)).toEqual({
      audio: [{ name: 'Japanese', playing: true }],
      subtitles: [
        { name: 'Русский', playing: false },
        { name: 'None', playing: true },
      ],
    });
  });

  it("aren't there without a player, or when reading them went wrong", () => {
    expect(crunchyrollTracksIn('noPlayer\r\n')).toBeUndefined();
    expect(crunchyrollTracksIn('')).toBeUndefined();
  });

  it("are picked by a name that can't break out of the PowerShell line", () => {
    const command = crunchyrollCommand(42, {
      kind: 'subtitles',
      name: "'); Remove-Item x",
    });
    expect(command).not.toContain('Remove-Item');
    expect(command).not.toContain('\n');
    expect(command).toContain("Tracks(42, 'subtitle', '");
  });
});
