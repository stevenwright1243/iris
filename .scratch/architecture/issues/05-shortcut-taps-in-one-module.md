# 05: What a shortcut tap does, in one module

**What to build:** on the phone, four places know a shortcut: `ProjectsViewModel` (the grid's taps, pending, "close?", "ask first?"), `PageShortcut` (the zoom pad's Voice switch, with its own tap path and pending rule), `ShortcutGrid`'s drawing code (a tile's word from 9 strings, its badge; no test reaches it) and `WarningAlerts`. One module turns the full state's shortcuts into tiles and decides every tap. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 04

- [ ] First, tests of what a tile says today: its word and badge for each kind and state (the user's choice: pin it before moving it).
- [ ] The shortcuts module: tiles ready to draw (word and badge as string resources, whether it can be tapped), tap, pending until the change shows, "close?" and "ask first?", messages.
- [ ] `ProjectsViewModel` and `PageShortcut` use it; the grid's drawing code only draws.
- [ ] Nothing looks or behaves differently; `ProjectsViewModelTest` and `PageShortcutTest` pass with their expectations unchanged (moved where the code moved).
- [ ] No APK yet: one after ticket 06.
