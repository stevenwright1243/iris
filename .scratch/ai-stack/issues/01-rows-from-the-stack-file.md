# 01: Rows from the stack file

**What to build:** the PC app reads `C:\AI\ai-stack\stack.json` and turns each engine and each front end with a `start` (not `planned`) into an app shortcut in the phone's grid, beside the hand-written ones. Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (waits on the user's go-ahead)

**Blocked by:** none

- [ ] The stack file's path is a setting (`stackFile`), defaulting to `C:\AI\ai-stack\stack.json`; the file is read at start and again when it changes on disk (the way `settings.json` is watched).
- [ ] Each entry becomes an app shortcut: `open` = its `start` run in its `folder`; `close` = its `stop`, or without one the Stop sequence on what `running.processes` finds; running = processes under `running.processes` (the running rules projects and shortcuts already use).
- [ ] An entry whose id matches a hand-written shortcut replaces it; then remove the hand-written `basalt` and `comfyui` from the real and the trial `settings.json` (ask the user before touching the real one).
- [ ] A missing or broken stack file costs only its rows: the hand-written shortcuts still work and the reason is logged, the way a broken shortcut is.
- [ ] Ask the user first: icons from an optional `icon` in stack.json, or from `settings.json` keyed by id. Recommend stack.json (one place, other front ends can use it).
- [ ] Tests with a stack file in the test's temporary folder (never the real one); a stack example in `contract/` only if the phone has to see something new.
