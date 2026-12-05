# 02: Starting until the health check answers

**What to build:** a stack row shows Starting (the shortcut's `busy` state) while its processes run but its `health.url` doesn't answer yet, and Running once it does. llama.cpp CPU takes about 15 s to load, ComfyUI about a minute, so today the phone says Running before either can take a request. Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (waits on the user's go-ahead)

**Blocked by:** 01

- [ ] The health URL is asked only while the processes run, and only while the phone is connected (as `pc-status.ts` does), with a short timeout: a port nobody listens on costs about 2 s on Windows.
- [ ] Running but not answering for a long time (say 5 minutes) shows as Running with a warning, not Starting forever.
- [ ] Tests with a fake health server.
