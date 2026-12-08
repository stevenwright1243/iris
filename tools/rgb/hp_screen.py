"""The HP 727pq monitor: its brightness, the black screensaver image on it, and the cursor.

Brightness goes to the monitor over its display cable (DDC/CI), so nothing is clicked. The
image opens in the normal Windows picture viewer (Photos) and is made full screen with F11.
Everything finds the HP by its model code, so it works whether or not the LG is awake (the
HP's position changes when the LG comes and goes).
"""

import ctypes
import ctypes.wintypes as wt
import os
import time

import gui

HP_MODEL = "HPN398A"
IMAGE = r"C:\Users\steve\Desktop\screensaver.png"
VIEWER = "Photos"           # the app that opens it
DEFAULT_BRIGHTNESS = 50     # used by "on" only if the HP was already at 0 when "off" ran


def monitor() -> gui.Monitor:
    for m in gui.monitors():
        if HP_MODEL in m.device_id:
            return m
    raise gui.GuiError("the HP monitor isn't connected to the desktop (off or asleep?)")


# --- Brightness (DDC/CI) ------------------------------------------------------------

class PHYSICAL_MONITOR(ctypes.Structure):
    _fields_ = [("handle", wt.HANDLE), ("description", wt.WCHAR * 128)]


_dxva2 = ctypes.windll.dxva2
_dxva2.GetNumberOfPhysicalMonitorsFromHMONITOR.argtypes = [wt.HMONITOR, ctypes.POINTER(wt.DWORD)]
_dxva2.GetPhysicalMonitorsFromHMONITOR.argtypes = [wt.HMONITOR, wt.DWORD, ctypes.POINTER(PHYSICAL_MONITOR)]
_dxva2.GetVCPFeatureAndVCPFeatureReply.argtypes = [
    wt.HANDLE, wt.BYTE, ctypes.c_void_p, ctypes.POINTER(wt.DWORD), ctypes.POINTER(wt.DWORD)]
_dxva2.SetVCPFeature.argtypes = [wt.HANDLE, wt.BYTE, wt.DWORD]
_dxva2.DestroyPhysicalMonitor.argtypes = [wt.HANDLE]
_BRIGHTNESS = 0x10  # the standard (MCCS) code for a monitor's brightness


def _with_hp(action):
    """Run action(handle) on the HP, retrying: monitors sometimes miss a DDC message."""
    for attempt in range(5):
        handle = monitor().handle
        count = wt.DWORD()
        if _dxva2.GetNumberOfPhysicalMonitorsFromHMONITOR(handle, ctypes.byref(count)) and count.value:
            found = (PHYSICAL_MONITOR * count.value)()
            _dxva2.GetPhysicalMonitorsFromHMONITOR(handle, count.value, found)
            try:
                result = action(found[0].handle)
                if result is not None:
                    return result
            finally:
                for m in found:
                    _dxva2.DestroyPhysicalMonitor(m.handle)
        time.sleep(0.5)
    raise gui.GuiError("the HP monitor didn't answer the brightness command")


def get_brightness() -> int:
    def read(handle):
        now, top = wt.DWORD(), wt.DWORD()
        ok = _dxva2.GetVCPFeatureAndVCPFeatureReply(
            handle, _BRIGHTNESS, None, ctypes.byref(now), ctypes.byref(top))
        return now.value if ok else None
    return _with_hp(read)


def set_brightness(percent: int) -> None:
    for _ in range(4):
        _with_hp(lambda handle: True if _dxva2.SetVCPFeature(handle, _BRIGHTNESS, percent) else None)
        time.sleep(0.4)
        if get_brightness() == percent:
            return
    raise gui.GuiError(f"the HP monitor did not go to {percent}% brightness")


# --- The black image, full screen on the HP --------------------------------------------

def _viewer_windows() -> list[dict]:
    return [w for w in gui.cua("list_windows", app=VIEWER).get("windows", [])
            if w.get("app_name", "").lower() == f"{VIEWER}.exe".lower()]


def _titled(windows: list[dict]) -> list[dict]:
    return [w for w in windows if w.get("title", "").startswith(os.path.basename(IMAGE))]


def _open_image(opened_before: int | None) -> dict:
    """Open the image (or find it already open) and return its window."""
    before = _viewer_windows()
    already = [w for w in before if w["window_id"] == opened_before] or _titled(before)
    if already:
        return already[0]
    known = {w["window_id"] for w in before}
    os.startfile(IMAGE)  # opens in the default viewer, like a double-click
    for _ in range(30):
        time.sleep(0.5)
        # A fresh window is titled just "Photos" for a while, so look for the new one.
        windows = _viewer_windows()
        new = _titled(windows) or [w for w in windows if w["window_id"] not in known
                                   and w.get("is_on_screen") and w["bounds"]["width"] > 200]
        if new:
            time.sleep(1.5)  # let it finish drawing before it's moved
            return new[0]
    raise gui.GuiError(f"{IMAGE} did not open in {VIEWER}")


def _rect(hwnd: int) -> tuple[int, int, int, int]:
    r = wt.RECT()
    gui.user32.GetWindowRect(wt.HWND(hwnd), ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def _fills(hwnd: int, m: gui.Monitor) -> bool:
    # Exactly the monitor: a maximised window sticks out a few pixels, so it doesn't count.
    return _rect(hwnd) == (m.left, m.top, m.right, m.bottom)


def _press_f11(window: dict) -> None:
    gui.cua("press_key", pid=window["pid"], window_id=window["window_id"], key="f11",
            delivery_mode="foreground")
    time.sleep(1.5)


def show_image(opened_before: int | None = None) -> int:
    """Show the image full screen on the HP and return its window's id, for close_image()."""
    m = monitor()
    window = _open_image(opened_before)
    hwnd, pid = window["window_id"], window["pid"]
    gui.cua("bring_to_front", pid=pid, window_id=hwnd)
    time.sleep(0.7)
    if not _fills(hwnd, m):
        for other in gui.monitors():  # full screen on another monitor: come out of it first
            if other.handle != m.handle and _fills(hwnd, other):
                _press_f11(window)
        gui.cua("set_window_frame", pid=pid, window_id=hwnd,
                x=m.left + 100, y=m.top + 100, width=900, height=900)
        time.sleep(0.7)
        _press_f11(window)
    if not _fills(hwnd, m):
        raise gui.GuiError(f"the image did not go full screen on the HP (it's at {_rect(hwnd)})")
    return hwnd


def close_image(hwnd: int | None) -> None:
    """Close the window show_image() opened, if it's still open (and still the viewer's)."""
    WM_CLOSE = 0x0010
    windows = _viewer_windows()
    for w in windows:
        if w["window_id"] == hwnd or w in _titled(windows):
            gui.user32.PostMessageW(wt.HWND(w["window_id"]), WM_CLOSE, 0, 0)


# --- Cursor -------------------------------------------------------------------------

def cursor_to_corner() -> None:
    """Put the mouse pointer on the HP's bottom-left pixel."""
    m = monitor()
    spot = (m.left, m.bottom - 1)
    for _ in range(3):
        gui.set_cursor(*spot)
        time.sleep(0.1)
        if gui.get_cursor() == spot:
            return
    raise gui.GuiError(f"the pointer is at {gui.get_cursor()}, not {spot}")
