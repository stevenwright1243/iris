# 13: Starting at sign-in

**What to build:** the PC app starts by itself, hidden in the tray, when the user signs in to Windows, so the phone app works without the user doing anything at the PC. They can turn it off in the settings window. Opening Iris a second time brings up the settings window instead of a second copy. Parent spec: [spec.md](../spec.md) (starting at sign-in).

**Blocked by:** 11 (Tray, settings window, and picking the phone).

**Status:** ready-for-agent

- [ ] The installed (Squirrel) build registers itself as a login item pointing at Squirrel's stub launcher, with a `--hidden` flag that skips opening the settings window. (Since 2026-12-05 every start is in the tray with no window, unless no phone is let in yet, so the flag may not be needed: `pc/src/main.ts`.)
- [ ] A development copy (`npm start`) never registers a login item.
- [ ] The settings window has an on/off switch for starting at sign-in, saved in settings and applied to the login item.
- [ ] A single-instance lock makes a second launch open the existing copy's settings window and exit, so two copies never fight over the port.
- [ ] Tried for real: install the build, sign out and in, and the tray icon appears with no window and the phone app connects; turn the switch off and it doesn't start at the next sign-in.
