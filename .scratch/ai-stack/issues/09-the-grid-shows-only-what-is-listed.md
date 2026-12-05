# 09: The grid shows only what the list names, and the AI row's changes

**What to build:** the user's asks on seeing phone app 0.58.2 (2026-12-05): the shortcut grid had grown a button for every engine and app of the stack file by itself (ticket 01: "each entry becomes an app shortcut"), SillyTavern's among them, unasked; "It's supposed to be explicitly assigned". And for the AI row: no Stop AI button in it, its first line never cut short, and the row above T3 Code's. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05, phone app 0.59.0), not tried on the phone

**Blocked by:** none

- [x] The grid shows only what the settings' shortcut list names (`pc/src/settings.ts`, `pc/src/stack-file.ts`): an entry is a whole shortcut, or `{ "stack": "<id>" }`, a place for that engine or app of the stack file, which says the rest. Nothing from the stack file appears by itself, and a stack entry no longer takes the place of a hand-written shortcut with its id (ticket 01's rule, undone). A place naming an entry the stack file hasn't shows nothing and is listed with the entries that can't be used.
- [x] The engines stay engines whether named or not: Stop AI stops them and the AI row shows them.
- [x] The user's own list (their `settings.json`, and `tools/shortcuts/shortcuts.json`) names ComfyUI, Basalt, llama.cpp CPU and T3 Code, as the grid had them; SillyTavern isn't named, so its button is gone.
- [x] The AI row (`AiBanner.kt`): no Stop AI button (the grid's is the one), so the full state's `resources` no longer carries the Stop AI shortcut's id (contract `full-state-resources.json`, `contract.ts`, `Contract.kt`, README).
- [x] Its line of what's in use is drawn in the biggest font at which its widest form fits in one line ("GPU 888/888 GB · RAM 888/888 GB · CPU 88%": three digits of memory, two of the processor), so it's never cut short and doesn't change size with the numbers (`BannerLine.widest`, `BannerRow.kt`).
- [x] The AI row is the first row of the main screen, above T3 Code's (`ProjectsScreen.kt`).
- [x] Tests: `pc/src/server-stack.test.ts` (nothing unnamed is shown; each named entry at its place; a name the stack file can't serve), `user-shortcuts.test.ts`, the phone's `ProjectsViewModelTest` (the widest form).
