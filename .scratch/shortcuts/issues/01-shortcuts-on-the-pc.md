# 01: Shortcuts in the PC app

**What to build:** Iris core reads the shortcuts from `settings.json`, works out each one's state, sends them in the full state, and carries out the phone's taps. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-03), waiting on the user's trial with phone app 0.10.0

- [x] Shortcuts read from `settings.json` (`shortcuts` list): a broken entry costs only itself and is logged.
- [x] Each shortcut's state in the full state: `on`, `off`, `busy`, or `unknown` (a check that couldn't run), with the last tap's outcome when worth saying.
- [x] The `shortcut` command (`do`: on, off, open, close, run) carries out a tap; busy ones refuse with `shortcutBusy`, unknown ones with `unknownShortcut`.
- [x] Contract examples, README, both sides' types.
- [x] Server tests with the fake Windows port.
