import { describe, expect, it } from 'vitest';
import { vlcCopiesIn } from './vlc';

describe('vlcCopiesIn', () => {
  it("counts tasklist's lines for VLC", () => {
    expect(
      vlcCopiesIn(
        '"vlc.exe","6032","Console","1","166,480 K"\r\n' +
          '"vlc.exe","10508","Console","1","402,112 K"\r\n',
      ),
    ).toBe(2);
  });

  it('counts none when tasklist found nothing', () => {
    expect(
      vlcCopiesIn(
        'INFO: No tasks are running which match the specified criteria.\r\n',
      ),
    ).toBe(0);
    // A tasklist that failed prints nothing.
    expect(vlcCopiesIn('')).toBe(0);
  });
});
