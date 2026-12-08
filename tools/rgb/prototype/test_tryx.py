"""Sandbox test of tryx_adb against a stand-in ADB server. The real server's port is blocked.

The stand-in decides its brightness as the real device does: temporary first, then the app's override,
and a change of the stored setting (which KANALI's switch makes) clears the temporary one.
"""
import socket
import threading

real = socket.create_connection


def guarded(address, *a, **k):
    assert address[1] not in (5037, 4243), "the real ADB server / KANALI must not be reached from this test"
    return real(address, *a, **k)


socket.create_connection = guarded
import tryx_adb as t

t._SECONDS = 0.4
OK = "Result: Parcel(00000000    '....')"
st = {}
ran = []


def reset():
    st.update(props=dict(t.DEVICE), serial=t.SERIAL, override=0.98039216, temporary=None, deaf=False, answer=OK, report=None)
    ran.clear()


def kanali_switch(on):
    st["override"], st["temporary"] = (0.98039216 if on else 0.0), None


def report():
    if st["report"] is not None:
        return st["report"]
    now, reason = (st["temporary"], "temporary") if st["temporary"] is not None else (st["override"], "override")
    return (f"Display Power Controller\n  mScreenBrightnessDefault=1.0\n  mBrightnessReason={reason}\n"
            f"  mAppliedScreenBrightnessOverride=true\nDisplay Power State:\n  mScreenBrightness={now}\n"
            f"  mScreenBrightnessRangeMinimum=0.0\n")


def serve(c):
    with c:
        while True:
            n = c.recv(4)
            if len(n) < 4:
                return
            service = c.recv(int(n, 16)).decode()
            if service.startswith("host:transport:"):
                if service.split(":")[2] != st["serial"]:
                    m = b"device not found"
                    c.sendall(b"FAIL" + f"{len(m):04x}".encode() + m)
                    return
                c.sendall(b"OKAY")
                continue
            command = service.removeprefix("shell:")
            ran.append(command)
            c.sendall(b"OKAY")
            if command in st["props"]:
                c.sendall(st["props"][command].encode() + b"\n")
            elif command == "dumpsys display":
                c.sendall(report().encode())
            elif command.startswith("service call display 27 f "):
                if st["answer"] == OK and not st["deaf"]:
                    value = float(command.split()[-1])
                    st["temporary"] = value if 0 <= value <= 1 else None
                c.sendall(st["answer"].encode() + b"\n")
            else:
                raise AssertionError(command)
            return


srv = socket.socket()
srv.bind(("127.0.0.1", 0))
srv.listen()


def loop():
    while True:
        try:
            c, _ = srv.accept()
        except OSError:
            return
        threading.Thread(target=serve, args=(c,), daemon=True).start()


threading.Thread(target=loop, daemon=True).start()
s = t.Screen(srv.getsockname()[1])
n = 0


def check(name, ok):
    global n
    print("ok  " if ok else "FAIL", name)
    assert ok, (name, st, ran)
    n += 1


def refuses(name, fn, text, wrote=False):
    ran.clear()
    try:
        fn()
    except t.TryxError as e:
        check(f"{name}: {e}", text in str(e) and wrote == any("service call" in r for r in ran))
    else:
        check(name, False)


reset()
check("reads lit", s.look() == (0.98039216, "override") and not s.is_dark())
s.turn_off()
check("off beats the app's own brightness", s.is_dark() and st["temporary"] == 0 and st["override"] > 0)
s.turn_off()
check("off again", s.is_dark())
s.turn_on()
check("on goes back to the app's brightness", s.look() == (0.98039216, "override"))
s.turn_on()
check("on again", not s.is_dark())
check("nothing else was run", {r for r in ran} <= t._COMMANDS)

s.turn_off()
kanali_switch(False)
kanali_switch(True)
check("KANALI's own switch takes over from an off", not s.is_dark())
s.turn_off()
kanali_switch(False)
s.turn_on()
check("on, with KANALI's switch off, leaves it to KANALI without an error", s.is_dark())

for command in ("reboot", "settings put system screen_brightness 0", "service call display 27 f 1", "input keyevent 26",
                "service call display 26 f 0", "getprop"):
    reset()
    refuses(f"{command!r} is never sent", lambda: s._run(command), "not an allowed command")
    check("   (nothing reached the device)", not ran)
for prop, value in (("getprop ro.product.model", "Pixel 9"), ("getprop ro.build.version.release", "12"),
                    ("getprop ro.build.display.id", "V1.0.4"), ("getprop ro.build.display.id", "")):
    reset()
    st["props"][prop] = value
    refuses("another device or build (off)", s.turn_off, "unexpected device")
    refuses("another device or build (on)", s.turn_on, "unexpected device")
for text in ("", "mScreenBrightness=0.5", "mBrightnessReason=override", "mBrightnessReason=override\nmScreenBrightness=NaN",
             "mBrightnessReason=override\nmScreenBrightness=7.0", "mBrightnessReason=a\nmScreenBrightness=0.5\nmScreenBrightness=0.5"):
    reset()
    st["report"] = text
    refuses(f"an unreadable report {text[:30]!r}", s.turn_off, "wasn't as expected")
reset()
st["serial"] = "OTHER"
refuses("not plugged in", s.turn_off, "can't be reached")
reset()
st["deaf"] = True
refuses("accepted but no effect is an error", s.turn_off, "didn't go dark", wrote=True)
reset()
st["temporary"], st["deaf"] = 0.0, True
refuses("the same for on", s.turn_on, "held dark", wrote=True)
for answer in ("Result: Parcel(Error: 0xffffffffffffffb6 \"Unknown transaction\")", "Result: Parcel(ffffffff 0000003b)",
               "service: Service display does not exist", ""):
    reset()
    st["answer"] = answer
    refuses("a refusal is an error", s.turn_off, "refused", wrote=True)
srv.close()
refuses("no server", s.turn_off, "KANALI")
print(f"\n{n} checks passed")
