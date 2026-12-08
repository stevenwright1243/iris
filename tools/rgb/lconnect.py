"""Turn the Lian Li wireless devices' lighting off and back on by clicking through L-Connect 3.

L-Connect has no command line or API, so this drives its window with cua-driver: it opens
the L-Wireless Utility page, and for each device sets the sliders and presses Apply.

  off: lighting brightness 0% on every device, LCD brightness 0% on the LCD fans
  on:  the defaults below (only brightness and LCD brightness; effects, speeds and
       directions are never touched)

Each slider is read from the screen before and after it's clicked, so it doesn't matter
where it starts, and a click that misses is noticed and made up for.

Why it moves the real mouse: L-Connect runs as administrator and ignores clicks posted
in the background, so every click is a real one (cua-driver's "foreground" mode). The
mouse is put back where it was afterwards. This needs the cua-driver copy in Program
Files, whose service runs with admin rights; the one in AppData can't reach L-Connect.

All positions are for the window at 960 x 540 at 100% scaling. gui.WorkWindow centres the
window on whichever monitor is primary (the LG, or the HP while the LG is asleep), sizes it
for that monitor's scaling, scales the positions to match, and puts the window back after.
If L-Connect's layout changes in an update, these numbers need measuring again.
"""

import time

import gui

EXE = r"C:\Program Files\Lian-Li\L-Connect 3\L-Connect 3.exe"
SIZE = (960, 540)

# --- Your defaults, restored by "on" (from L-Connect, 22 Nov 2026) --------------------
DEVICES = [
    # name in L-Connect's list, row to click, lighting brightness %, LCD brightness % (None = no LCD)
    # The Strimer goes first on purpose: a fan's page left open on its LCD or speed panel keeps
    # that panel (with other controls where brightness should be) until another device is opened.
    {"name": "#5 StrimerW_1", "row": (273, 157), "kind": "strimer", "brightness": 50, "lcd": None},
    {"name": "#2 TL W_LCDG2", "row": (273, 77), "kind": "fan", "brightness": 50, "lcd": 75},
    {"name": "#3 TL W_LCDG3", "row": (273, 104), "kind": "fan", "brightness": 50, "lcd": 50},
    {"name": "#4 TL W_G4", "row": (273, 130), "kind": "fan", "brightness": 50, "lcd": None},
]
# L-Connect's sliders only take 0/25/50/75/100%, so defaults must be one of those.

# --- Where things are in the window -----------------------------------------------------
NAV_WIRELESS_UTILITY = (105, 227)
# Each slider's track: left end, right end, middle of its height.
SLIDERS = {
    "fan": {"brightness": (761, 903, 412), "lcd": (555, 675, 288)},
    "strimer": {"brightness": (562, 700, 362)},
}
APPLY = {"fan": (602, 513), "strimer": (803, 441)}
# The knob's middle stops this far inside each end of the track.
KNOB_INSET = 5


def _read_slider(shot, slider: tuple[int, int, int]) -> int:
    """The slider's value in %, from where its white knob is."""
    left, right, y = slider
    white = [x for x in range(left - 4, right + 5)
             if sum(1 for j in range(y - 6, y + 7) if min(shot.getpixel((x, j))) > 215) >= 2]
    if not white or white[-1] - white[0] > 16:
        raise gui.GuiError("a slider could not be read (is something covering L-Connect?)")
    middle = (white[0] + white[-1]) / 2
    start, end = left + KNOB_INSET, right - KNOB_INSET
    return min(100, max(0, round((middle - start) / (end - start) * 4) * 25))


def _slider_clicks(slider: tuple[int, int, int], steps: int) -> list[tuple[float, float]]:
    """Clicks moving a slider this many 25% steps (negative = down).

    A click on the track moves the slider one 25% step towards the click, wherever it lands.
    They're kept clear of the very ends, which don't take clicks.
    """
    left, right, y = slider
    return [(right - 13, y)] * steps if steps > 0 else [(left + 8, y)] * -steps


def _set_sliders(win: gui.WorkWindow, device: dict, lights_on: bool) -> None:
    sliders = SLIDERS[device["kind"]]
    wanted = {name: device[name] if lights_on else 0
              for name in sliders if device[name] is not None}
    for _ in range(5):
        shot = win.on_screen()
        now = {name: _read_slider(shot, sliders[name]) for name in wanted}
        if now == wanted:
            return
        clicks = []
        for name in wanted:
            clicks += _slider_clicks(sliders[name], (wanted[name] - now[name]) // 25)
        win.click_batch(clicks, pause_after=0.4)
    raise gui.GuiError(f"{device['name']}'s sliders are at {now}, not {wanted}")


def _is_selected(win: gui.WorkWindow, device: dict) -> bool:
    """Whether L-Connect's list shows this device as the open one (a bright arrow on its row)."""
    y = device["row"][1]
    box = win.picture().crop((333, y - 8, 347, y + 8))
    bright = sum(1 for x in range(box.width) for j in range(box.height)
                 if box.getpixel((x, j))[2] > 180 and box.getpixel((x, j))[0] < 110)
    return bright >= 6


def _check_selected(win: gui.WorkWindow, device: dict) -> None:
    """Make sure the device's page is open before anything on it is clicked."""
    for _ in range(3):
        if _is_selected(win, device):
            return
        win.click(*device["row"], pause=2.0)
    raise gui.GuiError(f"L-Connect didn't open {device['name']}'s page")


def _open() -> gui.WorkWindow:
    """L-Connect's window on its L-Wireless Utility page, with the devices listed.

    Retried for about 1.5 minutes: just after login L-Connect is still starting, shows its
    splash window over itself, and hasn't found the devices yet. Nothing is changed here.
    """
    for attempt in range(9):
        win = None
        try:
            win = gui.WorkWindow("L-Connect", "L-Connect3", EXE, SIZE)
            win.click(*NAV_WIRELESS_UTILITY, pause=1.2)
            win.click(*DEVICES[0]["row"], pause=2.0)
            if _is_selected(win, DEVICES[0]):
                return win
            problem = "its devices aren't listed"
        except gui.GuiError as e:
            problem = e
        if win is not None:
            win.put_back()
        time.sleep(8)
    raise gui.GuiError(f"L-Connect isn't ready: {problem}")


def apply(lights_on: bool) -> None:
    """Set every Lian Li device to off (0%) or to its default, and press Apply."""
    mouse = gui.get_cursor()
    gui.hide_agent_cursor()  # it would cover the sliders being read
    win = _open()
    try:
        for device in DEVICES:
            if device is not DEVICES[0]:  # _open() leaves the first one open
                win.click(*device["row"], pause=2.0)  # pages load slowly
            _check_selected(win, device)
            _set_sliders(win, device, lights_on)
            # Apply is sent to the fans wirelessly; the next page's clicks get lost if they come
            # too soon. Nothing follows the last one, so hardly any wait there.
            win.click(*APPLY[device["kind"]], pause=0.5 if device is DEVICES[-1] else 2.0)
    finally:
        win.put_back()
        gui.set_cursor(*mouse)
