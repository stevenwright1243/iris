"""Shows the black window for real, checks where it is, that focus didn't move, that it has a taskbar
button and can be minimised, and that close() and Esc each close it."""
import ctypes
import ctypes.wintypes as wt
import os
import subprocess
import sys
import time

import black_screen as b

WM_SYSCOMMAND, SC_MINIMIZE = 0x112, 0xF020
b.user32.GetWindowLongW.argtypes = [wt.HWND, ctypes.c_int]
failed = []


def check(name, ok):
    print("ok  " if ok else "FAIL", name)
    if not ok:
        failed.append(name)


def wait(there):
    t = time.monotonic()
    while bool(b.window()) != there and time.monotonic() - t < 10:
        time.sleep(0.05)
    return bool(b.window()) == there


def start():
    assert not b.window(), "a black window is already open"
    p = subprocess.Popen([sys.executable.replace("python.exe", "pythonw.exe"),
                          os.path.join(os.path.dirname(os.path.abspath(__file__)), "black_screen.py")])
    check("opens", wait(True))
    time.sleep(1.2)
    return p, wt.HWND(b.window())


front = b.user32.GetForegroundWindow()
p, hwnd = start()
r = wt.RECT()
b.user32.GetWindowRect(hwnd, ctypes.byref(r))
m = b.hp()
check(f"fills the HP exactly {(r.left, r.top, r.right, r.bottom)}", (r.left, r.top, r.right, r.bottom) == (m.left, m.top, m.right, m.bottom))
check("visible", bool(b.user32.IsWindowVisible(hwnd)))
check("focus unchanged", b.user32.GetForegroundWindow() == front)
check("has a taskbar button", bool(b.user32.GetWindowLongW(hwnd, -20) & 0x40000))
b.user32.PostMessageW(hwnd, WM_SYSCOMMAND, SC_MINIMIZE, 0)  # what clicking its taskbar button sends
time.sleep(1.5)
check("can be minimised, and stays so", bool(b.user32.IsIconic(hwnd)) and b.window())
b.close()
check("close() closes it", wait(False) and p.wait(10) == 0)

p, hwnd = start()
b.user32.PostMessageW(hwnd, 0x100, 0x1B, 0)  # Esc
check("Esc closes it", wait(False) and p.wait(10) == 0)
check("focus still unchanged", b.user32.GetForegroundWindow() == front)
print("\nall passed" if not failed else f"\n{len(failed)} FAILED")
sys.exit(bool(failed))
