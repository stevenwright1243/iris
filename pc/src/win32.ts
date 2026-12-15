// Calls into Windows' own DLLs through koffi, a "foreign function interface":
// a C function's signature is described as a string, and koffi lets it be
// called from JS. Main process only. The few the Windows port needs to find
// and close a project's windows, find the LG, and click and type on it,
// copied from Hermit Purple's win32.ts.
import koffi from 'koffi';
import type { WindowFacts } from './app-windows';
import type { KeyPress } from './keys';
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

// A Win32 RECT (its edges) as a PixelRect (its corner and size).
interface WinRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const asRect = (rect: WinRect): PixelRect => ({
  x: rect.left,
  y: rect.top,
  width: rect.right - rect.left,
  height: rect.bottom - rect.top,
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
export const monitors = (): (PixelRect & {
  device: string;
  /** Its work area: the part windows are maximized into, less its taskbar. */
  work: PixelRect;
})[] => {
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
  const found: (PixelRect & { device: string; work: PixelRect })[] = [];
  for (const monitor of handles) {
    const info = {
      cbSize: koffi.sizeof(MONITORINFOEXW),
      rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
      rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
      dwFlags: 0,
      szDevice: '',
    };
    if (GetMonitorInfo(monitor, info)) {
      found.push({
        ...asRect(info.rcMonitor),
        device: info.szDevice,
        work: asRect(info.rcWork),
      });
    }
  }
  return found;
};

// One monitor or display output, as Windows lists them.
const DISPLAY_DEVICEW = koffi.struct('DISPLAY_DEVICEW', {
  cb: 'uint32_t',
  DeviceName: koffi.array('char16_t', 32, 'String'),
  DeviceString: koffi.array('char16_t', 128, 'String'),
  StateFlags: 'uint32_t',
  DeviceID: koffi.array('char16_t', 128, 'String'),
  DeviceKey: koffi.array('char16_t', 128, 'String'),
});
const EnumDisplayDevices = user32.func(
  'bool __stdcall EnumDisplayDevicesW(const char16_t *lpDevice, uint32_t iDevNum, _Inout_ DISPLAY_DEVICEW *lpDisplayDevice, uint32_t dwFlags)',
);
const DISPLAY_DEVICE_ACTIVE = 0x1;
// DeviceID as the monitor's device path, which holds its model code (e.g.
// `GSM7862` for the LG).
const EDD_GET_DEVICE_INTERFACE_NAME = 0x1;

/**
 * The device path of the monitor showing display output `device` (a
 * monitor's `device`, e.g. `\\.\DISPLAY2`), or '' if none. An output can
 * list monitors that aren't showing it (a turned-off LG stays listed first on
 * the HP's), so it's the one marked active, not simply the first.
 */
export const monitorPath = (device: string): string => {
  // At most a few; the bound only keeps a strange answer from looping.
  for (let i = 0; i < 16; i++) {
    const found = {
      cb: koffi.sizeof(DISPLAY_DEVICEW),
      DeviceName: '',
      DeviceString: '',
      StateFlags: 0,
      DeviceID: '',
      DeviceKey: '',
    };
    if (!EnumDisplayDevices(device, i, found, EDD_GET_DEVICE_INTERFACE_NAME)) {
      return '';
    }
    if (found.StateFlags & DISPLAY_DEVICE_ACTIVE) {
      return found.DeviceID;
    }
  }
  return '';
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

// `_Inout_`: koffi passes the object in (with its size filled in) and copies
// Windows' answer back into it.
const EnumDisplaySettings = user32.func(
  'bool __stdcall EnumDisplaySettingsW(const char16_t *lpszDeviceName, uint32_t iModeNum, _Inout_ DEVMODEW *lpDevMode)',
);
// The mode a display has now (rather than one of the modes it can take).
const ENUM_CURRENT_SETTINGS = 0xffffffff;
const DM_POSITION = 0x20;
const DM_DISPLAYORIENTATION = 0x80;

/** A display's whole mode: size, refresh rate, place and orientation. */
export interface WholeDisplayMode {
  width: number;
  height: number;
  refreshRate: number;
  x: number;
  y: number;
  /** DMDO_: 0 landscape, 1 portrait, 2 landscape flipped, 3 portrait flipped. */
  orientation: number;
}

/**
 * The mode display `device` (e.g. `\\.\DISPLAY2`) has now, its size as it
 * shows (a portrait display's is taller than wide); undefined if Windows
 * won't say.
 */
export const currentDisplayMode = (
  device: string,
): WholeDisplayMode | undefined => {
  const mode = {
    dmDeviceName: '',
    dmSize: koffi.sizeof(DEVMODEW),
    dmPosition: { x: 0, y: 0 },
    dmDisplayOrientation: 0,
    dmPelsWidth: 0,
    dmPelsHeight: 0,
    dmDisplayFrequency: 0,
  };
  if (!EnumDisplaySettings(device, ENUM_CURRENT_SETTINGS, mode)) {
    return undefined;
  }
  return {
    width: mode.dmPelsWidth,
    height: mode.dmPelsHeight,
    refreshRate: mode.dmDisplayFrequency,
    x: mode.dmPosition.x,
    y: mode.dmPosition.y,
    orientation: mode.dmDisplayOrientation,
  };
};

/**
 * Sets a display's whole mode (turning it, and placing it on the desktop),
 * saved so it lasts past a restart; a fresh DEVMODEW with only those
 * fields, as `setDisplayMode`. Answers Windows' code, as `setDisplayMode`.
 */
export const setWholeDisplayMode = (
  device: string,
  { width, height, refreshRate, x, y, orientation }: WholeDisplayMode,
): number =>
  ChangeDisplaySettingsEx(
    device,
    {
      dmSize: koffi.sizeof(DEVMODEW),
      dmFields:
        DM_PELSWIDTH |
        DM_PELSHEIGHT |
        DM_DISPLAYFREQUENCY |
        DM_POSITION |
        DM_DISPLAYORIENTATION,
      dmPelsWidth: width,
      dmPelsHeight: height,
      dmDisplayFrequency: refreshRate,
      dmPosition: { x, y },
      dmDisplayOrientation: orientation,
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

// A key's state now; the top bit (0x8000) says it's down.
const GetAsyncKeyState = user32.func(
  'int16_t __stdcall GetAsyncKeyState(int vKey)',
);

/** Whether a key (Windows' virtual-key code) is down now, whatever has focus. */
export const isKeyDown = (code: number) =>
  (GetAsyncKeyState(code) & 0x8000) !== 0;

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

const KEYEVENTF_EXTENDEDKEY = 0x0001;

/**
 * Sends key presses (keys.ts) in one call, so nothing comes between them:
 * each with its scan code (looked up unless given) and the extended flag
 * (the arrows and navigation keys, not their number-pad twins). Gives back
 * how many Windows took, and how many there were.
 */
export const sendKeyPresses = (presses: KeyPress[]) => {
  const events = presses.map(({ code, up, extended, scan }) =>
    keyEvent(
      code,
      scan ?? MapVirtualKey(code, 0),
      (up ? KEYEVENTF_KEYUP : 0) | (extended ? KEYEVENTF_EXTENDEDKEY : 0),
    ),
  );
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

// --- Apps' windows: listing, placing and focusing them ------------------------------
// From Hermit Purple's win32.ts, for the quadrants' apps and the maximize
// button (window-mover.ts). In the signatures, `_Out_` marks a pointer
// Windows writes into (passed as an array or object koffi fills in).

const GetWindowLongPtr = user32.func(
  'intptr_t __stdcall GetWindowLongPtrW(intptr_t hWnd, int nIndex)',
);
const GWL_STYLE = -16;
const GWL_EXSTYLE = -20;
const WS_MAXIMIZEBOX = 0x00010000;
const WS_MINIMIZEBOX = 0x00020000;
const WS_CAPTION = 0x00c00000;
const WS_THICKFRAME = 0x00040000;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_APPWINDOW = 0x00040000;
const IsIconic = user32.func('bool __stdcall IsIconic(intptr_t hWnd)');
const IsZoomed = user32.func('bool __stdcall IsZoomed(intptr_t hWnd)');
const IsWindow = user32.func('bool __stdcall IsWindow(intptr_t hWnd)');
const GetWindowText = user32.func(
  'int __stdcall GetWindowTextW(intptr_t hWnd, _Out_ uint8_t *lpString, int nMaxCount)',
);
const GetWindowRect = user32.func(
  'bool __stdcall GetWindowRect(intptr_t hWnd, _Out_ RECT *lpRect)',
);
// Asks for a window's state without waiting on its program, so a program
// that's stuck can't stall the PC app.
const ShowWindowAsync = user32.func(
  'bool __stdcall ShowWindowAsync(intptr_t hWnd, int nCmdShow)',
);
const SW_MAXIMIZE = 3;
const SW_SHOWMINNOACTIVE = 7; // Minimize, leaving the active window active.
const SW_RESTORE = 9;
// Fills a buffer with the class name in UTF-16 and says how long it is.
const GetClassName = user32.func(
  'int __stdcall GetClassNameW(intptr_t hWnd, _Out_ uint8_t *lpClassName, int nMaxCount)',
);

/** A window's class name (what kind of window it is: File Explorer's is `CabinetWClass`). */
export const windowClassName = (hwnd: number) => {
  const buffer = Buffer.alloc(512);
  const length = GetClassName(hwnd, buffer, 256);
  return buffer.toString('utf16le', 0, length * 2);
};

/** Minimizes a window without making another one active. */
export const minimizeWindow = (hwnd: number) =>
  ShowWindowAsync(hwnd, SW_SHOWMINNOACTIVE);
const SetWindowPos = user32.func(
  'bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)',
);
const SWP_NOZORDER = 0x0004;
const SWP_NOACTIVATE = 0x0010;
const SWP_ASYNCWINDOWPOS = 0x4000;
const SetForegroundWindow = user32.func(
  'bool __stdcall SetForegroundWindow(intptr_t hWnd)',
);
const dwmapi = koffi.load('dwmapi.dll');
const DwmGetWindowAttribute = dwmapi.func(
  'long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t dwAttribute, _Out_ uint32_t *pvAttribute, uint32_t cbAttribute)',
);
// The same call asking for a rectangle instead (as Hermit Purple does it).
const DwmGetWindowRect = dwmapi.func(
  'long __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t dwAttribute, _Out_ RECT *pvAttribute, uint32_t cbAttribute)',
);
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;

/** The full path of a process's program; null if Windows won't say (one run as admin). */
const exePathOfProcess = (processId: number): string | null => {
  const handle = Number(
    OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, processId),
  );
  if (handle === 0) {
    return null;
  }
  try {
    const name = new Uint16Array(1024);
    const size = [name.length];
    return QueryFullProcessImageName(handle, 0, name, size)
      ? String.fromCharCode(...name.subarray(0, size[0]))
      : null;
  } finally {
    CloseHandle(handle);
  }
};

/** A window's title (`''` for none). */
export const windowTitle = (hwnd: number) => {
  const buffer = Buffer.alloc(512 * 2);
  const length = GetWindowText(hwnd, buffer, 512);
  return buffer.toString('utf16le', 0, length * 2);
};

// Whether a window is cloaked: shown, as far as `IsWindowVisible` says, but
// hidden by the system (a suspended Store app, the Start menu while closed).
const isCloaked = (hwnd: number) => {
  const cloaked = [0];
  return DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, cloaked, 4) === 0
    ? cloaked[0] !== 0
    : false;
};

/**
 * Every top-level window, front first, with what app-windows.ts needs. The
 * program and title only for shown windows (hidden ones are never brought
 * forward), each process's program looked up once.
 */
export const topLevelWindows = (): WindowFacts[] => {
  const windows: WindowFacts[] = [];
  const exes = new Map<number, string | null>();
  // At most a few thousand, so a list that changes while walked can't loop.
  let hwnd = Number(GetTopWindow(0));
  for (let i = 0; hwnd !== 0 && i < 5000; i++) {
    const style = Number(GetWindowLongPtr(hwnd, GWL_STYLE));
    const exStyle = Number(GetWindowLongPtr(hwnd, GWL_EXSTYLE));
    const owner = [0];
    GetWindowThreadProcessId(hwnd, owner);
    const pid = owner[0]!;
    const visible = IsWindowVisible(hwnd);
    if (visible && !exes.has(pid)) {
      exes.set(pid, exePathOfProcess(pid));
    }
    windows.push({
      hwnd,
      visible,
      minimized: IsIconic(hwnd),
      minimizable: (style & WS_MINIMIZEBOX) !== 0,
      rect: windowRect(hwnd),
      maximizable: (style & WS_MAXIMIZEBOX) !== 0,
      owned: Number(GetWindow(hwnd, GW_OWNER)) !== 0,
      toolWindow:
        (exStyle & WS_EX_TOOLWINDOW) !== 0 && (exStyle & WS_EX_APPWINDOW) === 0,
      cloaked: visible && isCloaked(hwnd),
      ours: pid === process.pid,
      exe: visible ? (exes.get(pid) ?? null) : null,
      title: visible ? windowTitle(hwnd) : '',
    });
    hwnd = Number(GetWindow(hwnd, GW_HWNDNEXT));
  }
  return windows;
};

/** The root of the window in front (a dialog's owner), or 0 for none. */
export const foregroundRoot = () => {
  const front = Number(GetForegroundWindow());
  return front === 0 ? 0 : Number(GetAncestor(front, GA_ROOTOWNER)) || front;
};

/** A window's whole rectangle, invisible resizing borders included. */
export const windowRect = (hwnd: number): PixelRect => {
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  GetWindowRect(hwnd, rect);
  return asRect(rect);
};

/** The part of a window that shows: its rectangle without the invisible borders. */
export const visibleBounds = (hwnd: number): PixelRect => {
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  // 0 means it worked (an HRESULT: 0 is "no error").
  return DwmGetWindowRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rect, 16) === 0
    ? asRect(rect)
    : windowRect(hwnd);
};

export const isMinimized = (hwnd: number): boolean => IsIconic(hwnd);
export const isMaximized = (hwnd: number): boolean => IsZoomed(hwnd);
/** Whether a window still exists (gone once its program closes it). */
export const windowExists = (hwnd: number): boolean => IsWindow(hwnd);
/** Whether a window has a title bar or resizing border (Chromium drops both while full screen). */
export const hasFrame = (hwnd: number) =>
  (Number(GetWindowLongPtr(hwnd, GWL_STYLE)) & (WS_CAPTION | WS_THICKFRAME)) !==
  0;
/** Brings a minimized or maximized window back to how it was before. */
export const restoreWindow = (hwnd: number) =>
  ShowWindowAsync(hwnd, SW_RESTORE);
/** Maximizes a window on the monitor it's on. */
export const maximizeWindow = (hwnd: number) =>
  ShowWindowAsync(hwnd, SW_MAXIMIZE);

/** Moves and sizes a window (real pixels), without bringing it forward or waiting on it. */
export const placeWindow = (hwnd: number, to: PixelRect) =>
  SetWindowPos(
    hwnd,
    0,
    Math.round(to.x),
    Math.round(to.y),
    Math.round(to.width),
    Math.round(to.height),
    SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
  );

/** Asks Windows to bring a window to the front with focus; it may refuse (false). */
export const bringToFront = (hwnd: number): boolean =>
  SetForegroundWindow(hwnd);

/** The process a window belongs to. */
export const processIdOfWindow = (hwnd: number) => {
  const owner = [0];
  GetWindowThreadProcessId(hwnd, owner);
  return owner[0]!;
};

const advapi32 = koffi.load('advapi32.dll');
const OpenProcessToken = advapi32.func(
  'bool __stdcall OpenProcessToken(intptr_t ProcessHandle, uint32_t DesiredAccess, _Out_ intptr_t *TokenHandle)',
);
const GetTokenInformation = advapi32.func(
  'bool __stdcall GetTokenInformation(intptr_t TokenHandle, int TokenInformationClass, _Out_ uint32_t *TokenInformation, uint32_t TokenInformationLength, _Out_ uint32_t *ReturnLength)',
);
const TOKEN_QUERY = 0x0008;
// Asks for a TOKEN_ELEVATION: one number, non-zero when run as admin.
const TOKEN_ELEVATION_CLASS = 20;

const GetDpiForWindow = user32.func(
  'uint32_t __stdcall GetDpiForWindow(intptr_t hwnd)',
);
koffi.struct('POINT', { x: 'long', y: 'long' });
// `POINT pt` (no `*`): the point is passed by value.
const MonitorFromPoint = user32.func(
  'intptr_t __stdcall MonitorFromPoint(POINT pt, uint32_t dwFlags)',
);
const MONITOR_DEFAULTTONEAREST = 2;
const shcore = koffi.load('shcore.dll');
const GetDpiForMonitor = shcore.func(
  'long __stdcall GetDpiForMonitor(intptr_t hmonitor, int dpiType, _Out_ uint32_t *dpiX, _Out_ uint32_t *dpiY)',
);

/** The display scaling a window is drawn at (1 for 100%, 1.5 for 150%). */
export const windowScale = (hwnd: number) => GetDpiForWindow(hwnd) / 96 || 1;

/** The display scaling of the monitor at (or nearest) a point, in real pixels. */
export const monitorScaleAt = (x: number, y: number) => {
  const monitor = MonitorFromPoint(
    { x: Math.round(x), y: Math.round(y) },
    MONITOR_DEFAULTTONEAREST,
  );
  const dpi = [0];
  // 0: the effective DPI, the one Windows' scaling setting gives.
  return GetDpiForMonitor(monitor, 0, dpi, [0]) === 0 ? dpi[0]! / 96 : 1;
};

// --- The taskbar's auto-hide (taskbar-watch.ts) --------------------------------
// The taskbar is an "app bar": SHAppBarMessage asks Explorer about it and
// changes it. Each edge of each monitor has room for one auto-hiding bar.

const shell32 = koffi.load('shell32.dll');
const APPBARDATA = koffi.struct('APPBARDATA', {
  cbSize: 'uint32_t',
  hWnd: 'intptr_t',
  uCallbackMessage: 'uint32_t',
  uEdge: 'uint32_t',
  rc: RECT,
  lParam: 'intptr_t',
});
const SHAppBarMessage = shell32.func(
  'uintptr_t __stdcall SHAppBarMessage(uint32_t dwMessage, _Inout_ APPBARDATA *pData)',
);
const FindWindow = user32.func(
  'intptr_t __stdcall FindWindowW(const char16_t *lpClassName, const char16_t *lpWindowName)',
);
const ABM_GETSTATE = 4;
const ABM_GETTASKBARPOS = 5;
const ABM_SETSTATE = 10;
// The auto-hiding bar on one edge of the monitor a rectangle is on.
const ABM_GETAUTOHIDEBAREX = 11;
const ABS_AUTOHIDE = 1;

// Sends Explorer one app-bar message; answers its reply and the data, which
// some messages fill in.
const appBarMessage = (
  message: number,
  given: { hWnd?: number; uEdge?: number; rc?: WinRect; lParam?: number } = {},
) => {
  const data = {
    cbSize: koffi.sizeof(APPBARDATA),
    hWnd: 0,
    uCallbackMessage: 0,
    uEdge: 0,
    rc: { left: 0, top: 0, right: 0, bottom: 0 },
    lParam: 0,
    ...given,
  };
  const reply = Number(SHAppBarMessage(message, data));
  return { reply, data };
};

// The main monitor's taskbar (each other monitor's is a
// Shell_SecondaryTrayWnd); 0 while Explorer is restarting.
const mainTaskbar = () => Number(FindWindow('Shell_TrayWnd', null));

const RegGetValue = advapi32.func(
  'long __stdcall RegGetValueW(intptr_t hkey, const char16_t *lpSubKey, const char16_t *lpValue, uint32_t dwFlags, uint32_t *pdwType, _Inout_ uint8_t *pvData, _Inout_ uint32_t *pcbData)',
);
// HKEY_CURRENT_USER: Windows' 0x80000001, widened with its sign as Windows does.
const HKEY_CURRENT_USER = -0x7fffffff;
const RRF_RT_REG_BINARY = 0x8;

/**
 * Whether Windows' taskbar setting asks for auto-hide: the 9th byte of
 * StuckRects3's Settings has bit 1 set. It keeps the user's choice even after
 * Explorer has stopped hiding the taskbar on its own (seen 2026-12-04).
 */
export const taskbarWantsAutoHide = (): boolean => {
  const settings = new Uint8Array(64);
  const size = [settings.length];
  const failed = RegGetValue(
    HKEY_CURRENT_USER,
    'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StuckRects3',
    'Settings',
    RRF_RT_REG_BINARY,
    null,
    settings,
    size,
  );
  return failed === 0 && size[0]! > 8 && (settings[8]! & 1) !== 0;
};

/**
 * Whether the main taskbar auto-hides now and is the auto-hiding bar on its
 * own monitor's edge (true when there's no taskbar to look at).
 */
export const taskbarAutoHides = (): boolean => {
  const taskbar = mainTaskbar();
  if (taskbar === 0) {
    return true;
  }
  if ((appBarMessage(ABM_GETSTATE).reply & ABS_AUTOHIDE) === 0) {
    return false;
  }
  const { data } = appBarMessage(ABM_GETTASKBARPOS, { hWnd: taskbar });
  const holder = appBarMessage(ABM_GETAUTOHIDEBAREX, {
    uEdge: data.uEdge,
    rc: data.rc,
  }).reply;
  return holder === taskbar;
};

const FindWindowEx = user32.func(
  'intptr_t __stdcall FindWindowExW(intptr_t hWndParent, intptr_t hWndChildAfter, const char16_t *lpszClass, const char16_t *lpszWindow)',
);
const ABE_BOTTOM = 3;

/**
 * One line on the taskbars, for the log: whether auto-hide is on, and for
 * each monitor which bar holds its bottom edge's auto-hide room (a window
 * handle and class; the main taskbar is Shell_TrayWnd, each other
 * monitor's a Shell_SecondaryTrayWnd).
 */
export const taskbarSnapshot = (): string => {
  const autoHide = (appBarMessage(ABM_GETSTATE).reply & ABS_AUTOHIDE) !== 0;
  const edges = monitors().map((monitor) => {
    const holder = appBarMessage(ABM_GETAUTOHIDEBAREX, {
      uEdge: ABE_BOTTOM,
      rc: {
        left: monitor.x,
        top: monitor.y,
        right: monitor.x + monitor.width,
        bottom: monitor.y + monitor.height,
      },
    }).reply;
    const held =
      holder === 0 ? 'nothing' : `${windowClassName(holder)} ${holder}`;
    return `${monitor.device} ${monitor.width}x${monitor.height} at ${monitor.x},${monitor.y}: bottom held by ${held}`;
  });
  return [`auto-hide ${autoHide ? 'on' : 'off'}`, ...edges].join('; ');
};

const WM_COMMAND = 0x0111;
const IDOK = 1;

/**
 * Presses OK on Explorer's "Taskbar" message box ("A toolbar is already
 * hidden on this side of your screen"), if one is open; answers whether
 * there was one. Only a box of Explorer's own (the taskbar's process).
 */
export const closeTaskbarPopup = (): boolean => {
  const taskbar = mainTaskbar();
  if (taskbar === 0) {
    return false;
  }
  const explorer = processIdOfWindow(taskbar);
  let closed = false;
  for (
    let box = Number(FindWindowEx(0, 0, '#32770', 'Taskbar'));
    box !== 0;
    box = Number(FindWindowEx(0, box, '#32770', 'Taskbar'))
  ) {
    if (IsWindowVisible(box) && processIdOfWindow(box) === explorer) {
      PostMessage(box, WM_COMMAND, IDOK, 0);
      closed = true;
    }
  }
  return closed;
};

/** Turns the taskbar's auto-hide off and on again, so Explorer files it afresh. */
export const reapplyTaskbarAutoHide = () => {
  const taskbar = mainTaskbar();
  if (taskbar === 0) {
    return;
  }
  appBarMessage(ABM_SETSTATE, { hWnd: taskbar, lParam: 0 });
  appBarMessage(ABM_SETSTATE, { hWnd: taskbar, lParam: ABS_AUTOHIDE });
};

/** Whether a process runs as admin ("elevated"); null if Windows won't say. */
export const isElevated = (processId: number): boolean | null => {
  const handle = Number(
    OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, processId),
  );
  if (handle === 0) {
    return null;
  }
  try {
    const token = [0];
    if (!OpenProcessToken(handle, TOKEN_QUERY, token)) {
      return null;
    }
    try {
      const elevation = [0];
      return GetTokenInformation(
        token[0]!,
        TOKEN_ELEVATION_CLASS,
        elevation,
        4,
        [0],
      )
        ? elevation[0] !== 0
        : null;
    } finally {
      CloseHandle(token[0]!);
    }
  } finally {
    CloseHandle(handle);
  }
};
