// Input on the PC for the trial: a tap on the phone's picture clicks the LG,
// and the phone's text box types into the program with keyboard focus.
// Cut down from Hermit Purple's (src/win32.ts, src/click-queue.ts,
// docs/input.md): Windows' own SendInput, called through koffi (the PC app's
// copy), which lets JavaScript call a C function from its signature.
const path = require('node:path');
const koffi = require(path.join(__dirname, '../../pc/node_modules/koffi'));

const user32 = koffi.load('user32.dll');

const POINT = koffi.struct('POINT', { x: 'long', y: 'long' });
const RECT = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const MONITORINFO = koffi.struct('MONITORINFO', {
  cbSize: 'uint32_t',
  rcMonitor: RECT,
  rcWork: RECT,
  dwFlags: 'uint32_t',
});
const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
  dx: 'long',
  dy: 'long',
  mouseData: 'uint32_t',
  dwFlags: 'uint32_t',
  time: 'uint32_t',
  dwExtraInfo: 'uintptr_t',
});
const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
  wVk: 'uint16_t',
  wScan: 'uint16_t',
  dwFlags: 'uint32_t',
  time: 'uint32_t',
  dwExtraInfo: 'uintptr_t',
});
// INPUT holds a mouse or keyboard event (a C union), chosen by `type`.
const INPUT = koffi.struct('INPUT', {
  type: 'uint32_t',
  u: koffi.union('INPUT_UNION', { mi: MOUSEINPUT, ki: KEYBDINPUT }),
});

const SendInput = user32.func('uint32_t __stdcall SendInput(uint32_t cInputs, INPUT *pInputs, int cbSize)');
const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int X, int Y)');
const MonitorFromPoint = user32.func('intptr_t __stdcall MonitorFromPoint(POINT pt, uint32_t dwFlags)');
const GetMonitorInfo = user32.func('bool __stdcall GetMonitorInfoW(intptr_t hMonitor, _Inout_ MONITORINFO *lpmi)');
const MapVirtualKey = user32.func('uint32_t __stdcall MapVirtualKeyW(uint32_t uCode, uint32_t uMapType)');

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;
const MOUSEEVENTF_LEFTDOWN = 0x0002;
const MOUSEEVENTF_LEFTUP = 0x0004;
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_UNICODE = 0x0004;
const VK = { Enter: 0x0d, Backspace: 0x08 };

const send = (events) => SendInput(events.length, events, koffi.sizeof(INPUT));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The monitor's exact place and size in real pixels, as Windows has it, at
 * a point in real pixels (the LG's middle, from Electron), or null.
 */
const monitorAt = (point) => {
  const monitor = MonitorFromPoint({ x: Math.round(point.x), y: Math.round(point.y) }, 0);
  const info = { cbSize: koffi.sizeof(MONITORINFO) };
  if (!monitor || !GetMonitorInfo(monitor, info)) return null;
  const r = info.rcMonitor;
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
};

// Every action waits its turn, so a second tap can't move the cursor while
// the first still holds the button (which would make it a drag), and typing
// lands after the click that chose where it goes.
let queue = Promise.resolve();
const enqueue = (what, action) => {
  queue = queue.then(action).catch((error) => console.error(`${what} went wrong:`, error));
};

const mouse = (flags) => ({
  type: INPUT_MOUSE,
  u: { mi: { dx: 0, dy: 0, mouseData: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
});
const key = (vk, scan, flags) => ({
  type: INPUT_KEYBOARD,
  u: { ki: { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
});

/**
 * Left-clicks the LG at a point given as fractions of it (0 to 1): moves
 * the real cursor there, waits a moment so the program sees the hover, then
 * presses and releases the button. Being real input, it brings the program
 * there to the front with keyboard focus.
 */
const clickLg = (lg, fx, fy) =>
  enqueue('a click', async () => {
    const x = Math.min(Math.floor(lg.x + fx * lg.width), lg.x + lg.width - 1);
    const y = Math.min(Math.floor(lg.y + fy * lg.height), lg.y + lg.height - 1);
    SetCursorPos(x, y);
    await sleep(30);
    send([mouse(MOUSEEVENTF_LEFTDOWN)]);
    await sleep(50);
    send([mouse(MOUSEEVENTF_LEFTUP)]);
    console.log(`click at ${x},${y}`);
  });

/**
 * Types text into the program with keyboard focus, as Unicode characters
 * (any language, emoji too: each UTF-16 unit is one event), in one
 * SendInput call so nothing comes between them.
 */
const typeText = (text) =>
  enqueue('typing', () => {
    const events = [];
    for (const unit of text) {
      for (let i = 0; i < unit.length; i++) {
        const code = unit.charCodeAt(i);
        events.push(key(0, code, KEYEVENTF_UNICODE));
        events.push(key(0, code, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
      }
    }
    const taken = send(events);
    // How much, never what: the log may be read by others.
    console.log(`typed ${Array.from(text).length} characters (Windows took ${taken} of ${events.length} events)`);
  });

/** Presses Enter or Backspace `times` times, as the real keys. */
const pressKey = (name, times = 1) =>
  enqueue(`${name}`, () => {
    const vk = VK[name];
    if (!vk) return;
    const scan = MapVirtualKey(vk, 0);
    const events = [];
    for (let i = 0; i < Math.min(times, 200); i++) {
      events.push(key(vk, scan, 0), key(vk, scan, KEYEVENTF_KEYUP));
    }
    const taken = send(events);
    console.log(`${name} x${Math.min(times, 200)} (Windows took ${taken} of ${events.length} events)`);
  });

module.exports = { monitorAt, clickLg, typeText, pressKey };
