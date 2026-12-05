# 01: The watch loop

**What to build:** `pc/src/ai-watch.ts` and `pc/src/pc-status.ts` each carry a copy of the same timing: a count of phones wanting it, one look at a time, a timer, and dropping a look that ends after the last phone left. The copies differ already (the AI watch's had the stale-look bug the review found, and has no catch around a failed look). One module owns the timing; both keep only what they ask. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** none

- [ ] A module with the loop: starts with the first `want()`, stops with the last release, one look at a time, a look that ends unwanted is dropped (the look is told, or its result is thrown away), a failed look is logged and the next still runs, `close()` ends it.
- [ ] `pc-status.ts` and `ai-watch.ts` use it; their own flags and timers go.
- [ ] A test through the server (the fake Windows port) for what the AI watch lacked: a look that fails doesn't end the watch.
- [ ] The existing server tests pass unchanged (`server-pc-status.test.ts`, `server-stop-ai.test.ts`).
