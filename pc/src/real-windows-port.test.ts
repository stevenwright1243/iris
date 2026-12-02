// Seam 2: the real Windows port on this PC. The tailnet lookups need
// Tailscale running, so they skip where it isn't (GitHub's runners). They
// only read from Tailscale.
import { describe, expect, it } from 'vitest';
import { realWindowsPort } from './real-windows-port';

const windows = realWindowsPort();
const address = await windows.tailscaleAddress();

describe.skipIf(address === undefined)(
  'the real port’s tailnet lookups',
  () => {
    it('give the PC’s Tailscale address, and say who owns it', async () => {
      expect(address).toMatch(/^100\.\d+\.\d+\.\d+$/);
      const device = await windows.whoIs(address!);
      expect(device?.id).toMatch(/^n\w+CNTRL$/);
      expect(device?.name).not.toBe('');
    });

    it('know nobody at an address outside the tailnet', async () => {
      expect(await windows.whoIs('127.0.0.1')).toBeUndefined();
    });
  },
);
