// qBittorrent's settings file's Web UI port, and its API's torrents as
// Iris reads them (qbittorrent.ts).
import { describe, expect, it } from 'vitest';
import { torrentIn, webUiPort } from './qbittorrent';

describe("the Web UI's port", () => {
  it("is [WebUI]'s Port (qBittorrent 5)", () => {
    expect(
      webUiPort('[Core]\nPort=1\n\n[WebUI]\nEnabled=true\nPort=9090\n'),
    ).toBe(9090);
  });

  it("is [Preferences]' WebUI\\Port (qBittorrent 4)", () => {
    expect(webUiPort('[Preferences]\r\nWebUI\\Port=8123\r\n')).toBe(8123);
  });

  it('is 8080 when neither says, ignoring other sections', () => {
    expect(webUiPort('[WebUI]\nEnabled=true\n[Session]\nPort=6881\n')).toBe(
      8080,
    );
    expect(webUiPort('')).toBe(8080);
  });
});

describe('a torrent from the API', () => {
  it('keeps what Iris uses', () => {
    expect(
      torrentIn({
        hash: 'abc',
        name: 'Film',
        state: 'stoppedUP',
        content_path: 'D:\\Torrents\\Film',
        completion_on: 1_700_000_000,
        progress: 1,
        dlspeed: 0,
        save_path: 'D:\\Torrents',
      }),
    ).toEqual({
      hash: 'abc',
      name: 'Film',
      state: 'stoppedUP',
      contentPath: 'D:\\Torrents\\Film',
      completedOn: 1_700_000_000,
      progress: 1,
      downloadSpeed: 0,
    });
  });

  it('is skipped when something is missing', () => {
    expect(torrentIn({ hash: 'abc', name: 'Film' })).toBeUndefined();
    expect(torrentIn(null)).toBeUndefined();
  });
});
