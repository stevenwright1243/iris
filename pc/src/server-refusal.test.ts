// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the refusals: of a device other than the phone, and of a web
// page on the phone itself. The setup is in test-server.ts.
import { describe, expect, it } from 'vitest';
import {
  example,
  fake,
  LAPTOP,
  openLive,
  openPicture,
  projectNow,
  PROJECTS,
  restart,
  url,
  useServerHarness,
  writeSettings,
} from './test-server';

useServerHarness();

describe('a device other than the phone', () => {
  const callers: [string, () => void][] = [
    ['unknown to Tailscale', () => (fake.caller = undefined)],
    ['on the tailnet but not the phone', () => (fake.caller = LAPTOP)],
    [
      'calling while no phone is set',
      () => writeSettings({ projects: PROJECTS }),
    ],
  ];

  for (const [who, arrange] of callers) {
    it(`is refused over HTTP when ${who}`, async () => {
      arrange();
      await restart();
      for (const route of ['/state', '/nowhere']) {
        const response = await fetch(url(route));
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual(example('refused.json'));
      }
    });

    it(`is refused the WebSocket when ${who}`, async () => {
      arrange();
      await restart();
      expect(await openLive()).toEqual({
        status: 403,
        body: example('refused.json'),
      });
    });
  }
});

// A web page open on the phone (in its browser, or shown inside an app)
// calls from the allowed phone's own address, so the device check alone
// would let it in. A browser marks what a page sends with an `Origin`
// header naming the page; the phone app never sends one.
describe('a web page on the phone', () => {
  const PAGE = 'http://some-page.example';
  const hermit = () => projectNow('Hermit Purple');

  it('is refused over HTTP', async () => {
    for (const route of ['/state', '/nowhere']) {
      const response = await fetch(url(route), { headers: { Origin: PAGE } });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(example('refused.json'));
    }
  });

  it("can't send a command", async () => {
    const response = await fetch(url('/commands'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: PAGE },
      body: JSON.stringify(example('start.json')),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(example('refused.json'));
    expect(await hermit()).toEqual({ state: 'stopped' });
  });

  it("can't send a command as plain text, the way a page's form can", async () => {
    // No `Origin` here: the second check stands by itself. A page can post
    // plain text to another address without the browser asking first, but
    // not JSON, so a command must say it's JSON.
    const response = await fetch(url('/commands'), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(example('start.json')),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(example('bad-request.json'));
    expect(await hermit()).toEqual({ state: 'stopped' });
  });

  it('is refused the live WebSocket', async () => {
    expect(await openLive(PAGE)).toEqual({
      status: 403,
      body: example('refused.json'),
    });
  });

  it('is refused the picture, and never becomes the viewer', async () => {
    expect(await openPicture(PAGE)).toEqual({
      status: 403,
      body: example('refused.json'),
    });
    expect(fake.picture).toEqual([]);
  });
});
