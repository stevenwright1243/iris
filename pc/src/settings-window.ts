// The settings window's page (a renderer process). It shows the server's
// status and lets the user pick which tailnet device is their phone. It
// decides nothing: everything comes from and goes to the main process
// through `window.iris` (bridge.ts). Text is set with `textContent`, never
// as HTML, so a device's name can't add anything to the page.
import type { IrisBridge } from './bridge';
import type { ListenStatus } from './server';
import type { AllowedPhone } from './settings';
import { isReachable, statusText } from './status-text';
import type { TailnetPeer } from './windows-port';

const iris: IrisBridge = window.iris;

// `!`: these are in index.html.
const dot = document.getElementById('dot')!;
const statusLine = document.getElementById('status')!;
const current = document.getElementById('current')!;
const list = document.getElementById('devices')!;
const message = document.getElementById('message')!;
const refresh = document.getElementById('refresh')!;

let phone: AllowedPhone | null = null;
// The devices as last listed; undefined while Tailscale is down.
let devices: TailnetPeer[] | undefined = [];

const showStatus = (status: ListenStatus) => {
  statusLine.textContent = statusText(status);
  dot.classList.toggle('live', isReachable(status));
};

// A new element with its text (and class, if given).
const element = (tag: string, text: string, className?: string) => {
  const made = document.createElement(tag);
  made.textContent = text;
  if (className) {
    made.className = className;
  }
  return made;
};

const showDevices = () => {
  current.textContent = phone
    ? `Your phone is ${phone.name}.`
    : 'No phone picked yet: every device is refused.';
  list.replaceChildren();
  if (!devices) {
    list.append(element('li', 'Tailscale is not running.'));
    return;
  }
  if (devices.length === 0) {
    list.append(element('li', 'No other devices on the tailnet.'));
    return;
  }
  for (const device of devices) {
    const item = document.createElement('li');
    const about = element('div', '', 'about');
    about.append(
      element('div', device.hostName),
      element(
        'div',
        `${device.name} · ${device.os || 'unknown'} · ${device.online ? 'online' : 'offline'}`,
        'detail',
      ),
    );
    item.append(about);
    if (device.id === phone?.id) {
      item.append(element('span', 'Your phone', 'yours'));
    } else {
      const pick = element('button', 'This is my phone');
      pick.addEventListener('click', () => void pickPhone(device.id));
      item.append(pick);
    }
    list.append(item);
  }
};

const loadDevices = async () => {
  message.textContent = '';
  devices = await iris.tailnetDevices();
  showDevices();
};

const pickPhone = async (deviceId: string) => {
  const answer = await iris.setPhone(deviceId);
  // The new phone arrives through `onPhone`; only a refusal is shown here.
  message.textContent = answer.ok ? '' : answer.message;
};

iris.onStatus((status) => {
  showStatus(status);
  // Tailscale has come up since the devices were listed: list them now.
  if (!devices && status.state !== 'waitingForTailscale') {
    void loadDevices();
  }
});
iris.onPhone((latest) => {
  phone = latest;
  showDevices();
});
refresh.addEventListener('click', () => void loadDevices());

// The first look: status, phone, then the devices. (`void` here and above:
// started without waiting for it to finish.)
const start = async () => {
  showStatus(await iris.status());
  phone = await iris.phone();
  await loadDevices();
};
void start();
