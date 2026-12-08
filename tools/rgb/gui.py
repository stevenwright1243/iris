"""Shared by lconnect.py, kanali.py and hp_screen.py: monitors, cua-driver calls, and a window
that is put in a known place, clicked, and put back.

Monitors come and go: when the LG sleeps it leaves the desktop, the HP becomes the primary
monitor and every coordinate changes. So nothing here is a fixed screen position. Windows
are centred on whichever monitor is primary now, sized for that monitor's scaling, and
positions inside them are given at 100% scaling and multiplied up.
"""

import ctypes
import ctypes.wintypes as wt
import json
import os
import subprocess
import tempfile
import time
from dataclasses import dataclass

CUA = r"C:\Program Files\Cua\cua-driver\bin\cua-driver.exe"
SESSION = f"rgb-toggle-{int(time.time())}-{os.getpid()}"  # a new one each run: an ended one can't be reused

user32 = ctypes.windll.user32
# Real pixels on every monitor, whatever its scaling. Must happen before any window call.
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))


class GuiError(RuntimeError):
    pass


# --- Monitors -----------------------------------------------------------------------

class MONITORINFOEXW(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT),
                ("dwFlags", wt.DWORD), ("szDevice", wt.WCHAR * 32)]


class DISPLAY_DEVICEW(ctypes.Structure):
    _fields_ = [("cb", wt.DWORD), ("DeviceName", wt.WCHAR * 32), ("DeviceString", wt.WCHAR * 128),
                ("StateFlags", wt.DWORD), ("DeviceID", wt.WCHAR * 128), ("DeviceKey", wt.WCHAR * 128)]


@dataclass
class Monitor:
    handle: int
    left: int
    top: int
    right: int
    bottom: int
    scale: float   # 1.0 = 100%, 1.5 = 150%
    primary: bool
    device_id: str  # contains the model code, e.g. HPN398A for the HP 727pq


user32.GetMonitorInfoW.argtypes = [wt.HMONITOR, ctypes.c_void_p]
_ENUM = ctypes.WINFUNCTYPE(ctypes.c_int, wt.HMONITOR, wt.HDC, ctypes.POINTER(wt.RECT), wt.LPARAM)


def monitors() -> list[Monitor]:
    handles, found = [], []
    user32.EnumDisplayMonitors(None, None, _ENUM(lambda h, d, r, p: handles.append(h) or 1), 0)
    for h in handles:
        info = MONITORINFOEXW()
        info.cbSize = ctypes.sizeof(info)
        user32.GetMonitorInfoW(h, ctypes.byref(info))
        dx, dy = ctypes.c_uint(), ctypes.c_uint()
        ctypes.windll.shcore.GetDpiForMonitor(wt.HMONITOR(h), 0, ctypes.byref(dx), ctypes.byref(dy))
        r = info.rcMonitor
        found.append(Monitor(h, r.left, r.top, r.right, r.bottom, dx.value / 96,
                             bool(info.dwFlags & 1), _showing(info.szDevice)))
    return found


def _showing(output: str) -> str:
    """The device id of the monitor showing a display output. An output can list monitors that
    aren't showing it (the LG, after it was turned off, stays listed first on the HP's output),
    so the first one marked active is taken, not simply the first."""
    i = 0
    while True:
        dev = DISPLAY_DEVICEW()
        dev.cb = ctypes.sizeof(dev)
        if not user32.EnumDisplayDevicesW(output, i, ctypes.byref(dev), 1):
            return ""
        if dev.StateFlags & 1:  # DISPLAY_DEVICE_ACTIVE
            return dev.DeviceID
        i += 1


def primary_monitor() -> Monitor:
    return next(m for m in monitors() if m.primary)


# --- cua-driver ---------------------------------------------------------------------

def cua(tool: str, **args) -> dict:
    """Run one cua-driver tool through its command line and return the JSON reply."""
    args.setdefault("session", SESSION)
    result = subprocess.run(
        [CUA, "call", tool], input=json.dumps(args), capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=60, creationflags=subprocess.CREATE_NO_WINDOW,
    )
    try:
        reply = json.loads(result.stdout)
    except ValueError:
        # Some tools answer with a plain sentence when they succeed.
        if result.returncode == 0:
            return {"text": result.stdout.strip()}
        raise GuiError(f"cua-driver {tool} failed: {(result.stdout + result.stderr)[:500]}")
    if result.returncode not in (0, 255) or reply.get("effect") == "refused":
        raise GuiError(f"cua-driver {tool} refused: {json.dumps(reply)[:500]}")
    return reply


def hide_agent_cursor() -> None:
    """Don't draw cua-driver's own pointer on the screen during this run."""
    cua("set_agent_cursor_enabled", enabled=False)


def finish() -> None:
    """End the cua-driver session, which takes its on-screen cursor off the screen."""
    cua("end_session")


# --- A window to click in -----------------------------------------------------------

class WorkWindow:
    """An app's window, centred on the primary monitor at a known size while it's clicked.

    Positions given to click() are in pixels at 100% scaling, from the window's corner.
    """

    def __init__(self, app: str, title: str, exe: str, size: tuple[int, int]):
        self.app, self.title = app, title
        info = self._find(exe)
        self.pid, self.window_id = info["pid"], info["window_id"]
        if info.get("minimized"):
            self.restore()
            info = self._find(exe)
        self.original = info["bounds"]
        m = primary_monitor()
        self.scale = m.scale
        w, h = round(size[0] * m.scale), round(size[1] * m.scale)
        self.frame = ((m.left + m.right - w) // 2, (m.top + m.bottom - h) // 2, w, h)
        b = self.original
        self.moved = (b["x"], b["y"], b["width"], b["height"]) != self.frame
        if self.moved:
            self._move_to(self.frame)
            time.sleep(1.5)  # crossing to a differently scaled monitor makes it re-lay itself out
            self._move_to(self.frame)  # again, in case the scaling change altered the size
            time.sleep(0.8)
        self.look()

    def _windows(self) -> list[dict]:
        return [w for w in cua("list_windows", app=self.app).get("windows", [])
                if w.get("title") == self.title]

    def _find(self, exe: str) -> dict:
        for attempt in range(2):
            found = self._windows()
            if found:
                return found[0]
            if attempt == 0:
                cua("launch_app", path=exe)  # by the admin-rights service, so no UAC prompt
                time.sleep(8)
        raise GuiError(f"{self.title}'s window could not be found or opened")

    def restore(self) -> None:
        """Bring a minimised window back."""
        cua("bring_to_front", pid=self.pid, window_id=self.window_id)
        for _ in range(10):
            time.sleep(0.5)
            if not user32.IsIconic(wt.HWND(self.window_id)):
                return
        raise GuiError(f"{self.title} is minimised and could not be brought back")

    def _move_to(self, frame: tuple[int, int, int, int]) -> None:
        x, y, w, h = frame
        cua("set_window_frame", pid=self.pid, window_id=self.window_id, x=x, y=y, width=w, height=h)

    def put_back(self) -> None:
        if self.moved:
            b = self.original
            self._move_to((b["x"], b["y"], b["width"], b["height"]))

    def look(self) -> str:
        """Take a picture of the window (even if it's covered) and return its path."""
        # Also needed before clicking: cua-driver only takes pixel clicks against a window it
        # has looked at this session.
        shot = os.path.join(tempfile.gettempdir(), "rgb-toggle-window.png")
        cua("get_window_state", pid=self.pid, window_id=self.window_id,
            include_accessibility_tree=False, max_image_dimension=0, screenshot_out_file=shot)
        return shot

    def picture(self):
        """The window as it looks now, with positions at 100% scaling like click() takes."""
        from PIL import Image
        image = Image.open(self.look()).convert("RGB")
        # The picture is what the app drew, at the scaling the app thinks it has. Some apps
        # (L-Connect) keep the scaling from when they started and Windows stretches them on
        # screen; if that's bigger than the monitor's, the picture is cut off at the right.
        drawn = user32.GetDpiForWindow(wt.HWND(self.window_id)) / 96
        return image.resize((round(image.width / drawn), round(image.height / drawn)))

    def on_screen(self):
        """The window as the monitor shows it (brought to the front first), at 100% scaling.

        Unlike picture(), never cut off; but only good while nothing covers the window.
        """
        from PIL import ImageGrab
        cua("bring_to_front", pid=self.pid, window_id=self.window_id)
        time.sleep(0.4)
        x, y, w, h = self.frame
        image = ImageGrab.grab(bbox=(x, y, x + w, y + h), all_screens=True).convert("RGB")
        return image.resize((round(w / self.scale), round(h / self.scale)))

    def click(self, x: float, y: float, pause: float = 0.5) -> None:
        cua("click", pid=self.pid, window_id=self.window_id, delivery_mode="foreground",
            x=x * self.scale, y=y * self.scale)
        time.sleep(pause)

    def click_batch(self, points: list[tuple[float, float]], pause_after: float) -> None:
        """Several clicks in one cua-driver call, 0.25 s apart (much faster than one call each)."""
        steps = [{"tool": "click", "args": {"x": x * self.scale, "y": y * self.scale}}
                 for x, y in points]
        cua("run_steps", pid=self.pid, window_id=self.window_id, steps=steps,
            delivery_mode="foreground", delay_ms=250)
        time.sleep(pause_after)


def get_cursor() -> tuple[int, int]:
    point = wt.POINT()
    user32.GetCursorPos(ctypes.byref(point))
    return point.x, point.y


def set_cursor(x: int, y: int) -> None:
    user32.SetCursorPos(x, y)
