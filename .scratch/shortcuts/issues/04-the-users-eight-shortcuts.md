# 04: The user's eight shortcuts, and trying them

**What to build:** the Dump VRAM script; the eight shortcuts of the spec written into the PC app's settings; a phone build to try. Parent spec: [spec.md](../spec.md).

**Blocked by:** 01, 02, 03.

**Status:** built, waiting on the user's trial (2026-12-03)

## Built (2026-12-03)

- `tools/shortcuts/shortcuts.json`: the eight, as they go into `settings.json`'s `shortcuts`. Basalt opens with `start-basalt.ps1` (not `open-basalt.ps1`, which also opens a browser on the PC) and closes with `stop-basalt.ps1`. T3 Code and Claude open through `start`, so their windows show (a hidden `cmd.exe` would hide a program it runs directly).
- `tools/shortcuts/dump-vram.ps1`: ComfyUI's `POST /free` (unload models, free memory), then `stop-basalt.ps1` if Basalt runs; says how much VRAM was freed. Not run before the trial: it would have closed the user's running Basalt.
- `tools/shortcuts/icons/`: Claude's icon (its Store folder can't be listed, and its path changes with each version) and ComfyUI's (the portable one has no program icon; this is its web page's favicon, upscaled).
- Checked read-only on the PC (Iris core on a temporary folder, no taps): all eight read, every icon made, and the states matched the PC (Autopilot, RGB and the LG off; Basalt, T3, Claude and ComfyUI running). The LG check takes about 0.1 s.
- `phone-trial.ps1 start` takes `-Shortcuts <file>`. For this trial the shortcuts were added by hand to the running trial's scratch settings (the user's Notes site / Game server / SillyTavern trial), and its PC app restarted.
