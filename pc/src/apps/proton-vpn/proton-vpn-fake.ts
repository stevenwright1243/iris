// The fake of Proton VPN's part of the Windows port (proton-vpn-port.ts), for
// the tests: its fields in the fake PC, and the fake port that reads and
// records them. Only tests import it (through test-server.ts).
import type { SharedFakeState } from '../../fake-shared';
import type { ProtonVpnPort } from './proton-vpn-port';

/** What Proton VPN's fake was asked to do. */
export type ProtonVpnInput = { proton: 'start' | 'quit' };

export interface ProtonVpnFakeState {
  // Whether Proton VPN is running, and whether it won't disconnect (so isn't quit).
  protonRunning: boolean;
  protonStuck: boolean;
}

export const freshProtonVpnFake = (): ProtonVpnFakeState => ({
  protonRunning: false,
  protonStuck: false,
});

export const fakeProtonVpnPort = (
  fake: ProtonVpnFakeState & Pick<SharedFakeState, 'input'>,
): ProtonVpnPort => ({
  protonVpn: async () => ({ installed: true, running: fake.protonRunning }),
  startProtonVpn: async () => {
    fake.input.push({ proton: 'start' });
    fake.protonRunning = true;
  },
  quitProtonVpn: async () => {
    fake.input.push({ proton: 'quit' });
    if (fake.protonStuck) {
      return false;
    }
    fake.protonRunning = false;
    return true;
  },
});
