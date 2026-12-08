"""Careful real run: the TRYX screen dark for 8 s, then back. Always ends with it released."""
import time

import adb_look
import tryx_adb

s = tryx_adb.Screen()
print("starts at", s.look())
try:
    t = time.monotonic()
    s.turn_off()
    print(f"dark: {s.look()} ({time.monotonic() - t:.2f}s)")
    time.sleep(8)
    print("after 8 s:", s.look())
finally:
    t = time.monotonic()
    s.turn_on()
    print(f"released ({time.monotonic() - t:.2f}s)")
time.sleep(3)
print("3 s later:", s.look(), "| ADB:", adb_look.host("devices").strip())
