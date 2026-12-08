"""PROTOTYPE: the Lian Li wireless lights, switched by asking L-Connect's own service.

L-Connect's window doesn't talk to the USB transmitter: it sends small web requests to its
background service (LConnectService) on this PC only, port 11021, and the service does the rest.
This sends the same two requests the window sends when you press Apply and when you drag the
LCD brightness slider. Read from L-Connect 2.1.11's code (a decompiled copy), November 2026.

Safety, in order:
  1. Only the requests in ALLOWED can be sent. The service also takes firmware upgrades, unbinding,
     channel changes, fan speeds and restarts: nothing here can produce those.
  2. Every body is checked: only the window's own 0/25/50/75/100% steps, only devices the service
     itself lists as bound, only the request that fits that kind of device.
  3. Each device's effect, colours, speed and direction are copied from L-Connect's own saved
     settings, so only the brightness differs from the last Apply. Those files are only read.
  4. If L-Connect isn't the version this was read from, it stops rather than guess.
"""

import base64
import gzip
import http.client
import json
import os
import urllib.parse
from pathlib import Path

PORT = 11021
EXPECTED_VERSION = "2.1.11"
SETTINGS = Path(os.environ.get("LIANLI_SETTINGS_DIR", r"C:\ProgramData\Lian-Li\L-Connect 3\device"))
LCONNECT_EXE = r"C:\Program Files\Lian-Li\L-Connect 3\L-Connect 3.exe"

ALLOWED = {  # (action, type): whether it only reads
    ("SyncControllerList", None): True,
    ("Device", "WirelessDeviceStatus"): True,
    ("Device", "FanLightingSetting"): False,
    ("Device", "StrLightingSetting"): False,
    ("Device", "SetBrightness"): False,  # LCD screens
}
LIGHT_STEPS = {0: 0, 25: 64, 50: 128, 75: 192, 100: 255}  # % -> L-Connect's RFBrightnessType
TLV2_LCD_CONTROLLER = 16982016  # ControllerTypeID.TLV2LCD
STRIMER, TL_FAN = 1, 28         # DevTypes
BOUND = 1                       # BindStatusType.BindLink

# What "on" goes back to: the same defaults as lconnect.py.
DEFAULTS = {  # MAC: name, lighting %, LCD % (None = no LCD)
    "d2:19:eb:72:ab:e1": ("#2 TL W_LCDG2", 50, 75),
    "90:dd:ec:72:ab:3c": ("#3 TL W_LCDG3", 50, 50),
    "ef:d9:7e:72:ab:3c": ("#4 TL W_G4", 50, None),
    "e2:5b:7d:72:ab:3c": ("#5 StrimerW_1", 50, None),
}


class LianLiError(RuntimeError):
    pass


class Service:
    """The only way to the service. `port` can point at a stand-in."""

    def __init__(self, port: int = PORT, read_only: bool = True):
        self.port, self.read_only = port, read_only

    def ask(self, action: str, type_: str | None = None, device_path: str | None = None, data=None):
        if (action, type_) not in ALLOWED:
            raise LianLiError(f"not an allowed request: {action}/{type_}")
        if self.read_only and not ALLOWED[action, type_]:
            raise LianLiError(f"read-only: {action}/{type_} not sent")
        query = {"action": action}
        if device_path is not None:
            query["devicePath"] = base64.b64encode(device_path.encode()).decode()
            query["type"] = type_
        body = b"" if data is None else json.dumps(data).encode()
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            connection.request("POST", "/?" + urllib.parse.urlencode(query), body,
                               {"Content-Type": "application/json;charset=UTF-8"})
            response = connection.getresponse()
            text = response.read().decode("utf-8-sig")
        except OSError as e:
            raise LianLiError(f"L-Connect's service didn't answer ({e})") from e
        finally:
            connection.close()
        if response.status != 200:
            raise LianLiError(f"L-Connect's service answered {response.status}")
        return json.loads(text) if text else None


def installed_version(path: str = LCONNECT_EXE) -> str:
    import ctypes
    import ctypes.wintypes as wt
    version = ctypes.windll.version
    size = version.GetFileVersionInfoSizeW(path, None)
    data = ctypes.create_string_buffer(size)
    if not size or not version.GetFileVersionInfoW(path, 0, size, data):
        raise LianLiError("L-Connect's version could not be read")
    found, length = ctypes.c_void_p(), wt.UINT()
    version.VerQueryValueW(data, "\\", ctypes.byref(found), ctypes.byref(length))
    ms, ls = (ctypes.c_uint32 * 4).from_address(found.value)[2:4]
    return f"{ms >> 16}.{ms & 0xFFFF}.{ls >> 16}"


def saved_settings() -> dict:
    """L-Connect's saved settings per device: {"Fan": {mac: ...}, "Strimer": {mac: ...}}."""
    found = {}
    for path in SETTINGS.glob("*/*.0"):
        setting = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8-sig"))
        if setting.get("DeviceID") == "LWireless-UnBindDevice-Setting" and setting.get("Type") in ("Fan", "Strimer"):
            found[setting["Type"]] = setting["Data"]
    if set(found) != {"Fan", "Strimer"}:
        raise LianLiError("L-Connect's saved device settings were not found")
    return found


def find_devices(service: Service) -> tuple[str, str, dict]:
    """The wireless controller's address, the LCD controller's address, and the bound devices by MAC."""
    controllers = service.ask("SyncControllerList")
    if not controllers:
        raise LianLiError("L-Connect's service has no devices yet (still starting?)")
    lcd = [path for path, kind in controllers.items() if kind == TLV2_LCD_CONTROLLER]
    wireless, devices = None, None
    for path, kind in controllers.items():
        if path in lcd:
            continue
        answer = service.ask("Device", "WirelessDeviceStatus", path)
        if isinstance(answer, list) and answer and all(isinstance(d, dict) and "MacStr" in d for d in answer):
            wireless, devices = path, {d["MacStr"]: d for d in answer if d.get("BindStatus") == BOUND}
            break
    if not wireless or not lcd:
        raise LianLiError("L-Connect's service doesn't list the wireless controller or the LCD fans")
    return wireless, lcd[0], devices


def lighting_request(mac: str, device: dict, saved: dict, percent: int) -> tuple[str, dict]:
    """The request L-Connect's window would send for this device, at this brightness."""
    kind = device["RecType"][0]
    if kind == TL_FAN:
        own = saved["Fan"][mac]
        config = dict(own["LightingSetting"][{3: "DOWM", 4: "UP", 5: "TLAll"}[own["Scope"]]])
        type_, scopes = "FanLightingSetting", (5,)  # only "all" is in use; UP/DOWN pairs need two requests
    elif kind == STRIMER:
        if saved["Strimer"][mac]["IsSeparate"]:
            raise LianLiError(f"{mac}: the Strimer's strips are set separately, which this doesn't do")
        config = dict(saved["Strimer"][mac]["AllLightingConfig"])
        type_, scopes = "StrLightingSetting", (2,)
    else:
        raise LianLiError(f"{mac}: an unexpected kind of device ({kind})")
    if config["MacStr"] != mac or config["Scope"] not in scopes or config["LedNum"] != device["LedNum"]:
        raise LianLiError(f"{mac}: L-Connect's saved settings don't match the device")
    if not isinstance(config["Color"], list):
        raise LianLiError(f"{mac}: no colour list in L-Connect's saved settings")
    if kind == TL_FAN and config["FanCount"] != device["FanNum"]:
        raise LianLiError(f"{mac}: a different number of fans than L-Connect saved")
    config["Brightness"] = LIGHT_STEPS[percent]
    return type_, config


def plan(service: Service, lights_on: bool) -> list[tuple]:
    """Everything that would be sent, checked, before any of it is."""
    if (version := installed_version()) != EXPECTED_VERSION:
        raise LianLiError(f"L-Connect is {version}; this was made for {EXPECTED_VERSION}")
    saved = saved_settings()
    wireless, lcd, devices = find_devices(service)
    missing = [DEFAULTS[mac][0] for mac in DEFAULTS if mac not in devices]
    if missing:
        raise LianLiError(f"not connected: {', '.join(missing)}")
    requests = []
    for mac, (name, light, screen) in DEFAULTS.items():
        type_, config = lighting_request(mac, devices[mac], saved, light if lights_on else 0)
        requests.append((name, wireless, type_, config))
        if screen is not None:
            if not any(devices[mac]["BindLcd"]):
                raise LianLiError(f"{name} has no LCD according to the service")
            requests.append((name, lcd, "SetBrightness", {
                "LcdIndex": devices[mac]["LcdGroup"], "Position": [], "Data": screen if lights_on else 0}))
    return requests


def apply(lights_on: bool, service: Service) -> None:
    for name, path, type_, data in plan(service, lights_on):
        answer = service.ask("Device", type_, path, data)
        if answer is not True and not (type_ == "StrLightingSetting" and answer is None):
            raise LianLiError(f"{name}: the service answered {answer!r} to {type_}")
