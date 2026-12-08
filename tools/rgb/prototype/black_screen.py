"""PROTOTYPE: the HP filled with black by our own window (no Photos, no F11, no cua).

  pythonw black_screen.py          show it, until closed
  python  black_screen.py close    close it

screensaver.png is black in every pixel, so nothing needs to be drawn from it. It behaves like
Photos in F11: a taskbar button (click it to minimise, right-click > Close), and Esc, Alt+F4 or a
double-click on it closes it. Unlike Photos it doesn't take focus when it opens. The pointer shows
while it moves over it and hides after 2 seconds still. It follows the HP when the LG sleeps or
wakes (the HP's position changes then).
"""
import ctypes
import ctypes.wintypes as wt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import gui

TITLE = "RGB Toggle - black screen"
CLASS = "RgbToggleBlackScreen"
HP_MODEL = "HPN398A"

user32, gdi32 = ctypes.windll.user32, ctypes.windll.gdi32
WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM)
user32.DefWindowProcW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.DefWindowProcW.restype = ctypes.c_ssize_t
user32.FindWindowW.argtypes, user32.FindWindowW.restype = [wt.LPCWSTR, wt.LPCWSTR], wt.HWND
user32.CreateWindowExW.restype = wt.HWND
user32.CreateWindowExW.argtypes = [wt.DWORD, wt.LPCWSTR, wt.LPCWSTR, wt.DWORD, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                   ctypes.c_int, wt.HWND, wt.HMENU, wt.HINSTANCE, wt.LPVOID]
user32.SetWindowPos.argtypes = [wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.UINT]
user32.SetTimer.argtypes = [wt.HWND, ctypes.c_size_t, wt.UINT, ctypes.c_void_p]
user32.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.KillTimer.argtypes = [wt.HWND, ctypes.c_size_t]
user32.LoadCursorW.argtypes, user32.LoadCursorW.restype = [wt.HINSTANCE, ctypes.c_void_p], wt.HANDLE
user32.SetCursor.argtypes = [wt.HANDLE]
user32.IsIconic.argtypes = [wt.HWND]
gdi32.GetStockObject.restype = wt.HGDIOBJ

WM_DESTROY, WM_CLOSE, WM_SETCURSOR, WM_TIMER, WM_KEYDOWN = 0x2, 0x10, 0x20, 0x113, 0x100
WM_MOUSEMOVE, WM_LBUTTONDBLCLK, VK_ESCAPE = 0x200, 0x203, 0x1B
SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW, SWP_HIDEWINDOW = 0x10, 0x4, 0x40, 0x80
HWND_TOP, HWND_BOTTOM = 0, 1
PLACE_TIMER, POINTER_TIMER, POINTER_SECONDS = 1, 2, 2
ARROW = user32.LoadCursorW(None, 32512)


class WNDCLASSW(ctypes.Structure):
    _fields_ = [("style", wt.UINT), ("proc", WNDPROC), ("cls_extra", ctypes.c_int), ("wnd_extra", ctypes.c_int),
                ("instance", wt.HINSTANCE), ("icon", wt.HICON), ("cursor", wt.HANDLE), ("background", wt.HBRUSH),
                ("menu", wt.LPCWSTR), ("name", wt.LPCWSTR)]


def hp() -> gui.Monitor | None:
    return next((m for m in gui.monitors() if HP_MODEL in m.device_id), None)


def window() -> int | None:
    return user32.FindWindowW(CLASS, None) or None


def close() -> None:
    if hwnd := window():
        user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)


def show(behind: bool = False) -> None:
    if window():
        return
    placed = {"at": None}
    pointer = {"shown": False, "at": None}

    def place(hwnd):
        if user32.IsIconic(hwnd):  # minimised: place it when it's back
            return
        m = hp()
        at = m and (m.left, m.top, m.right - m.left, m.bottom - m.top)
        if at == placed["at"]:
            return
        if at is None:  # the HP is off: nothing to cover
            user32.SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOZORDER | SWP_HIDEWINDOW)
        else:
            first = placed["at"] is None
            user32.SetWindowPos(hwnd, HWND_BOTTOM if behind else HWND_TOP, *at,
                                SWP_NOACTIVATE | SWP_SHOWWINDOW | (0 if first else SWP_NOZORDER))
        placed["at"] = at

    def on_message(hwnd, message, w, l):
        if message == WM_TIMER and w == PLACE_TIMER:
            place(hwnd)
            return 0
        if message == WM_TIMER and w == POINTER_TIMER:
            user32.KillTimer(hwnd, POINTER_TIMER)
            pointer["shown"] = False
            user32.SetCursor(None)
            return 0
        if message == WM_MOUSEMOVE:
            if l != pointer["at"]:  # Windows also sends this when nothing moved (e.g. the window appeared)
                if pointer["at"] is not None:
                    pointer["shown"] = True
                    user32.SetCursor(ARROW)
                    user32.SetTimer(hwnd, POINTER_TIMER, POINTER_SECONDS * 1000, None)
                pointer["at"] = l
            return 0
        if message == WM_SETCURSOR:
            user32.SetCursor(ARROW if pointer["shown"] else None)
            return 1
        if message == WM_KEYDOWN and w == VK_ESCAPE:
            user32.DestroyWindow(wt.HWND(hwnd))
            return 0
        if message == WM_LBUTTONDBLCLK:
            user32.DestroyWindow(wt.HWND(hwnd))
            return 0
        if message == WM_DESTROY:
            user32.PostQuitMessage(0)
            return 0
        return user32.DefWindowProcW(hwnd, message, w, l)

    proc = WNDPROC(on_message)  # kept in a variable so Python doesn't free it while Windows uses it
    cls = WNDCLASSW(style=0x8, proc=proc, background=gdi32.GetStockObject(4), name=CLASS)  # double-clicks; black
    user32.RegisterClassW(ctypes.byref(cls))
    # A taskbar button (APPWINDOW), no border (POPUP), and a window menu and minimise (SYSMENU,
    # MINIMIZEBOX) so the taskbar button can minimise and close it. place() shows it without focus.
    hwnd = user32.CreateWindowExW(0x40000, CLASS, TITLE, 0x80000000 | 0x80000 | 0x20000, 0, 0, 0, 0,
                                  None, None, None, None)
    if not hwnd:
        raise gui.GuiError("the black window could not be made")
    place(hwnd)
    user32.SetTimer(hwnd, PLACE_TIMER, 1000, None)
    message = wt.MSG()
    while user32.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
        user32.DispatchMessageW(ctypes.byref(message))


if __name__ == "__main__":
    close() if sys.argv[1:] == ["close"] else show(behind="behind" in sys.argv)
