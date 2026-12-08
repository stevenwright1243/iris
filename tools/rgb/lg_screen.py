"""The LG ultrawide: asleep and awake, by stopping and restarting its video signal.

With no signal the LG goes to standby by itself, and a signal wakes it. This is the same as
choosing "Show only on 1" and "Extend" in Windows' display settings. A power command sent down
the cable (DDC/CI) isn't used: the LG leaves the desktop when it's off, and Windows can't send
anything to a monitor that isn't on the desktop, so it could not be woken again.

The "LG off" arrangement has to be saved: going into standby, the LG briefly drops off its cable
(about 11 s after the signal stops), and Windows then puts back whatever arrangement is saved.
Windows keeps the normal one (sizes, positions, refresh rates) too, as its "Extend" one, which is
what "on" asks for. By hand: Win+P, Extend.
"""

import ctypes
import ctypes.wintypes as wt
import time

import gui

LG_MODEL = "GSM7862"

# Windows' display configuration functions (QueryDisplayConfig and SetDisplayConfig). Only the
# few fields used here are named; the rest are passed back exactly as Windows gave them.
_ONLY_ACTIVE = 0x2
_APPLY, _SUPPLIED, _ALLOW_CHANGES, _SAVE = 0x80, 0x20, 0x400, 0x200
_EXTEND = 0x4  # the "Extend" arrangement Windows last used for the connected monitors
_SOURCE_MODE = 1


class LUID(ctypes.Structure):
    _fields_ = [("low", wt.DWORD), ("high", wt.LONG)]


class PATH(ctypes.Structure):
    _fields_ = [("source_adapter", LUID), ("source_id", wt.UINT), ("source_mode", wt.UINT),
                ("source_flags", wt.UINT),
                ("target_adapter", LUID), ("target_id", wt.UINT), ("target_mode", wt.UINT),
                ("target_rest", wt.UINT * 8), ("flags", wt.UINT)]


class MODE(ctypes.Structure):
    # For a source mode, `data` starts: width, height, pixel format, x, y.
    _fields_ = [("type", wt.UINT), ("id", wt.UINT), ("adapter", LUID), ("data", ctypes.c_int32 * 12)]


class TARGET_NAME(ctypes.Structure):
    _fields_ = [("type", wt.UINT), ("size", wt.UINT), ("adapter", LUID), ("id", wt.UINT),
                ("flags", wt.UINT), ("technology", wt.UINT), ("manufacturer", wt.USHORT),
                ("product", wt.USHORT), ("connector", wt.UINT), ("name", wt.WCHAR * 64),
                ("device_path", wt.WCHAR * 128)]


assert (ctypes.sizeof(PATH), ctypes.sizeof(MODE), ctypes.sizeof(TARGET_NAME)) == (72, 64, 420)

_user32 = ctypes.windll.user32


def _active() -> tuple[list[PATH], ctypes.Array]:
    for _ in range(5):  # the arrangement can change between the two calls
        paths, modes = wt.UINT(), wt.UINT()
        _user32.GetDisplayConfigBufferSizes(_ONLY_ACTIVE, ctypes.byref(paths), ctypes.byref(modes))
        path_list, mode_list = (PATH * paths.value)(), (MODE * modes.value)()
        error = _user32.QueryDisplayConfig(_ONLY_ACTIVE, ctypes.byref(paths), path_list,
                                           ctypes.byref(modes), mode_list, None)
        if not error:
            return list(path_list)[:paths.value], mode_list
        time.sleep(0.3)
    raise gui.GuiError(f"Windows didn't list the monitors (error {error})")


def _device_path(path: PATH) -> str:
    name = TARGET_NAME(type=2, size=ctypes.sizeof(TARGET_NAME), adapter=path.target_adapter,
                       id=path.target_id)
    error = _user32.DisplayConfigGetDeviceInfo(ctypes.byref(name))
    if error:
        raise gui.GuiError(f"Windows didn't name a monitor (error {error})")
    return name.device_path


def is_on() -> bool:
    return any(LG_MODEL in m.device_id for m in gui.monitors())


def _wait(on: bool, seconds: float) -> bool:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if is_on() == on:
            return True
        time.sleep(0.3)
    return False


def turn_off() -> None:
    paths, modes = _active()
    lg = [LG_MODEL in _device_path(p) for p in paths]
    if not any(lg):
        return
    keep = [p for p, is_lg in zip(paths, lg) if not is_lg]
    if not keep:
        raise gui.GuiError("the LG is the only monitor, so it can't be turned off")
    # One monitor must be at 0,0 (that makes it the main one): shift the rest to fit.
    sources = {p.source_mode for p in keep}
    if any(i >= len(modes) or modes[i].type != _SOURCE_MODE for i in sources):
        raise gui.GuiError("Windows described the monitors in an unexpected way")
    first = modes[keep[0].source_mode]
    dx, dy = first.data[3], first.data[4]
    for i in sources:
        modes[i].data[3] -= dx
        modes[i].data[4] -= dy
    error = _user32.SetDisplayConfig(len(keep), (PATH * len(keep))(*keep), len(modes), modes,
                                     _APPLY | _SUPPLIED | _ALLOW_CHANGES | _SAVE)
    if error:
        raise gui.GuiError(f"Windows refused to turn the LG's signal off (error {error})")
    if not _wait(False, 10):
        raise gui.GuiError("the LG is still on the desktop")


def turn_on() -> None:
    if is_on():
        return
    error = 0
    for _ in range(3):
        if not is_on():
            error = _user32.SetDisplayConfig(0, None, 0, None, _APPLY | _EXTEND)
        if is_on() or (not error and _wait(True, 10)):
            _save_arrangement()
            # Waking, the LG can drop off its cable for a moment; Windows then puts back the
            # saved arrangement, which is now this one. Make sure it held.
            if _stays(True, 3):
                return
        time.sleep(1)
    raise gui.GuiError(f"the LG didn't come back (last error {error}); try its own button")


def _save_arrangement() -> None:
    """Saves the monitors as they are now as Windows' arrangement for them. "Extend" alone
    doesn't: without this the saved one stays "LG off" (turn_off saves it), and a blip as the
    LG wakes would bring it back (probably why a wake on 2026-12-08 undid itself at once)."""
    paths, modes = _active()
    error = _user32.SetDisplayConfig(len(paths), (PATH * len(paths))(*paths), len(modes), modes,
                                     _APPLY | _SUPPLIED | _ALLOW_CHANGES | _SAVE)
    if error:
        raise gui.GuiError(f"Windows refused to save the monitors' arrangement (error {error})")


def _stays(on: bool, seconds: float) -> bool:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if is_on() != on:
            return False
        time.sleep(0.3)
    return True
