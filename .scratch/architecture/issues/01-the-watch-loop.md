# 01: The watch loop

**What to build:** `pc/src/ai-watch.ts` and `pc/src/pc-status.ts` each carry a copy of the same timing: a count of phones wanting it, one look at a time, a timer, and dropping a look that ends after the last phone left. The copies differ already (the AI watch's had the stale-look bug the review found, and has no catch around a failed look). One module owns the timing; both keep only what they ask. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05)

**Blocked by:** none

- [x] A module with the loop (`pc/src/watch-loop.ts`): starts with the first `want()`, stops with the last release, one look at a time, a look that ends unwanted is dropped (`keep` isn't called), a failed look is logged and the next still runs, `close()` ends it.
- [x] `pc-status.ts` and `ai-watch.ts` use it; their own flags and timers are gone. Each gives the loop its steps: `look` (what to ask), `keep` (what to do with it), and `started` / `stopped`.
- [x] A test through the server for what the AI watch lacked: "keeps watching after a look that fails" (`server-stop-ai.test.ts`; the fake's `memoryFails`). Before, one failed look ended the AI watch until the PC app restarted.
- [x] The existing server tests pass unchanged.
