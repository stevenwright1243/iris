import { describe, expect, it } from 'vitest';
import {
  compareNames,
  isSample,
  isVideoFile,
  tidyName,
  withoutCommonStart,
} from './video-names';

describe('tidyName', () => {
  // Hermit Purple's examples, from the user's folder.
  it.each([
    [
      'Gurren.Lagann.S01E01.1080p.BluRay.Dual-Audio.Opus2.0.x265-Mehul.mkv',
      'Gurren Lagann S01E01',
    ],
    ['[Anime Time] Show (Part 2) [NF][Dual Audio]', 'Show (Part 2)'],
    ['A Film (2019) 1080p WEB-DL', 'A Film (2019)'],
    ['Web Therapy', 'Web Therapy'],
  ])('tidies %s', (name, tidied) => {
    expect(tidyName(name)).toBe(tidied);
  });
});

describe('the rest of the names', () => {
  it('drops the words every name starts with', () => {
    expect(
      withoutCommonStart(['Gurren Lagann S01E01', 'Gurren Lagann S01E02']),
    ).toEqual(['S01E01', 'S01E02']);
    expect(withoutCommonStart(['Alone'])).toEqual(['Alone']);
  });

  it('orders numbers by value, and knows videos and samples', () => {
    expect(['Ep 10', 'Ep 2'].sort(compareNames)).toEqual(['Ep 2', 'Ep 10']);
    expect(isVideoFile('a.MKV')).toBe(true);
    expect(isVideoFile('a.ts')).toBe(false);
    expect(isSample('Sample')).toBe(true);
    expect(isSample('Samplers')).toBe(false);
  });
});
