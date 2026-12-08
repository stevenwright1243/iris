"""Sandbox test of fast-on / fast-off in rgb.pyw, and of mixing them with the old buttons.

No hardware: every device is a stand-in, and the saved state goes to a temporary folder. The
stand-ins behave like the real ones where it matters: KANALI's switch does nothing if it's already
where it's asked to go, and L-Connect's LCD slider sends nothing if it's already there.
"""
import importlib.machinery
import importlib.util
import os
import shutil
import sys
import tempfile
import threading
import types

folder = tempfile.mkdtemp(prefix="rgb-test-")
os.environ["RGB_TOGGLE_DATA_DIR"] = folder
PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "rgb.pyw")
loader = importlib.machinery.SourceFileLoader("rgb", PATH)
rgb = importlib.util.module_from_spec(importlib.util.spec_from_loader("rgb", loader))
loader.exec_module(rgb)
rgb.TEMP, rgb.LOG_FILE, rgb.PID_FILE = folder, os.path.join(folder, "log"), os.path.join(folder, "pid")

dev: dict = {}
calls: list = []
broken: set = set()


def reset():
    dev.clear()
    dev.update(lights=50, lcd=75, sliders=50, lcd_slider=75, override=250, temporary=None, switch=True, hp=50, black=False,
               keys=1000, screen=1000, mouse=True, argb=True, gpu=True, photo=False, rainbow=True, corner=False)
    calls.clear()
    broken.clear()
    for f in os.listdir(folder):
        os.remove(os.path.join(folder, f))


def call(name):
    calls.append(name)
    if name in broken:
        raise RuntimeError(f"{name} is broken")


# --- stand-ins ---------------------------------------------------------------------------------
def lconnect_apply(on):
    call("clicks:lconnect")
    dev["lights"] = dev["sliders"] = 50 if on else 0          # Apply always sends
    if dev["lcd_slider"] != (75 if on else 0):                # the LCD slider only when moved
        dev["lcd_slider"] = dev["lcd"] = 75 if on else 0


def kanali_set(on):
    call("clicks:kanali")
    if dev["switch"] != on:
        dev["switch"] = on
        dev["override"] = 250 if on else 0
        dev["temporary"] = None  # the app stores the new brightness, which makes Android drop the temporary one


def tryx():
    """What you'd see: the temporary brightness if there is one, else what the app on it wants."""
    return dev["override"] if dev["temporary"] is None else dev["temporary"]


class Service:
    def __init__(self, read_only=True):
        self.read_only = read_only


def api_apply(on, service):
    call("api:lianli")
    assert service.read_only is False
    dev["lights"], dev["lcd"] = (50, 75) if on else (0, 0)


class Screen:
    def is_dark(self):
        call("adb:read")
        return tryx() == 0

    def turn_off(self):
        call("adb:write")
        dev["temporary"] = 0

    def turn_on(self):
        call("adb:write")
        dev["temporary"] = None


def setter(name):
    return lambda v: (call(f"set {name}"), dev.__setitem__(name, v))[1]


def module(name, **parts):
    m = types.ModuleType(name)
    m.__dict__.update(parts)
    sys.modules[name] = m


module("lconnect", apply=lconnect_apply)
module("kanali", set_screen=kanali_set)
module("gui", finish=lambda: call("gui.finish"))
module("lianli_api", Service=Service, plan=lambda s, on: call("api:plan"), apply=api_apply)
module("tryx_adb", Screen=Screen)
module("black_screen", window=lambda: dev["black"], close=lambda: dev.__setitem__("black", False))
module("hp_screen", get_brightness=lambda: dev["hp"], set_brightness=setter("hp"), DEFAULT_BRIGHTNESS=50,
       show_image=lambda before: (call("cua:photo"), dev.__setitem__("photo", True), 7)[2],
       close_image=lambda w: (call("close photo"), dev.__setitem__("photo", False))[1],
       cursor_to_corner=lambda: (call("corner"), dev.__setitem__("corner", True))[1])
module("inputs", keyboard_brightness=lambda: dev["keys"], set_keyboard_brightness=setter("keys"),
       keyboard_screen_brightness=lambda: dev["screen"], set_keyboard_screen_brightness=setter("screen"),
       FULL_BRIGHTNESS=1000, mouse_lights_off=lambda: (call("mouse off"), dev.__setitem__("mouse", False))[1],
       mouse_lights_on=lambda: (call("mouse on"), dev.__setitem__("mouse", True))[1])


def popen(args, **_):
    assert args[-1].endswith(r"prototype\black_screen.py") and os.path.exists(args[-1]), args
    call("black window")
    dev["black"] = True


rgb.subprocess = types.SimpleNamespace(Popen=popen, DETACHED_PROCESS=8, CREATE_NEW_PROCESS_GROUP=512)
rgb.start_rainbow = lambda: dev.__setitem__("argb", True)


def argb_off():
    call("openrgb")
    dev["argb"] = dev["gpu"] = False
    rgb.update_state(gpu_is_off=True)


def gpu_on():
    if rgb.load_state()["gpu_is_off"]:
        dev["gpu"] = True
        rgb.update_state(gpu_is_off=False)


argb_off.__name__, gpu_on.__name__ = "openrgb_lights_off", "gpu_lights_on"
rgb.openrgb_lights_off, rgb.gpu_lights_on = argb_off, gpu_on

# --- checks -------------------------------------------------------------------------------------
n = 0


def check(name, ok):
    global n
    print("ok  " if ok else "FAIL", name)
    if not ok:
        print("  ", dev, "\n  ", calls, "\n  ", rgb.load_state())
        if os.path.exists(rgb.LOG_FILE):
            print(open(rgb.LOG_FILE, encoding="utf-8").read())
    assert ok, name
    n += 1


def dark(covered=True):
    return (dev["lights"] == dev["lcd"] == tryx() == dev["hp"] == dev["keys"] == dev["screen"] == 0
            and not (dev["mouse"] or dev["argb"] or dev["gpu"]) and (dev["black"] or dev["photo"]) == covered)


def lit():
    return (dev["lights"], dev["lcd"], tryx(), dev["hp"], dev["keys"], dev["screen"]) == (50, 75, 250, 50, 1000, 1000) \
        and dev["temporary"] is None and dev["mouse"] and dev["argb"] and dev["gpu"] and not dev["black"] and not dev["photo"]


def in_step():
    """Lit, and L-Connect's sliders and KANALI's switch agree with it."""
    return lit() and (dev["sliders"], dev["lcd_slider"], dev["switch"]) == (50, 75, True)


def clicked():
    return any(c.startswith(("clicks", "cua")) for c in calls)


def press(name):
    calls.clear()
    {"off": rgb.turn_off, "on": rgb.turn_on, "fast-off": rgb.fast_off, "fast-on": rgb.fast_on}[name]()


def no_log():
    return not os.path.exists(rgb.LOG_FILE)


reset()
press("fast-off")
check("fast-off: everything dark, pointer in the corner, no clicks, no errors", dark() and dev["corner"] and not clicked() and no_log())
check("the pointer moves last", calls[-1] == "corner")
press("fast-on")
check("fast-on: everything back as it was, no clicks, no errors", in_step() and not clicked() and no_log())
check("nothing left marked as off", not any(v is True for v in rgb.load_state().values()))
press("fast-on")
check("fast-on again: nothing sent to a device", lit() and not [c for c in calls if c != "gui.finish"])

reset()
for i in range(3):
    press("fast-off")
    press("fast-off")
check("fast-off several times is still dark", dark() and not clicked())
press("fast-on")
check("...and one fast-on brings it all back", in_step())

# Every order of up to four presses, with the four buttons, must end right.
import itertools
wrong = []
total = 0
for length in range(1, 5):
    for order in itertools.product(("off", "on", "fast-off", "fast-on"), repeat=length):
        reset()
        for name in order:
            press(name)
            ok = dark() if name.endswith("off") else in_step()
            total += 1
            if not ok or not no_log():
                wrong.append((order, name, dict(dev)))
                break
check(f"{total} presses over every order of up to 4 buttons: always fully dark or fully lit "
      f"({wrong[:2] if wrong else 'and in step'})", not wrong)

reset()
press("off")
press("fast-on")
check("fast-on after the old off uses clicks, once", clicked() and in_step())
press("fast-off")
press("on")
check("the old on after fast-off needs no clicks", not any(c.startswith("clicks") for c in calls) and in_step())

for part, still in (("api:plan", "lights"), ("api:lianli", "lights"), ("adb:read", "tryx"), ("adb:write", "tryx"), ("set hp", "hp"), ("openrgb", "argb"),
                    ("mouse off", "mouse"), ("set keys", "keys"), ("black window", "black")):
    reset()
    broken.add(part)
    press("fast-off")
    others = [k for k in ("lights", "tryx", "hp", "argb", "mouse", "keys", "screen") if k != still]
    check(f"{part} failing is logged and the rest still go dark",
          not any(tryx() if k == "tryx" else dev[k] for k in others) and not no_log())
    broken.clear()
    press("fast-on")
    check("   ...and fast-on still brings everything back", in_step())

reset()
rgb.update_state(kanali_is_off=True, lconnect_is_off=True)  # off by the old button, then a restart lit them
press("fast-off")
check("after a restart lit things the state calls off, fast-off still darkens them", dark())

reset()
dev["override"] = 100
press("fast-off")
press("fast-on")
check("the TRYX brightness goes back to what it was", tryx() == 100)
reset()
press("fast-off")
dev["temporary"] = None  # e.g. KANALI restarted, or the PC was locked and unlocked
press("fast-off")
check("a TRYX screen that came back by itself is darkened again", dark())
press("fast-on")
check("...and comes back", in_step())

reset()
open(os.path.join(folder, "rgb-toggle-gui.lock"), "w").close()
timer = threading.Timer(1.0, lambda: os.remove(os.path.join(folder, "rgb-toggle-gui.lock")))
timer.start()
press("fast-off")
check("waits for a run that's still busy, then works", dark())
reset()
gone = rgb.only_one_run
rgb.only_one_run = lambda wait_seconds=0: gone(0.3)
open(os.path.join(folder, "rgb-toggle-gui.lock"), "w").close()
press("fast-off")
check("if it stays busy, it does nothing and says so", lit() and "still busy" in open(rgb.LOG_FILE, encoding="utf-8").read())
rgb.only_one_run = gone

reset()
threads = [threading.Thread(target=lambda i=i: [rgb.update_state(**{f"t{i}": k}) for k in range(40)]) for i in range(8)]
[t.start() for t in threads]
[t.join() for t in threads]
check("8 steps saving at once lose nothing", all(rgb.load_state()[f"t{i}"] == 39 for i in range(8)) and
      not [f for f in os.listdir(folder) if "broken" in f])

shutil.rmtree(folder)
print(f"\n{n} checks passed")
