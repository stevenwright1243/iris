"""Careful real run: python lianli_try.py off|on [name part, e.g. "#4"]. Prints health before and after."""
import hashlib
import sys
import time
from pathlib import Path

import lianli_api as api

ROOT = Path(r"C:\ProgramData\Lian-Li\L-Connect 3")
WATCHED = ["slv3/config/*", "device/*/*", "profile/*/*", "profile/*", "settings/*"]


def files():
    return {str(p.relative_to(ROOT)): hashlib.md5(p.read_bytes()).hexdigest()
            for w in WATCHED for p in ROOT.glob(w) if p.is_file()}


def health(service):
    _, _, devices = api.find_devices(service)
    return {api.DEFAULTS.get(m, (m,))[0]: (d["BindStatus"], d["FanNum"], d["BindLcd"], d["LcdGroup"], d["IsReverse"], d["channel"])
            for m, d in devices.items()}, {api.DEFAULTS.get(m, (m,))[0]: d["Speeds"] for m, d in devices.items()}


on = {"on": True, "off": False}[sys.argv[1]]
only = sys.argv[2] if len(sys.argv) > 2 else ""
service = api.Service(read_only=False)
before, speeds = health(service)
old = files()
print("speeds before:", speeds)
todo = [r for r in api.plan(service, on) if only in r[0]]
t = time.monotonic()
for name, path, type_, data in todo:
    print("sent", name, type_, "->", service.ask("Device", type_, path, data))
print(f"{len(todo)} requests in {time.monotonic() - t:.2f}s")
for wait in (3, 8):
    time.sleep(wait)
    after, speeds = health(service)
    print("speeds now:", speeds)
    print("bindings, LCDs, channel unchanged:", after == before)
new = files()
print("files changed:", sorted(k for k in new if new[k] != old.get(k)), "gone:", sorted(set(old) - set(new)))
