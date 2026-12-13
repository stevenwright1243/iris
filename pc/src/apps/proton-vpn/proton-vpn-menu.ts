// Proton VPN's menu on the Picture page: Start and Quit (proton-vpn.ts).
// Its state also shows at the top of qBittorrent's menu and in the quadrant
// panel, so the menu hands out the sending of it.
import type { PictureAppControl } from '../../contract';
import type { AppMenu, AppMenuContext, Readers } from '../app-menu';

export type ProtonVpnMessage = Extract<
  PictureAppControl,
  { type: 'protonVpnDo' }
>;

export const protonVpnReaders: Readers<ProtonVpnMessage> = {
  protonVpnDo: ({ do: does }) =>
    does === 'start' || does === 'quit'
      ? { type: 'protonVpnDo', do: does }
      : undefined,
};

export const protonVpnMenu = ({
  windows,
  toViewer,
  notify,
  run,
}: AppMenuContext): AppMenu<ProtonVpnMessage> & {
  /** Sends Proton VPN's state (looking it up runs two commands). */
  sendProtonVpn: () => Promise<void>;
} => {
  const sendProtonVpn = async () =>
    toViewer({ type: 'protonVpn', ...(await windows.protonVpn()) });

  return {
    sendProtonVpn,
    take: (message) =>
      run(`Proton VPN's ${message.do}`, async () => {
        if (message.do === 'start') {
          await windows.startProtonVpn();
        } else if (!(await windows.quitProtonVpn())) {
          notify(
            "Proton VPN wouldn't disconnect, so it's left running: disconnect it in its window, then quit",
          );
        }
        await sendProtonVpn();
      }),
  };
};
