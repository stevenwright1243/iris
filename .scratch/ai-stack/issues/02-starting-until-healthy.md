# 02: Starting until the health check answers

**What to build:** a stack row shows Starting while its processes run but its `health.url` doesn't answer yet, and Running once it does. llama.cpp CPU takes about 15 s to load, ComfyUI about a minute, so before this the phone said Running before either could take a request. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05, phone app 0.57.0), not tried on the phone

**Blocked by:** 01

- [x] A new shortcut state, `starting` (contract, `full-state-starting.json`): an app running whose `health` address (from the stack file) hasn't answered since it was last seen running. The phone shows the progress ring and "Starting"; a tap closes it, asking first, as for one running.
- [x] The health address is asked only for starting apps, as often as the process list is read (2 s), with a 2 s timeout; once it answers, it isn't asked again until the app has stopped.
- [ ] Not built: running but not answering for a long time (say 5 minutes) showing as Running with a warning. Left until an engine is seen stuck that way.
- [x] Tests with a fake health server (`fakeEngine` in `pc/src/test-server.ts`).
