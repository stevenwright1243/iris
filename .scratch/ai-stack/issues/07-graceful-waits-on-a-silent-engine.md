# 07: A graceful stop waits on an engine that doesn't answer

**What to build:** Stop AI's graceful stop (`runWhenIdle`) treats an engine whose busy check doesn't answer (a timeout, an error, no JSON) as idle and stops it at once (`ask` in `pc/src/ai-watch.ts` returns undefined, so `isEngineWorking` says no). An engine too loaded to answer its `/status`, `/slots` or `/queue` within the timeout may be the one mid-job. From the AI stack's review, 2026-12-05 (ticket 05's Review). Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05), not tried with a real engine

**Blocked by:** none

- [x] Decided (the user, 2026-12-05): a silent engine counts as **working**. Gracefully, Stop AI keeps waiting until it answers idle or its process ends by itself, up to the hour's limit; "Stop now" still stops it at once.
- [x] An engine asked says working, idle or silent (`askEngine` in `pc/src/ai-watch.ts`); `pc/src/stop-ai.ts` stops only the idle ones.
- [x] Tests through the server with a fake engine that doesn't answer: "gracefully, waits on an engine that doesn't answer" and "gracefully, leaves an engine that never answers, and says so" (`server-stop-ai.test.ts`).
- [x] The outcome names one left at the wait's end apart from one still working: "llama.cpp CPU hadn't answered after an hour, so left running."
