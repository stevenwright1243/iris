"""PROTOTYPE of the parts that used cua, without it:  python fast.py off | on

  Lian Li fans, their LCDs and the Strimer   lianli_api.py   (was L-Connect's window)
  TRYX screen                                tryx_adb.py     (was KANALI's window)
  black picture on the HP                    black_screen.py (was Photos + F11)

They run side by side; one that fails says why and doesn't stop the others. The buttons don't use this yet.
"""
import os
import subprocess
import sys
import threading
import time

import black_screen
import lianli_api
import tryx_adb

HERE = os.path.dirname(os.path.abspath(__file__))


def black(lights_on: bool) -> None:
    if lights_on:
        black_screen.close()
    else:
        subprocess.Popen([sys.executable.replace("python.exe", "pythonw.exe"), os.path.join(HERE, "black_screen.py")],
                         creationflags=0x8 | 0x200, close_fds=True)
    end = time.monotonic() + 5
    while bool(black_screen.window()) == lights_on:
        if time.monotonic() > end:
            raise RuntimeError("the black window didn't " + ("close" if lights_on else "open"))
        time.sleep(0.05)


def main(lights_on: bool) -> int:
    parts = {
        "Lian Li": lambda: lianli_api.apply(lights_on, lianli_api.Service(read_only=False)),
        "TRYX": lambda: tryx_adb.Screen().turn_on() if lights_on else tryx_adb.Screen().turn_off(),
        "black picture": lambda: black(lights_on),
    }
    start, failed = time.monotonic(), []

    def run(name, part):
        try:
            part()
            print(f"{time.monotonic() - start:5.2f}s  {name}: done")
        except Exception as e:
            failed.append(name)
            print(f"{time.monotonic() - start:5.2f}s  {name}: FAILED: {e}")

    threads = [threading.Thread(target=run, args=item) for item in parts.items()]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    print(f"{time.monotonic() - start:5.2f}s  all" if not failed else f"failed: {', '.join(failed)}")
    return len(failed)


if __name__ == "__main__":
    if sys.argv[1:] not in (["on"], ["off"]):
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1] == "on"))
