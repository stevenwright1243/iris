# 01: The everyday PC app on the real data folder

**What to build:** move the user's live Iris data from the trial's scratch folder to `Documents\Apps\Iris`, and run their everyday PC app on it. Parent spec: [spec.md](../spec.md).

**Status:** built and moved (2026-12-05); starting at sign-in not tried yet (it needs a sign-out)

**Blocked by:** none

- [x] How it runs (the user's choice, 2026-12-05): from this checkout (`npm start`'s Electron, so the same program Windows Firewall already allows), started by `tools/iris-app.ps1`, until Milestone 1's ticket 13 brings an installed build. Editing the code doesn't restart it (Forge's `hotRestart` is off): `iris-app.ps1 restart` does.
- [x] `tools/iris-app.ps1`: `start` (hidden; `-NoWait` for sign-in), `restart`, `stop` (each ends only the PC app's own processes, leaving the projects), `status`, `startup-on` / `startup-off` (a shortcut in the user's Startup folder). It never writes in the data folder: its log and its record of what it started are in `%LOCALAPPDATA%\Iris`. What it shares with `phone-trial.ps1` is in `tools/pc-app-common.ps1`.
- [x] Moved (with the user's go-ahead): the trial's PC app ended, `settings.json` copied (the same bytes) into `Documents\Apps\Iris`, the everyday app started on it and seen listening with the phone connected, and `startup-on` run. The trial's folder is left as a spare copy, its `logs\` with it; `tools/phone-trial.current` is gone.
- [x] `phone-trial.ps1 start` refuses while the everyday app holds the port, and says what to do.
- [x] CLAUDE.md's Data line and docs/agents/phone-trial.md (the everyday app is the usual way to try a change; a scratch trial needs it stopped, with the user's go-ahead).
- [ ] Seen by the user on the phone: the grid, the projects and the thread watch as before.
- [ ] Seen after a sign-out or restart of the PC: Iris in the tray by itself, the phone connecting.
