"""Read-only: what the Lian Li prototype sees, and what it would send. Sends no setting (read_only service)."""
import lianli_api as api

service = api.Service()  # read_only
print("L-Connect", api.installed_version())
wireless, lcd, devices = api.find_devices(service)
print("wireless controller:", wireless)
print("LCD controller:     ", lcd)
for mac, d in devices.items():
    print(mac, "kind", d["RecType"][0], "fans", d["FanNum"], "leds", d["LedNum"], "lcd", d["BindLcd"],
          "lcd group", d["LcdGroup"], "speeds", d.get("Speeds"), api.DEFAULTS.get(mac, ("?",))[0])
for on in (False, True):
    print("\nWOULD SEND for", "on:" if on else "off:")
    for name, path, type_, data in api.plan(service, on):
        short = {k: v for k, v in data.items() if k != "Color"}
        print("  ", name, type_, short, f"+{len(data['Color'])} colours" if "Color" in data else "")
