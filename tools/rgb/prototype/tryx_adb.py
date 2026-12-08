"""The TRYX Panorama SE's screen, dark or lit, through the ADB server KANALI keeps running.

The screen is an Android 11 device. The app on it (its "home screen", which KANALI talks to) sets its
own window's brightness, and that beats Android's stored brightness setting: writing the setting does
nothing you can see. Android's *temporary* brightness (what dragging a brightness slider uses) is applied
after the app's and replaces it, so that's what this sets, and clears again. Read from this device's own
Android code and tried on it, 25 Nov 2026.

Safety:
  - Only the commands built here can be run. The one that changes anything sets the temporary brightness
    to 0 or clears it. It's kept in memory only: KANALI's own switch, or a restart, clears it too. Nothing
    stored, installed, rebooted, flashed or put to sleep (the cooler's pump is run by this same device).
  - Its number (27) belongs to exactly this Android build, so anything else is refused.
  - adb.exe is never started: another version of it would stop KANALI's server. This talks to KANALI's
    server over its socket, and if it isn't running, it stops.
  - KANALI's serial port (COM3) and its "quit" port (4243, which closes KANALI) are never touched.
  - Success means the brightness Android says it is really applying, not a setting reading back.
"""
import re
import socket
import time

SERIAL = "BYZLTRYX024700"
DEVICE = {"getprop ro.product.model": "cm01_se", "getprop ro.build.version.release": "11",
          "getprop ro.build.display.id": "V1.0.3"}
_LOOK = "dumpsys display"
# IDisplayManager.setTemporaryBrightness(float). -1 isn't a valid brightness, so it means "none".
_OFF, _CLEAR = "service call display 27 f 0", "service call display 27 f -1"
_COMMANDS = {*DEVICE, _LOOK, _OFF, _CLEAR}
_SECONDS = 4  # to wait for a change


class TryxError(RuntimeError):
    pass


class Screen:
    """`port` can point at a stand-in server."""

    def __init__(self, port: int = 5037):
        self.port = port

    def _run(self, command: str) -> str:
        if command not in _COMMANDS:
            raise TryxError(f"not an allowed command: {command}")
        try:
            with socket.create_connection(("127.0.0.1", self.port), timeout=8) as s:
                for service in (f"host:transport:{SERIAL}", f"shell:{command}"):
                    s.sendall(f"{len(service):04x}{service}".encode())
                    status = self._read(s, 4)
                    if status != b"OKAY":
                        why = self._read(s, int(self._read(s, 4), 16)).decode(errors="replace")
                        raise TryxError(f"the TRYX screen can't be reached: {why}")
                data = b""
                while part := s.recv(65536):
                    data += part
                return data.decode(errors="replace").strip()
        except (OSError, ValueError) as e:
            raise TryxError(f"KANALI's ADB server didn't answer (is KANALI running?): {e}") from e

    @staticmethod
    def _read(s: socket.socket, n: int) -> bytes:
        data = b""
        while len(data) < n:
            part = s.recv(n - len(data))
            if not part:
                raise OSError("connection closed")
            data += part
        return data

    def look(self) -> tuple[float, str]:
        """The brightness being applied now (0.0 to 1.0), and why: "temporary" is ours, "override" the app's."""
        text = self._run(_LOOK)
        applied = re.findall(r"^\s*mScreenBrightness=([\d.]+)\s*$", text, re.M)
        reason = re.findall(r"^\s*mBrightnessReason=(\w+)", text, re.M)
        if len(applied) != 1 or len(reason) != 1 or not 0 <= float(applied[0]) <= 1:
            raise TryxError("Android's brightness report wasn't as expected")
        return float(applied[0]), reason[0]

    def is_dark(self) -> bool:
        return self.look()[0] == 0

    def turn_off(self) -> None:
        self._change(_OFF, lambda now, reason: now == 0, "go dark")

    def turn_on(self) -> None:
        """Back to whatever the app on it wants (which is dark, if KANALI's own switch is off)."""
        self._change(_CLEAR, lambda now, reason: reason != "temporary", "stop being held dark")

    def _change(self, command: str, done, what: str) -> None:
        for read, expected in DEVICE.items():
            if (found := self._run(read)) != expected:
                raise TryxError(f"unexpected device: {read.split()[1]} is {found!r}, not {expected!r}")
        self.look()  # must be readable before anything is changed
        answer = self._run(command)
        if not re.fullmatch(r"Result: Parcel\(00000000\s+'\.{4}'\)", answer):  # 0 = no error
            raise TryxError(f"the screen refused: {answer[:200]}")
        end = time.monotonic() + _SECONDS
        while not done(*(now := self.look())):
            if time.monotonic() > end:
                raise TryxError(f"the screen didn't {what}: brightness {now[0]:.2f}, reason {now[1]}")
            time.sleep(0.1)
