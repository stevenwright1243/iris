"""The keyboard's and mouse's lighting, switched by talking to them directly (no clicking).

Keyboard: Corsair Vanguard Pro 96. Its brightness is a number from 0 to 1000 that can be
read, so "off" remembers it and "on" puts it back. Messages as in OpenLinkHub's driver
for it (github.com/jurkovic-nikola/OpenLinkHub, src/devices/vanguard96pro).

Mouse: Logitech G502 X PLUS on its Lightspeed receiver. "off" takes over its lighting, turns
it black and powers it down; "on" gives control back, so its own onboard lighting returns.
Nothing is stored in the mouse, and its DPI and buttons aren't touched. Messages as in
Solaar (github.com/pwr-Solaar/Solaar), feature 0x8071.
"""

import time

from hid_device import HidDevice, HidError

# --- Keyboard -----------------------------------------------------------------------

_BRIGHTNESS = 0x0002
# The small screen's brightness: a guess. No source names this setting, but it is on the same
# 0-1000 scale, reads 1000, and stays put when the keys' brightness changes.
_SCREEN_BRIGHTNESS = 0x0118
FULL_BRIGHTNESS = 1000


def _keyboard() -> HidDevice:
    return HidDevice(0x1B1C, 0x2B0E, 0xFF42, 0x01)


def _keyboard_ask(kb: HidDevice, message: bytes) -> bytes:
    """Send a command and return the reply's data. Replies start 00 00 00 00 <command> <error>."""
    while kb.read(0):  # drop anything older
        pass
    kb.write(bytes([0, 0, 1, 0]) + message)
    end = time.monotonic() + 1.0
    while time.monotonic() < end:
        reply = kb.read(300)
        if reply and reply[4] == message[0]:
            if reply[5]:
                raise HidError(f"the keyboard refused {message.hex()} (error {reply[5]})")
            return reply[6:]
    raise HidError("the keyboard didn't answer")


def _get(setting: int) -> int:
    with _keyboard() as kb:
        reply = _keyboard_ask(kb, bytes([0x02]) + setting.to_bytes(2, "little"))
        return int.from_bytes(reply[:2], "little")


def _set(setting: int, value: int) -> None:
    with _keyboard() as kb:
        _keyboard_ask(kb, bytes([0x01]) + setting.to_bytes(2, "little") + value.to_bytes(2, "little"))
    time.sleep(0.2)
    now = _get(setting)
    if now != value:
        raise HidError(f"keyboard setting {setting:#x} is {now}, not {value}")


def keyboard_brightness() -> int:
    return _get(_BRIGHTNESS)


def set_keyboard_brightness(value: int) -> None:
    _set(_BRIGHTNESS, value)


def keyboard_screen_brightness() -> int:
    return _get(_SCREEN_BRIGHTNESS)


def set_keyboard_screen_brightness(value: int) -> None:
    _set(_SCREEN_BRIGHTNESS, value)


# --- Mouse --------------------------------------------------------------------------

_MOUSE_INDEX = 1  # the first device paired to the receiver
_RGB_EFFECTS = 0x8071
_PER_LED = 0x8081
_SW = 0x0B        # marks our own messages, so replies can be told from others'


class _Mouse:
    def __enter__(self):
        self.device = HidDevice(0x046D, 0xC547, 0xFF00, 0x02)
        try:
            # Features have a different number on each model: ask for this one's.
            self.rgb = self.ask(0, 0, _RGB_EFFECTS >> 8, _RGB_EFFECTS & 0xFF)[0]
            if not self.rgb:
                raise HidError("the mouse has no RGB control")
        except Exception:
            self.device.__exit__()
            raise
        return self

    def __exit__(self, *_):
        self.device.__exit__()

    def ask(self, feature: int, function: int, *params: int) -> bytes:
        tag = (function << 4) | _SW
        for _ in range(4):  # a mouse that's dozing can miss the first one
            self.device.write(bytes([0x11, _MOUSE_INDEX, feature, tag, *params]))
            end = time.monotonic() + 1.0
            while time.monotonic() < end:
                reply = self.device.read(300)
                if not reply or reply[1] != _MOUSE_INDEX:
                    continue
                if reply[2] == 0xFF and reply[3] == feature and reply[4] == tag:
                    raise HidError(f"the mouse refused {feature}/{function} (error {reply[5]})")
                if reply[2] == feature and reply[3] == tag:
                    return reply[4:]
        raise HidError("the mouse didn't answer (asleep or switched off?)")

    def software_control(self) -> int:
        return self.ask(self.rgb, 5, 0)[1]

    def set_software_control(self, mode: int, flags: int) -> None:
        self.ask(self.rgb, 5, 1, mode, flags)
        if self.software_control() != mode:
            raise HidError(f"the mouse's lighting control is {self.software_control()}, not {mode}")


_POWER_ON, _POWER_DOWN = 1, 3  # of the lights, not the mouse


def _set_mouse_power(mouse: _Mouse, mode: int) -> None:
    mouse.ask(mouse.rgb, 8, 1, mode, 0)
    now = mouse.ask(mouse.rgb, 8, 0)[1]
    if now != mode:
        raise HidError(f"the mouse's lights are in power mode {now}, not {mode}")


def mouse_lights_off() -> None:
    with _Mouse() as mouse:
        mouse.set_software_control(3, 4)
        # Zone 0, effect 1 (one colour): black, 2 = fixed colour. The closing 1 means "show it,
        # in memory only"; with a 0 the mouse accepts the message and ignores it.
        mouse.ask(mouse.rgb, 1, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 1)
        # Each LED black too (they're drawn over a one-colour effect), then show the frame.
        per_led = mouse.ask(0, 0, _PER_LED >> 8, _PER_LED & 0xFF)[0]
        if per_led:
            mouse.ask(per_led, 6, 0, 0, 0, *range(1, 9))
            mouse.ask(per_led, 7, 0, 0, 0, 0, 0)
        _set_mouse_power(mouse, _POWER_DOWN)


def mouse_lights_on() -> None:
    """Give the lighting back to the mouse."""
    with _Mouse() as mouse:
        if mouse.software_control() == 0:
            return  # it took it back itself (by sleeping), and refuses power changes in that state
        _set_mouse_power(mouse, _POWER_ON)
        mouse.set_software_control(0, 0)


def mouse_lights_are_ours() -> bool:
    with _Mouse() as mouse:
        return mouse.software_control() != 0
