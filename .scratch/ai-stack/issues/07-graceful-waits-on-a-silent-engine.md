# 07: A graceful stop waits on an engine that doesn't answer

**What to build:** Stop AI's graceful stop (`runWhenIdle`) treats an engine whose busy check doesn't answer (a timeout, an error, no JSON) as idle and stops it at once (`ask` in `pc/src/ai-watch.ts` returns undefined, so `isEngineWorking` says no). An engine too loaded to answer its `/status`, `/slots` or `/queue` within the timeout may be the one mid-job. From the AI stack's review, 2026-12-05 (ticket 05's Review). Parent spec: [spec.md](../spec.md).

**Status:** needs-triage

**Blocked by:** none

- [ ] Decide what a silent engine counts as, gracefully: working (wait, up to the hour's limit) or idle (stop now). Perhaps idle only once it has been silent for a few looks in a row, or only once its process has ended.
- [ ] A test with a fake engine that doesn't answer (`fakeEngine` in `pc/src/test-server.ts`), through the server, as `server-stop-ai.test.ts` does.
- [ ] The outcome text says so when an engine was stopped without answering.
