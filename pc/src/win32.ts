// Calls into Windows' own DLLs through koffi, a "foreign function interface":
// a C function's signature is described as a string, and koffi lets it be
// called from JS. Main process only. The few the Windows port needs to find
// and close a project's windows, copied from Hermit Purple's win32.ts.
import koffi from 'koffi';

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
