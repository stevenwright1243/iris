"""One-click on/off for everything that glows: the motherboard ARGB lights (Corsair fans, RAM
heatsinks, light strips), the GPU, the Lian Li fans and Strimer, the TRYX screen and the HP.

Usage:  pythonw rgb.pyw on | off | fast-on | fast-off | toggle | startup | lg | lg-on | lg-off

  off     stop the rainbow and turn the lights black; turn the GPU's lighting off (saving
          its mode and settings first), and the keyboard's and mouse's (inputs.py); then,
          one after another:
            - Lian Li fans and Strimer to 0%, through L-Connect (lconnect.py)
            - TRYX Panorama screen off, through KANALI (kanali.py)
            - HP monitor to 0% brightness, over its display cable (hp_screen.py)
            - the black screensaver.png full screen on the HP
            - the mouse pointer to the HP's bottom-left pixel
  on      undo all of that: only what "off" switched off, back to how it was
  toggle  off if the rainbow is running, otherwise on
  startup what the Startup folder's shortcut runs at login: "on" without the parts that move
          the mouse (the Lian Li devices and the TRYX screen), which wait for "on"
  lg      puts the LG monitor to sleep, or wakes it (lg_screen.py). Separate from on and off,
          except that "startup" wakes it if this put it to sleep. lg-on and lg-off do only
          that, and nothing if it's already so (Iris's LG monitor button)

  fast-off, fast-on   the same without any clicking (on trial), all at once: the Lian Li devices
          through L-Connect's own service, the TRYX screen through KANALI's connection to it,
          and a plain black window instead of the image (the three modules in prototype\\).
          L-Connect's and KANALI's windows don't know about those changes, so an "on" always
          undoes an "off" the way it was done: mixing the two kinds of button works, but
          "fast-on" after the old "off" has to click (once).

The L-Connect and KANALI parts of "on" and "off" move the real mouse. A step that fails is
written to the log and the rest still run.

Talks to the OpenRGB Windows service (it starts with Windows) through its SDK
server on 127.0.0.1:6742. The GPU's own effect is never changed, only switched
off and back on. Its saved settings live in Documents\\Apps\\RGB Toggle (or in
the folder named by the RGB_TOGGLE_DATA_DIR environment variable, for tests).

Your board only supports OpenRGB's "Direct" mode, which shows exactly the
colours it is sent and has no built-in animations. So "on" starts a small
background process that redraws the rainbow FPS times a second.
"""

import colorsys
import contextlib
import ctypes
import importlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import uuid

from openrgb import OpenRGBClient
from openrgb.utils import DeviceType, ModeColors, ModeDirections, RGBColor

# --- Tweak these to taste -------------------------------------------------
DEVICE_NAME = "MSI MYSTIC LIGHT"
# Effect per motherboard header:
#   "fade": every LED on the header the same colour, slowly fading round the wheel
#   "wave": a rainbow that moves along the LEDs
ZONE_STYLES = {
    "JARGB 1": "wave",  # light strips + RAM heatsinks
    "JARGB 2": "fade",  # Corsair fans
}
WAVE_SECONDS_PER_CYCLE = 75  # "wave" only: time for the rainbow to move one full rainbow along
WAVE_DIRECTION = 1           # "wave" only: 1 or -1 to make it flow the other way
FRAME_SECONDS = 0.3    # gap between colour updates. This MSI board needs ~0.28 s to take
                       # each one, so sending faster only queues frames up in OpenRGB.
SECONDS_PER_CYCLE = 60 # how long one full trip round the colour wheel takes. With only
                       # ~3 updates a second, a faster cycle shows bigger steps.
LEDS_PER_RAINBOW = 112 # "wave" only: LEDs one full rainbow is spread over (one strip has 28).
                       # Higher = more in-between shades, so a smoother blend, but each strip
                       # shows less of the rainbow at once.
# The GPU's lighting when "on" has no saved look to put back (normally it has one).
GPU_DEFAULT = {"mode": "Color Cycle", "speed": 3, "brightness": 10}
BRIGHTNESS = 0.5       # 0.0 to 1.0, like a brightness slider (50% power). Eyes see 50% power
                       # as more than half as bright; about 0.3 looks half as bright.
GAMMA = 2.2            # brightness correction so blends look as even to the eye as they are
                       # in maths. 1.0 = off; higher = red/orange/yellow get more of the cycle.
# --------------------------------------------------------------------------

PROTOTYPE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prototype")

TEMP = tempfile.gettempdir()
PID_FILE = os.path.join(TEMP, "rgb-toggle.pid")
LOG_FILE = os.path.join(TEMP, "rgb-toggle.log")


def log(message: str) -> None:
    # pythonw has no console, so problems go to a small log file instead.
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}\n")


# --- Saved state: Documents\Apps\RGB Toggle\state.json -----------------------

ABOUT_TEXT = """\
# RGB Toggle

Belongs to the RGB on/off script at C:\\AI\\Iris\\tools\\rgb\\rgb.pyw
(Iris's RGB and LG monitor buttons, and the RGB and LG desktop shortcuts),
in the Iris repo.

- `backups\\`: L-Connect's and KANALI's settings and media as they were on
  2026-11-25, and the scripts as they were then. Kept by hand; nothing reads them.

- `state.json`: whether the GPU's lighting is switched off by the script, and the
  GPU's lighting mode and settings from just before it was switched off, so
  "RGB On" can put them back exactly. Safe to delete only while the GPU is on.
  Also what else "RGB Off" switched off, so "RGB On" undoes only that:
  `lconnect_is_off` (Lian Li devices), `kanali_is_off` (TRYX screen),
  `hp_is_dimmed` and `hp_brightness` (the HP monitor, and its brightness before),
  `image_is_open` and `image_window` (the black screensaver image on the HP),
  `keyboard_is_off` and `keyboard_brightness` (0-1000, as it was before),
  `keyboard_screen_is_off` and `keyboard_screen` (the same for its small screen),
  `mouse_is_off` (the mouse's lighting is held off by the script).
  `lg_is_off` is the LG monitor, put to sleep by the LG Sleep-Wake shortcut.
  `lconnect_off_fast` and `kanali_off_fast`: that "off" was RGB Fast Off's, so it's undone
  without clicking. (`tryx_brightness` is left over from a first version and not used.)
"""


def documents_dir() -> str:
    # Ask Windows where Documents is, since it can be moved (e.g. into OneDrive).
    folder_id = ctypes.create_string_buffer(
        uuid.UUID("FDD39AD0-238F-46AF-ADB4-6C85480369C7").bytes_le, 16)  # FOLDERID_Documents
    path = ctypes.c_wchar_p()
    result = ctypes.windll.shell32.SHGetKnownFolderPath(folder_id, 0, None, ctypes.byref(path))
    if result != 0:
        raise OSError(f"SHGetKnownFolderPath failed: {result:#x}")
    try:
        return path.value
    finally:
        ctypes.windll.ole32.CoTaskMemFree(path)


def data_dir() -> str:
    return os.environ.get("RGB_TOGGLE_DATA_DIR") or os.path.join(documents_dir(), "Apps", "RGB Toggle")


DEFAULT_STATE = {"gpu_is_off": False, "gpus": {}, "lconnect_is_off": False,
                 "kanali_is_off": False, "hp_is_dimmed": False, "hp_brightness": None,
                 "image_is_open": False, "image_window": None,
                 "keyboard_is_off": False, "keyboard_brightness": None,
                 "keyboard_screen_is_off": False, "keyboard_screen": None, "mouse_is_off": False,
                 "lg_is_off": False,
                 "lconnect_off_fast": False, "kanali_off_fast": False}


# The fast buttons run their steps at once, in threads. Without this, two steps could each read
# the file, then each write it back, and the second would undo the first's change (or Windows
# would refuse to swap the file while another step reads it). Re-entrant: update_state() holds
# it while calling load_state().
STATE_LOCK = threading.RLock()


def load_state() -> dict:
    with STATE_LOCK:
        return _load_state()


def _load_state() -> dict:
    path = os.path.join(data_dir(), "state.json")
    try:
        with open(path, encoding="utf-8") as f:
            saved = json.load(f)
        if not isinstance(saved, dict):
            raise ValueError("not a JSON object")
    except FileNotFoundError:
        return dict(DEFAULT_STATE)
    except (OSError, ValueError) as e:
        # Unreadable: move it aside rather than overwrite it, and start fresh.
        aside = f"{path}.broken-{time.strftime('%Y%m%d-%H%M%S')}"
        os.replace(path, aside)
        log(f"state.json could not be read ({e}); moved to {aside}")
        return dict(DEFAULT_STATE)
    # Saved values over the defaults, field by field; unknown fields are kept.
    state = dict(DEFAULT_STATE)
    state.update(saved)
    for flag, default in DEFAULT_STATE.items():
        if isinstance(default, bool) and not isinstance(state[flag], bool):
            state[flag] = default
    if not isinstance(state["gpus"], dict):
        state["gpus"] = {}
    if type(state["hp_brightness"]) is not int or not 0 < state["hp_brightness"] <= 100:
        state["hp_brightness"] = None
    for level in ("keyboard_brightness", "keyboard_screen"):
        if type(state[level]) is not int or not 0 < state[level] <= 1000:
            state[level] = None
    if type(state["image_window"]) is not int:
        state["image_window"] = None
    return state


def update_state(**changes) -> None:
    with STATE_LOCK:
        state = load_state()
        state.update(changes)
        save_state(state)


def save_state(state: dict) -> None:
    folder = data_dir()
    os.makedirs(folder, exist_ok=True)
    about = os.path.join(folder, "ABOUT.md")
    try:
        with open(about, encoding="utf-8") as f:
            current = f.read()
    except OSError:
        current = None
    if current != ABOUT_TEXT:
        with open(about, "w", encoding="utf-8") as f:
            f.write(ABOUT_TEXT)
    # Write to a temporary file, then swap it in, so a crash can't leave half a file.
    path = os.path.join(folder, "state.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)
    os.replace(path + ".tmp", path)


# --- GPU: switch its lighting off and back on, never changing its effect -----

def gpus(client: OpenRGBClient) -> list:
    return [d for d in client.devices if d.type == DeviceType.GPU]


def rgb_list(colors) -> list:
    return [[c.red, c.green, c.blue] for c in colors or []]


def gpu_snapshot(device) -> dict:
    mode = device.modes[device.active_mode]
    return {
        "mode": mode.name,
        "speed": mode.speed,
        "brightness": mode.brightness,
        "direction": None if mode.direction is None else int(mode.direction),
        "mode_colors": rgb_list(mode.colors) if mode.colors else None,
        "led_colors": rgb_list(device.colors),
    }


def gpu_restore(device, snap: dict) -> None:
    mode = next(m for m in device.modes if m.name == snap["mode"])
    if snap.get("speed") is not None:
        mode.speed = snap["speed"]
    if snap.get("brightness") is not None:
        mode.brightness = snap["brightness"]
    if snap.get("direction") is not None:
        mode.direction = ModeDirections(snap["direction"])
    if snap.get("mode_colors"):
        mode.colors = [RGBColor(*c) for c in snap["mode_colors"]]
    device.set_mode(mode)  # not saved to the card, so a reboot still brings back its own setting
    if mode.color_mode == ModeColors.PER_LED and snap.get("led_colors"):
        device.set_colors([RGBColor(*c) for c in snap["led_colors"]])


def is_dark(snap: dict) -> bool:
    return snap["mode"] in ("Static", "Direct") and not any(map(any, snap.get("led_colors") or []))


def gpu_off(client: OpenRGBClient) -> None:
    state = load_state()
    if not state["gpu_is_off"]:
        # Remember exactly how it looks now, before switching it off. But OpenRGB can't read
        # the card: after a reboot it just assumes "Static, all black". That isn't how the card
        # looks, so never save it over the last look that was really set.
        for device in gpus(client):
            snap = gpu_snapshot(device)
            if not is_dark(snap):
                state["gpus"] = {**state["gpus"], device.name: snap}
        update_state(gpus=state["gpus"], gpu_is_off=True)
    for device in gpus(client):
        device.set_mode("Static")
        device.set_color(RGBColor(0, 0, 0))


def gpu_on(client: OpenRGBClient) -> None:
    state = load_state()
    if not state["gpu_is_off"]:
        return  # we never switched it off, so leave it exactly as it is
    for device in gpus(client):
        snap = state["gpus"].get(device.name)
        if not snap or is_dark(snap):
            snap = GPU_DEFAULT
        if any(m.name == snap["mode"] for m in device.modes):
            gpu_restore(device, snap)
        else:
            log(f"{device.name!r} has no {snap['mode']!r} mode; left as it is")
    update_state(gpu_is_off=False)


# --- The keyboard and mouse, by messages to them (inputs.py): no clicking --------------

def keyboard_off() -> None:
    import inputs
    now = inputs.keyboard_brightness()
    if now > 0:
        update_state(keyboard_brightness=now)  # what "on" puts back
    update_state(keyboard_is_off=True)
    inputs.set_keyboard_brightness(0)


def keyboard_on() -> None:
    state = load_state()
    if state["keyboard_is_off"]:
        import inputs
        inputs.set_keyboard_brightness(state["keyboard_brightness"] or inputs.FULL_BRIGHTNESS)
        update_state(keyboard_is_off=False)


def keyboard_screen_off() -> None:
    import inputs
    now = inputs.keyboard_screen_brightness()
    if now > 0:
        update_state(keyboard_screen=now)
    update_state(keyboard_screen_is_off=True)
    inputs.set_keyboard_screen_brightness(0)


def keyboard_screen_on() -> None:
    state = load_state()
    if state["keyboard_screen_is_off"]:
        import inputs
        inputs.set_keyboard_screen_brightness(state["keyboard_screen"] or inputs.FULL_BRIGHTNESS)
        update_state(keyboard_screen_is_off=False)


def mouse_off() -> None:
    import inputs
    update_state(mouse_is_off=True)
    inputs.mouse_lights_off()


def mouse_on() -> None:
    if load_state()["mouse_is_off"]:
        import inputs
        inputs.mouse_lights_on()
        update_state(mouse_is_off=False)


# --- The Lian Li devices, TRYX screen and HP monitor (lconnect.py, kanali.py, hp_screen.py) ---
# gui and the modules using it are imported inside these, so a problem in them can't stop
# the OpenRGB lights (or the background rainbow, which doesn't need them).

def lian_li(lights_on: bool) -> None:
    """Switch the Lian Li devices, unless they're already that way. ~35 s, moves the mouse."""
    state = load_state()
    if state["lconnect_is_off"] != lights_on:
        return  # already off (for "off") or never switched off by us (for "on")
    if lights_on and state["lconnect_off_fast"]:
        lianli_api = fast_module("lianli_api")
        lianli_api.apply(True, lianli_api.Service(read_only=False))
    else:
        import lconnect
        lconnect.apply(lights_on)
    update_state(lconnect_is_off=not lights_on, lconnect_off_fast=False)


def tryx_off() -> None:
    import kanali
    kanali.set_screen(False)
    update_state(kanali_is_off=True, kanali_off_fast=False)


def tryx_on() -> None:
    state = load_state()
    if state["kanali_is_off"]:
        if state["kanali_off_fast"]:
            fast_module("tryx_adb").Screen().turn_on()
        else:
            import kanali
            kanali.set_screen(True)
        update_state(kanali_is_off=False, kanali_off_fast=False)


# The same without clicking (fast-off). Their "on" is in lian_li() and tryx_on() above.

def fast_module(name: str):
    """One of the modules in prototype\\, imported only when needed."""
    if PROTOTYPE not in sys.path:
        sys.path.append(PROTOTYPE)
    return importlib.import_module(name)


def fast_lian_li_off() -> None:
    lianli_api = fast_module("lianli_api")
    service = lianli_api.Service(read_only=False)
    lianli_api.plan(service, False)  # raises, with nothing changed, if anything isn't as expected
    if not load_state()["lconnect_is_off"]:  # if the old "off" did it, that's still how to undo it
        update_state(lconnect_is_off=True, lconnect_off_fast=True)
    lianli_api.apply(False, service)


def fast_tryx_off() -> None:
    screen = fast_module("tryx_adb").Screen()
    if screen.is_dark():
        return  # already, by this or by the old "off", and that's how it will be undone
    update_state(kanali_is_off=True, kanali_off_fast=True)
    screen.turn_off()


def black_open() -> None:
    black_screen = fast_module("black_screen")
    if not black_screen.window():
        # The window needs a process of its own, which stays until it's closed.
        subprocess.Popen([sys.executable, os.path.join(PROTOTYPE, "black_screen.py")],
                         creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
                         close_fds=True)
    wait_for_black(black_screen, there=True)


def black_close() -> None:
    black_screen = fast_module("black_screen")
    black_screen.close()
    wait_for_black(black_screen, there=False)


def wait_for_black(black_screen, there: bool) -> None:
    end = time.monotonic() + 5
    while bool(black_screen.window()) != there:
        if time.monotonic() > end:
            raise RuntimeError(f"the black window didn't {'open' if there else 'close'}")
        time.sleep(0.05)


def hp_dim() -> None:
    import hp_screen
    now = hp_screen.get_brightness()
    if now > 0:
        update_state(hp_brightness=now)  # what "on" puts back
    update_state(hp_is_dimmed=True)
    hp_screen.set_brightness(0)


def hp_undim() -> None:
    state = load_state()
    if state["hp_is_dimmed"]:
        import hp_screen
        hp_screen.set_brightness(state["hp_brightness"] or hp_screen.DEFAULT_BRIGHTNESS)
        update_state(hp_is_dimmed=False)


def lg_switch(on: bool | None) -> None:
    """The LG on (True), off (False), or the other way from how it is (None). Waits for an "on"
    or "off" that is clicking through windows to finish (moving the monitors would move them),
    and fails if one is still busy after that, so a tap never quietly does nothing."""
    import lg_screen
    with only_one_run(wait_seconds=30) as alone:
        if not alone:
            raise RuntimeError("another RGB run was still busy after 30 seconds")
        if on is None:
            on = not lg_screen.is_on()
        if on:
            lg_screen.turn_on()
            update_state(lg_is_off=False)
        else:
            update_state(lg_is_off=True)
            lg_screen.turn_off()


def lg_on() -> None:
    if load_state()["lg_is_off"]:
        import lg_screen
        lg_screen.turn_on()
        update_state(lg_is_off=False)


def image_open() -> None:
    import hp_screen
    update_state(image_is_open=True)
    update_state(image_window=hp_screen.show_image(load_state()["image_window"]))


def image_close() -> None:
    state = load_state()
    if state["image_is_open"]:
        import hp_screen
        hp_screen.close_image(state["image_window"])
        update_state(image_is_open=False, image_window=None)


def cursor_to_corner() -> None:
    import hp_screen
    hp_screen.cursor_to_corner()


def hide_cua_cursor() -> None:
    import gui
    gui.finish()


def run_steps(*steps) -> None:
    """Run each step in turn; one that fails is logged and doesn't stop the others."""
    for step in steps:
        try:
            step()
        except Exception:
            log(f"{getattr(step, '__name__', step)} failed:\n{traceback.format_exc()}")


def run_together(*steps) -> None:
    """Run the steps at the same time, and wait for them all."""
    threads = [threading.Thread(target=run_steps, args=(step,)) for step in steps]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()


@contextlib.contextmanager
def only_one_run(wait_seconds: float = 0):
    """True if no other run is busy clicking through windows, else False (logged)."""
    lock = os.path.join(TEMP, "rgb-toggle-gui.lock")
    end = time.monotonic() + wait_seconds
    while True:
        try:
            if time.time() - os.path.getmtime(lock) > 180:
                os.remove(lock)  # left behind by a run that crashed
        except OSError:
            pass
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL)
            break
        except (FileExistsError, PermissionError):  # PermissionError: just being deleted
            if time.monotonic() > end:
                log("another run is still busy; this one skipped its window steps")
                yield False
                return
            time.sleep(0.2)
    try:
        yield True
    finally:
        os.close(fd)
        os.remove(lock)


def connect(wait_seconds: float = 60) -> OpenRGBClient:
    # Retry for a while, in case this runs at boot before the service is up.
    deadline = time.monotonic() + wait_seconds
    while True:
        try:
            return OpenRGBClient("127.0.0.1", 6742, name="rgb-toggle")
        except Exception:
            if time.monotonic() > deadline:
                raise
            time.sleep(2)


def find_device(client: OpenRGBClient):
    for device in client.devices:
        if device.name == DEVICE_NAME:
            return device
    raise RuntimeError(f"OpenRGB has no device called {DEVICE_NAME!r}")


def running_pid() -> int | None:
    """PID of the background rainbow process, or None if it isn't running."""
    try:
        with open(PID_FILE, encoding="utf-8") as f:
            pid = int(f.read().strip())
    except (OSError, ValueError):
        return None
    # Make sure that PID is still a Python process (PIDs get reused).
    out = subprocess.run(
        ["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"],
        capture_output=True, text=True, creationflags=subprocess.CREATE_NO_WINDOW,
    ).stdout.lower()
    return pid if "python" in out else None


def rainbow_loop() -> None:
    with open(PID_FILE, "w", encoding="utf-8") as f:
        f.write(str(os.getpid()))
    start = time.monotonic()
    # Keep going if the OpenRGB service hiccups or restarts: log it, wait, reconnect.
    while True:
        try:
            client = connect(wait_seconds=600)
            device = find_device(client)
            device.set_mode("Direct")
            while True:
                t = time.monotonic() - start
                colors = []
                for zone in device.zones:
                    style = ZONE_STYLES.get(zone.name, "fade")
                    for i in range(len(zone.leds)):
                        if style == "wave":
                            hue = WAVE_DIRECTION * (i / LEDS_PER_RAINBOW - t / WAVE_SECONDS_PER_CYCLE)
                        else:
                            hue = t / SECONDS_PER_CYCLE
                        colors.append(hue_to_color(hue))
                device.set_colors(colors, fast=True)
                time.sleep(FRAME_SECONDS)
        except Exception:
            log(f"rainbow loop error, reconnecting:\n{traceback.format_exc()}")
            time.sleep(3)


def hue_to_color(hue: float) -> RGBColor:
    r, g, b = colorsys.hsv_to_rgb(hue % 1.0, 1.0, 1.0)
    # LEDs are linear but eyes aren't: half power looks much brighter than half.
    # Raising each channel to GAMMA undoes that, so in-between shades last as long
    # to the eye as the pure colours do.
    r, g, b = (BRIGHTNESS * c ** GAMMA for c in (r, g, b))
    return RGBColor(round(r * 255), round(g * 255), round(b * 255))


def start_up() -> None:
    """At login: what "on" does, minus everything that goes through cua-driver and could move
    the mouse (the TRYX screen and the Lian Li devices). Those stay marked as off, so pressing
    "on" brings them back.
    """
    start_rainbow()
    run_steps(hp_undim, lg_on, keyboard_on, keyboard_screen_on, mouse_on, gpu_lights_on)
    # The image's window didn't survive the restart, so there's nothing left to close.
    update_state(image_is_open=False, image_window=None)


def turn_on() -> None:
    start_rainbow()
    with only_one_run() as alone:
        if alone:
            run_steps(hp_undim, black_close, image_close)  # the screen first, so you can see
        run_steps(keyboard_on, keyboard_screen_on, mouse_on, gpu_lights_on)
        if alone:
            run_steps(tryx_on, lian_li_on, hide_cua_cursor)


def start_rainbow() -> None:
    if not running_pid():
        # Start a copy of this script in the background, with no window.
        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__), "run"],
            creationflags=subprocess.DETACHED_PROCESS
            | subprocess.CREATE_NEW_PROCESS_GROUP
            | subprocess.CREATE_NO_WINDOW,
            close_fds=True,
        )


def gpu_lights_on() -> None:
    # Long wait: at login this may run before the OpenRGB service is ready.
    client = connect(wait_seconds=300)
    try:
        gpu_on(client)
    finally:
        client.disconnect()


def lian_li_on() -> None:
    lian_li(lights_on=True)


def lian_li_off() -> None:
    lian_li(lights_on=False)


def turn_off() -> None:
    run_steps(openrgb_lights_off, keyboard_off, keyboard_screen_off, mouse_off)
    with only_one_run() as alone:
        if alone:
            run_steps(lian_li_off, tryx_off, hp_dim, image_open, hide_cua_cursor, cursor_to_corner)


def keyboard_all_off() -> None:  # one after the other: they share the keyboard's connection
    run_steps(keyboard_off, keyboard_screen_off)


def keyboard_all_on() -> None:
    run_steps(keyboard_on, keyboard_screen_on)


def fast_off() -> None:
    with only_one_run(wait_seconds=10) as alone:
        if alone:
            run_together(openrgb_lights_off, keyboard_all_off, mouse_off, fast_lian_li_off,
                         fast_tryx_off, hp_dim, black_open)
            run_steps(cursor_to_corner)


def fast_on() -> None:
    start_rainbow()
    with only_one_run(wait_seconds=10) as alone:
        if not alone:
            return
        state = load_state()
        steps = [hp_undim, black_close, image_close, keyboard_all_on, mouse_on, gpu_lights_on]
        clicking = []  # what the old "off" switched off; these can't run at the same time
        (steps if state["kanali_off_fast"] else clicking).append(tryx_on)
        (steps if state["lconnect_off_fast"] else clicking).append(lian_li_on)
        run_together(*steps)
        if clicking and (state["kanali_is_off"] or state["lconnect_is_off"]):
            run_steps(*clicking, hide_cua_cursor)


def openrgb_lights_off() -> None:
    pid = running_pid()
    if pid:
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/F"],
            capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW,
        )
        time.sleep(0.3)  # let its last frame land before we paint black over it
    try:
        os.remove(PID_FILE)
    except OSError:
        pass
    client = connect(wait_seconds=10)
    try:
        device = find_device(client)
        device.set_mode("Direct")
        device.set_color(RGBColor(0, 0, 0))
        gpu_off(client)
    finally:
        client.disconnect()


def main() -> None:
    command = sys.argv[1] if len(sys.argv) > 1 else "toggle"
    try:
        if command == "on":
            turn_on()
        elif command == "startup":
            start_up()
        elif command == "off":
            turn_off()
        elif command == "fast-on":
            fast_on()
        elif command == "fast-off":
            fast_off()
        elif command == "toggle":
            turn_off() if running_pid() else turn_on()
        elif command == "lg":
            lg_switch(None)
        elif command == "lg-on":
            lg_switch(True)
        elif command == "lg-off":
            lg_switch(False)
        elif command == "run":
            rainbow_loop()
        else:
            raise ValueError(f"unknown command {command!r}")
    except Exception:
        log(f"'{command}' failed:\n{traceback.format_exc()}")
        # Also to whoever started it (Iris keeps it in its shortcut's log), and a failure
        # exit code, so Iris's button says it didn't work. (None: pythonw with nowhere to write.)
        if sys.stderr:
            traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
