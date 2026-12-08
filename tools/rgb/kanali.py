"""Turn the TRYX Panorama SE's screen off and on with the Screen switch in KANALI.

KANALI has no command line, so this clicks the switch with cua-driver (it moves the real
mouse: KANALI runs as administrator). The switch is read from a picture of the window
first, so it's only clicked when it needs to change, and read again afterwards to check.
"""

import time

import gui

EXE = r"C:\Program Files\KANALI\KANALI.exe"
SIZE = (1200, 800)          # the window at 100% scaling, which all positions are for
SWITCH = (851, 84)          # middle of the Screen ON/OFF switch
SWITCH_BOX = (829, 74, 873, 95)
SWITCH_KNOB_OFF = (839, 79)  # white when it's off (beside the pause mark on the knob)
DEVICE_ICON = (48, 219)     # the Panorama's page, in the green bar on the left


def read_switch(win: gui.WorkWindow) -> bool | None:
    """True if the screen switch is on, False if off, None if it isn't there to be seen."""
    picture = win.picture()
    box = picture.crop(SWITCH_BOX)
    pixels = [box.getpixel((x, y)) for x in range(box.width) for y in range(box.height)]
    lime = sum(1 for r, g, b in pixels if g > 190 and r > 170 and b < 130)
    if lime > len(pixels) * 0.35:
        return True
    if lime < len(pixels) * 0.02 and min(picture.getpixel(SWITCH_KNOB_OFF)) > 200:
        return False
    return None


def set_screen(on: bool) -> None:
    """Turn the screen on or off. Retried for about a minute: just after login KANALI is still
    starting (and it's safe to repeat, since the switch is only clicked if it's wrong)."""
    for attempt in range(6):
        try:
            return _set_screen(on)
        except gui.GuiError:
            if attempt == 5:
                raise
            time.sleep(8)


def _set_screen(on: bool) -> None:
    mouse = gui.get_cursor()
    win = gui.WorkWindow("KANALI", "KANALI", EXE, SIZE)
    try:
        state = read_switch(win)
        if state is None:  # on another page
            win.click(*DEVICE_ICON, pause=2.0)
            state = read_switch(win)
        if state is None:
            raise gui.GuiError("KANALI's Screen switch could not be found on its page")
        if state != on:
            win.click(*SWITCH, pause=1.5)
            for _ in range(5):
                if read_switch(win) == on:
                    break
                time.sleep(1)
            else:
                raise gui.GuiError(f"KANALI's Screen switch did not turn {'on' if on else 'off'}")
    finally:
        win.put_back()
        gui.set_cursor(*mouse)
