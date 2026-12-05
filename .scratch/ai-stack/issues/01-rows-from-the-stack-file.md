# 01: Rows from the stack file

**What to build:** the PC app reads `C:\AI\ai-stack\stack.json` and turns each engine and each front end with a `start` (not `planned`) into an app shortcut in the phone's grid, beside the hand-written ones. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05)

**Blocked by:** none

- [x] The stack file's path is given to Iris core by `main.ts` (`stackFile`, `C:\AI\ai-stack\stack.json`); the tests give one in their own folder. Read at start and again when it changes on disk (its folder watched, as the settings' is); a file caught mid-write keeps the last read. A setting for the path waits until there's a second place for it (the AI box).
- [x] Each entry becomes an app shortcut (`pc/src/ai-stack.ts`): `open` = its `start` run in its `folder`; `close` = its `stop`, or without one the Stop sequence on what `running.processes` finds; running = processes under `running.processes`.
- [x] An entry whose id matches a hand-written shortcut takes its place; the others go after the hand-written ones. The hand-written Basalt, ComfyUI and T3 Code are gone from `tools/shortcuts/shortcuts.json` (T3 Code's id there was `t3`, the stack's `t3-code`).
- [x] A missing stack file gives no rows; an entry that can't be used is logged (`<stack file>: entry "<id>" can't be used: ...`) and costs only itself.
- [x] Icons: an optional `icon` in stack.json (the user's choice, 2026-12-05), a full path or one relative to the stack file (`icons/`).
- [x] Tests: `pc/src/server-stack.test.ts`, with a stack file in the test's temporary folder.
