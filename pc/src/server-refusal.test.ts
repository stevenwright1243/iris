// Seam 1: the PC app's server, driven the way the phone app drives it. These
// tests are the refusals of a device other than the phone. The setup is in
// test-server.ts.
import { describe, expect, it } from 'vitest';
import {
  example,
  fake,
  LAPTOP,
  openLive,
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
