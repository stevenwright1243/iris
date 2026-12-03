// Calls into Windows' own DLLs through koffi, a "foreign function interface":
// a C function's signature is described as a string, and koffi lets it be
// called from JS. Main process only. The few the Windows port needs to find
// and close a project's windows, find the LG, and click and type on it,
// copied from Hermit Purple's win32.ts.
import koffi from 'koffi';
import type { PixelRect } from './windows-port';

const user32 = koffi.load('user32.dll');

// Window handles (HWNDs) are passed as plain integers (`intptr_t`).
// Top-level windows are walked front to back: `GetTopWindow(0)` is the front
// one, and `GetWindow(hwnd, GW_HWNDNEXT)` the one behind it (0 after the
// last).
const GetTopWindow = user32.func(
  'intptr_t __stdcall GetTopWindow(intptr_t hWnd)',
);
const GetWindow = user32.func(
  'intptr_t __stdcall GetWindow(intptr_t hWnd, uint32_t uCmd)',
);
const GW_HWNDNEXT = 2;
const GW_OWNER = 4;
const IsWindowVisible = user32.func(
  'bool __stdcall IsWindowVisible(intptr_t hWnd)',
);
// `_Out_`: koffi fills in the number passed as a one-item array.
const GetWindowThreadProcessId = user32.func(
  'uint32_t __stdcall GetWindowThreadProcessId(intptr_t hWnd, _Out_ uint32_t *lpdwProcessId)',
);
// Puts a message in a window's queue and returns at once, so a program
// that's stuck can't stall the PC app.
const PostMessage = user32.func(
  'bool __stdcall PostMessageW(intptr_t hWnd, uint32_t Msg, uintptr_t wParam, intptr_t lParam)',
);
const WM_CLOSE = 0x0010;

/**
 * The shown top-level windows of the given processes that belong to no other
 * window: their main windows, not their dialogs (which close with them).
 */
export const shownWindowsOf = (processIds: readonly number[]): number[] => {
  const ids = new Set(processIds);
  const found: number[] = [];
  // At most a few thousand, so a list that changes while walked can't loop.
  let hwnd = Number(GetTopWindow(0));
  for (let i = 0; hwnd !== 0 && i < 5000; i++) {
    const owner = [0];
    GetWindowThreadProcessId(hwnd, owner);
    if (
      ids.has(owner[0]!) &&
      IsWindowVisible(hwnd) &&
      Number(GetWindow(hwnd, GW_OWNER)) === 0
    ) {
      found.push(hwnd);
    }
    hwnd = Number(GetWindow(hwnd, GW_HWNDNEXT));
  }
  return found;
};

// --- Ending a process, only if it's still the one listed ----------------------

const kernel32 = koffi.load('kernel32.dll');
// A handle (`intptr_t`) to an open process stays tied to that one process,
// even if it ends and Windows gives its id to another, until it's closed.
const OpenProcess = kernel32.func(
  'intptr_t __stdcall OpenProcess(uint32_t dwDesiredAccess, bool bInheritHandle, uint32_t dwProcessId)',
);
const PROCESS_TERMINATE = 0x0001;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
// The four times come back as FILETIMEs: 100-nanosecond steps since 1601,
// read here as 64-bit numbers.
const GetProcessTimes = kernel32.func(
  'bool __stdcall GetProcessTimes(intptr_t hProcess, _Out_ uint64_t *lpCreationTime, _Out_ uint64_t *lpExitTime, _Out_ uint64_t *lpKernelTime, _Out_ uint64_t *lpUserTime)',
);
const TerminateProcess = kernel32.func(
  'bool __stdcall TerminateProcess(intptr_t hProcess, uint32_t uExitCode)',
);
const CloseHandle = kernel32.func(
  'bool __stdcall CloseHandle(intptr_t hObject)',
);

// From a FILETIME to milliseconds since 1970, as the process list gives
// creation times. `BigInt`: the FILETIME is too big for an exact number.
const FILETIME_1970 = 116_444_736_000_000_000n;
const msSince1970 = (filetime: number | bigint) =>
  Number((BigInt(filetime) - FILETIME_1970) / 10_000n);

/**
 * Ends process `id` at once, if it began at `created` (ms since 1970): the
 * time is checked on the open process itself, so a different process given
 * the same id can't be ended by mistake. Resolves whether it was ended.
 */
export const terminateIfSame = (id: number, created: number): boolean => {
  const handle = Number(
    OpenProcess(
      PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION,
      false,
      id,
    ),
  );
  // Gone, or not ours to end (an elevated program).
  if (handle === 0) {
    return false;
  }
  try {
    const began = [0];
    const unused = [0];
    if (!GetProcessTimes(handle, began, unused, unused, unused)) {
      return false;
    }
    if (msSince1970(began[0]!) !== created) {
      return false;
    }
    return TerminateProcess(handle, 1);
  } finally {
    CloseHandle(handle);
  }
};

/** Asks a window to close, as its close button does; doesn't wait. */
export const closeWindow = (hwnd: number) => PostMessage(hwnd, WM_CLOSE, 0, 0);

// --- The monitors ---------------------------------------------------------------

const RECT = koffi.struct('RECT', {
  left: 'long',
  top: 'long',
  right: 'long',
  bottom: 'long',
});
// With the monitor's device name (e.g. `\\.\DISPLAY2`), which setting its
// resolution needs. `koffi.array(..., 'String')`: a fixed-size C text field
// read as a JS string.
const MONITORINFOEXW = koffi.struct('MONITORINFOEXW', {
  cbSize: 'uint32_t',
  rcMonitor: RECT,
  rcWork: RECT,
  dwFlags: 'uint32_t',
  szDevice: koffi.array('char16_t', 32, 'String'),
});
// Windows calls this once for each monitor (the rectangle is left as a plain
// number: the monitor's handle is all that's used). Registered with koffi
// by the name in the string, which the next signature uses.
koffi.proto(
  'bool __stdcall MonitorEnumProc(intptr_t hMonitor, intptr_t hdc, intptr_t lprcMonitor, intptr_t dwData)',
);
const EnumDisplayMonitors = user32.func(
  'bool __stdcall EnumDisplayMonitors(intptr_t hdc, intptr_t lprcClip, MonitorEnumProc *lpfnEnum, intptr_t dwData)',
);
// `_Inout_`: koffi passes the object in (with its size filled in) and
// copies Windows' answer back into it.
const GetMonitorInfo = user32.func(
  'bool __stdcall GetMonitorInfoW(intptr_t hMonitor, _Inout_ MONITORINFOEXW *lpmi)',
);

/**
 * Every monitor's place and size on the desktop, in real pixels when the
 * process is aware of each monitor's scaling (Electron's main process is),
 * and its device name.
 */
export const monitors = (): (PixelRect & { device: string })[] => {
  const handles: number[] = [];
  // A plain function passed where Windows wants a callback: koffi makes it
  // one for the length of this call.
  EnumDisplayMonitors(
    0,
    0,
    (monitor: number) => {
      handles.push(Number(monitor));
      return true;
    },
    0,
  );
  const found: (PixelRect & { device: string })[] = [];
  for (const monitor of handles) {
    const info = {
      cbSize: koffi.sizeof(MONITORINFOEXW),
      rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
      rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
      dwFlags: 0,
      szDevice: '',
    };
    if (GetMonitorInfo(monitor, info)) {
      const r = info.rcMonitor;
      found.push({
        x: r.left,
        y: r.top,
        width: r.right - r.left,
        height: r.bottom - r.top,
        device: info.szDevice,
      });
    }
  }
  return found;
};

// --- A display's resolution ---------------------------------------------------------

// DEVMODEW, as Windows has it for displays (220 bytes; Hermit Purple's). In
// C its middle is a union shared with printers' fields; only the display
// side is written out here, which has the same layout.
const DEVMODEW = koffi.struct('DEVMODEW', {
  dmDeviceName: koffi.array('char16_t', 32, 'String'),
  dmSpecVersion: 'uint16_t',
  dmDriverVersion: 'uint16_t',
  dmSize: 'uint16_t',
  dmDriverExtra: 'uint16_t',
  dmFields: 'uint32_t',
  dmPosition: koffi.struct('POINTL', { x: 'long', y: 'long' }),
  dmDisplayOrientation: 'uint32_t',
  dmDisplayFixedOutput: 'uint32_t',
  dmColor: 'int16_t',
  dmDuplex: 'int16_t',
  dmYResolution: 'int16_t',
  dmTTOption: 'int16_t',
  dmCollate: 'int16_t',
  dmFormName: koffi.array('char16_t', 32, 'String'),
  dmLogPixels: 'uint16_t',
  dmBitsPerPel: 'uint32_t',
  dmPelsWidth: 'uint32_t',
  dmPelsHeight: 'uint32_t',
  dmDisplayFlags: 'uint32_t',
  dmDisplayFrequency: 'uint32_t',
  dmICMMethod: 'uint32_t',
  dmICMIntent: 'uint32_t',
  dmMediaType: 'uint32_t',
  dmDitherType: 'uint32_t',
  dmReserved1: 'uint32_t',
  dmReserved2: 'uint32_t',
  dmPanningWidth: 'uint32_t',
  dmPanningHeight: 'uint32_t',
});
// `DEVMODEW *` (not `const`): passed in, read by Windows. The last argument
// is always null for displays.
const ChangeDisplaySettingsEx = user32.func(
  'int __stdcall ChangeDisplaySettingsExW(const char16_t *lpszDeviceName, DEVMODEW *lpDevMode, intptr_t hwnd, uint32_t dwflags, void *lParam)',
);
const DM_PELSWIDTH = 0x80000;
const DM_PELSHEIGHT = 0x100000;
const DM_DISPLAYFREQUENCY = 0x400000;
// Saved, so the change lasts past a restart (as Windows' own Display
// settings do).
const CDS_UPDATEREGISTRY = 0x1;

/**
 * Sets a display's resolution and refresh rate, saved so it lasts past a
 * restart. A fresh DEVMODEW with only those fields: one copied from the
 * display carries fields that can make Windows refuse. Answers Windows'
 * code: 0 done, 1 needs a restart, -2 a mode the display doesn't take,
 * other negatives refused.
 */
export const setDisplayMode = (
  device: string,
  width: number,
  height: number,
  refreshRate: number,
): number =>
  ChangeDisplaySettingsEx(
    device,
    {
      dmSize: koffi.sizeof(DEVMODEW),
      dmFields: DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY,
      dmPelsWidth: width,
      dmPelsHeight: height,
      dmDisplayFrequency: refreshRate,
    },
    0,
    CDS_UPDATEREGISTRY,
    null,
  );

// --- Real mouse and keyboard input ------------------------------------------------
// Cut down from Hermit Purple's (its win32.ts and docs/input.md): Windows'
// own SendInput, as if the mouse and keyboard did it.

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
// One mouse or keyboard event (a C union: the same memory read as either),
// chosen by `type`.
const INPUT = koffi.struct('INPUT', {
  type: 'uint32_t',
  u: koffi.union('INPUT_UNION', { mi: MOUSEINPUT, ki: KEYBDINPUT }),
});
const SendInput = user32.func(
  'uint32_t __stdcall SendInput(uint32_t cInputs, INPUT *pInputs, int cbSize)',
);
const SetCursorPos = user32.func('bool __stdcall SetCursorPos(int X, int Y)');
const MapVirtualKey = user32.func(
  'uint32_t __stdcall MapVirtualKeyW(uint32_t uCode, uint32_t uMapType)',
);

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;
const MOUSE_FLAGS = {
  left: { down: 0x0002, up: 0x0004 },
  right: { down: 0x0008, up: 0x0010 },
};
const KEYEVENTF_KEYUP = 0x0002;
const KEYEVENTF_UNICODE = 0x0004;

// The events go to Windows in one call, so nothing comes between them.
// Gives back how many Windows took: fewer when it blocks input (a program
// running as administrator is in front).
type InputEvent = { type: number; u: object };
const send = (events: InputEvent[]): number =>
  events.length === 0
    ? 0
    : SendInput(events.length, events, koffi.sizeof(INPUT));

const mouseEvent = (flags: number, mouseData = 0): InputEvent => ({
  type: INPUT_MOUSE,
  u: {
    mi: { dx: 0, dy: 0, mouseData, dwFlags: flags, time: 0, dwExtraInfo: 0 },
  },
});
const keyEvent = (vk: number, scan: number, flags: number): InputEvent => ({
  type: INPUT_KEYBOARD,
  u: { ki: { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
});

/** Moves the real cursor to a point on the desktop, in real pixels. */
export const moveCursorTo = (x: number, y: number) => SetCursorPos(x, y);

/** Presses (`down`) or lets go of a mouse button where the cursor is. */
export const mouseButton = (button: 'left' | 'right', down: boolean) =>
  send([mouseEvent(MOUSE_FLAGS[button][down ? 'down' : 'up'])]);

const MOUSEEVENTF_WHEEL = 0x0800;

/**
 * Turns the mouse wheel where the cursor is, by `amount` wheel units (120
 * is one notch; positive is up, away from the user).
 */
export const turnWheel = (amount: number) =>
  // `>>> 0`: Windows takes the amount as an unsigned number, so a negative
  // one (down) is passed as its 32-bit two's complement.
  send([mouseEvent(MOUSEEVENTF_WHEEL, amount >>> 0)]);

// --- The program in front ---------------------------------------------------------

const GetForegroundWindow = user32.func(
  'intptr_t __stdcall GetForegroundWindow()',
);
const GetAncestor = user32.func(
  'intptr_t __stdcall GetAncestor(intptr_t hwnd, uint32_t gaFlags)',
);
const GA_ROOTOWNER = 3;
// `_Inout_`: Windows fills the text and says how long it is.
const QueryFullProcessImageName = kernel32.func(
  'bool __stdcall QueryFullProcessImageNameW(intptr_t hProcess, uint32_t dwFlags, _Out_ uint16_t *lpExeName, _Inout_ uint32_t *lpdwSize)',
);

/**
 * The program file of whatever has keyboard focus (the window in front, or
 * the window that owns it, a dialog's say), e.g. `C:\...\chrome.exe`; null
 * if none, or Windows won't say (a program running as administrator).
 */
export const programInFront = (): string | null => {
  const front = Number(GetForegroundWindow());
  if (front === 0) {
    return null;
  }
  const root = Number(GetAncestor(front, GA_ROOTOWNER)) || front;
  const owner = [0];
  GetWindowThreadProcessId(root, owner);
  const handle = Number(
    OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, owner[0]!),
  );
  if (handle === 0) {
    return null;
  }
  try {
    const name = new Uint16Array(1024);
    const size = [name.length];
    if (!QueryFullProcessImageName(handle, 0, name, size)) {
      return null;
    }
    return String.fromCharCode(...name.subarray(0, size[0]));
  } finally {
    CloseHandle(handle);
  }
};

/**
 * Types text into the program with keyboard focus, as Unicode characters
 * (any language, emoji too: each UTF-16 unit is one press). Gives back how
 * many of the presses Windows took, and how many there were.
 */
export const typeUnicode = (text: string) => {
  const events: InputEvent[] = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    events.push(
      keyEvent(0, unit, KEYEVENTF_UNICODE),
      keyEvent(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP),
    );
  }
  return { taken: send(events), sent: events.length };
};

/**
 * Presses a key (Windows' virtual-key code) `times` times. Gives back how
 * many of the presses Windows took, and how many there were.
 */
export const pressVirtualKey = (code: number, times: number) => {
  // The key's scan code too, which some programs read instead.
  const scan = MapVirtualKey(code, 0);
  const events: InputEvent[] = [];
  for (let i = 0; i < times; i++) {
    events.push(keyEvent(code, scan, 0), keyEvent(code, scan, KEYEVENTF_KEYUP));
  }
  return { taken: send(events), sent: events.length };
};
