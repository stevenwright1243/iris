"""Sandbox test of lianli_api: a stand-in service on its own port and a copy of the saved settings.

Nothing here can reach the real service: the stand-in's port is passed in, and the real port is blocked.
Run:  python test_lianli.py <folder to leave the requests in, for the .NET check>
"""
import base64
import json
import os
import socket
import sys
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).parent
os.environ["LIANLI_SETTINGS_DIR"] = str(HERE.parent / "backups" / "2026-11-25" / "lconnect" / "device")

real_connect = socket.create_connection


def guarded(address, *a, **k):
    assert address[1] != 11021, "the real service must not be reached from this test"
    return real_connect(address, *a, **k)


socket.create_connection = guarded

import lianli_api as api

WIRELESS, LCD = r"usb\\vid_0416&pid_8040\\x", r"usb\\vid_1cbe&pid_0006\\y"
got = []


def device(mac, kind, fans, leds, lcds, group, bind=1):
    return {"MacStr": mac, "RecType": [kind, 0, 0, 0], "FanNum": fans, "LedNum": leds, "BindStatus": bind,
            "BindLcd": [i < lcds for i in range(4)], "LcdGroup": group, "Speeds": [1300, 0, 0, 0]}


def normal():
    return [device("d2:19:eb:72:ab:e1", 28, 1, 26, 1, 2), device("90:dd:ec:72:ab:3c", 28, 3, 78, 3, 3),
            device("ef:d9:7e:72:ab:3c", 28, 3, 78, 0, 4), device("e2:5b:7d:72:ab:3c", 1, 0, 132, 0, 5)]


state = {"devices": normal(), "controllers": {WIRELESS: 1, LCD: api.TLV2_LCD_CONTROLLER}, "answer": True, "status": 200}


class StandIn(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(self.path).query))
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        path = base64.b64decode(q["devicePath"]).decode() if "devicePath" in q else None
        got.append((q["action"], q.get("type"), path, json.loads(body) if body else None))
        if q["action"] == "SyncControllerList":
            out = state["controllers"]
        elif q.get("type") == "WirelessDeviceStatus":
            out = state["devices"] if path == WIRELESS else None
        elif q.get("type") == "StrLightingSetting":
            out = None  # what the real one answers
        else:
            out = state["answer"]
        data = b"" if out is None else json.dumps(out).encode()
        self.send_response(state["status"])
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


server = HTTPServer(("127.0.0.1", 0), StandIn)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = server.server_port
passed = 0


def check(name, ok):
    global passed
    print("ok  " if ok else "FAIL", name)
    assert ok, name
    passed += 1


def refuses(name, fn, text):
    before = [g for g in got if g[1] in ("FanLightingSetting", "StrLightingSetting", "SetBrightness")]
    try:
        fn()
    except api.LianLiError as e:
        after = [g for g in got if g[1] in ("FanLightingSetting", "StrLightingSetting", "SetBrightness")]
        check(f"{name}: refused, nothing sent ({e})", text in str(e) and before == after)
    else:
        check(name, False)


writer = api.Service(port, read_only=False)
for bad in ["BindDevice", "UnBindDevice", "ChangeChannel", "LockBoundDevices", "SetFanSpeed", "ResetDevice", "RestartLCD",
            "SortGroupIndex", "SaveEffectConfig", "SetAllFanLightEffect", "SetPicture", "DeleteFile", "FanGroupStatus"]:
    n = len(got)
    try:
        writer.ask("Device", bad, WIRELESS)
        check(bad, False)
    except api.LianLiError:
        check(f"{bad} cannot be sent", len(got) == n)
for action in ["LWireless", "SetMotherboardRPMSync", "SetMotherboardARGBSync", "TLLCD"]:
    n = len(got)
    try:
        writer.ask(action)
        check(action, False)
    except api.LianLiError:
        check(f"action {action} cannot be sent", len(got) == n)
refuses("read-only service", lambda: api.Service(port).ask("Device", "SetBrightness", LCD, {}), "read-only")

out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
for on in (False, True):
    got.clear()
    api.apply(on, writer)
    sent = [g for g in got if g[1] not in (None, "WirelessDeviceStatus")]
    check(f"{'on' if on else 'off'}: 4 lighting + 2 LCD requests", [g[1] for g in sent] == [
        "FanLightingSetting", "SetBrightness", "FanLightingSetting", "SetBrightness", "FanLightingSetting", "StrLightingSetting"])
    check("  brightness steps", [g[3].get("Brightness", g[3].get("Data")) for g in sent] ==
          ([128, 75, 128, 50, 128, 128] if on else [0] * 6))
    check("  right controllers", all((g[2] == LCD) == (g[1] == "SetBrightness") for g in sent))
    if out:
        for i, g in enumerate(sent):
            (out / f"{'on' if on else 'off'}-{i}-{g[1]}.json").write_text(json.dumps(g[3]), encoding="utf-8")

saved = api.saved_settings()
for mac in ("d2:19:eb:72:ab:e1", "90:dd:ec:72:ab:3c", "ef:d9:7e:72:ab:3c"):
    _, c = api.lighting_request(mac, next(d for d in normal() if d["MacStr"] == mac), saved, 50)
    own = saved["Fan"][mac]["LightingSetting"]["TLAll"]
    check(f"{mac}: only brightness differs from L-Connect's own", {k for k in c if c[k] != own[k]} <= {"Brightness"} and c.keys() == own.keys())

state["devices"] = normal()[:3]
refuses("a device missing", lambda: api.apply(False, writer), "not connected")
state["devices"] = normal()
state["devices"][0]["BindStatus"] = 4
refuses("a device down", lambda: api.apply(False, writer), "not connected")
state["devices"] = normal()
state["devices"][1]["FanNum"] = 2
refuses("a fan fewer", lambda: api.apply(False, writer), "different number of fans")
state["devices"] = normal()
state["devices"][2]["RecType"][0] = 10  # a pump
refuses("a pump in a fan's place", lambda: api.apply(False, writer), "unexpected kind")
state["devices"] = normal()
state["devices"][3]["LedNum"] = 100
refuses("a different Strimer", lambda: api.apply(False, writer), "don't match")
state["devices"], state["controllers"] = normal(), {}
refuses("service still starting", lambda: api.apply(False, writer), "no devices yet")
state["controllers"] = {WIRELESS: 1, LCD: api.TLV2_LCD_CONTROLLER}
real_version, api.installed_version = api.installed_version, lambda: "2.2.0"
refuses("L-Connect updated", lambda: api.apply(False, writer), "this was made for")
api.installed_version = real_version
state["status"] = 500
refuses("service error", lambda: api.apply(False, writer), "answered 500")
state["status"], state["answer"] = 200, False
try:
    api.apply(False, writer)
    check("a False answer is an error", False)
except api.LianLiError as e:
    check(f"a False answer is an error ({e})", True)
server.shutdown()
try:
    server.server_close()
    api.apply(False, writer)
    check("no service", False)
except api.LianLiError as e:
    check("no service: a clear error", "didn't answer" in str(e))
print(f"\n{passed} checks passed")
