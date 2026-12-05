# 06: Threads asked to pause before a graceful stop

**What to build:** before Stop AI's graceful stop, an AI looks over the PC and asks the T3 Code threads that rely on the AI engines to finish their step and pause, then the stop waits for them (the user's idea, 2026-12-05: "claude quickly investigates my pc and requests relevant t3 threads pause at a good spot"). Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (the two things to find out are answered, 2026-12-05; the design questions are with the user)

**Blocked by:** 05

## Found out (2026-12-05, against T3 Code 0.1.13 and Claude Code 2.1.310)

**Can the PC app post a message into a running thread? Yes, two ways.**

- **T3 Code's own command line**, `t3 thread send <thread> <message>` (`~/.t3/bin/t3.cmd`): "A busy thread gets it as its next turn; nothing is interrupted." So it arrives only once the thread's current turn has ended: too late to ask a thread mid-work to pause. It needs no pass of Iris's own.
- **T3 Code's WebSocket**, the way `thread.settle` goes (`pc/src/t3-code.ts`, an `orchestration:operate` pass, `orchestration.dispatchCommand`): the command `message.dispatch` (`threadId`, `messageId`, `text`, `attachments`, `createdBy`, `creationSource`) takes `deliveryIntent: 'auto' | 'steer' | 'restart'` and a `dispatchMode`, one of `steer_active` (with `targetRunId`, the thread's running run, which Iris already reads as `runId`), `queue_after_active`, `restart_active`, `start_immediately`, `defer_start`. Steering puts the message into the turn under way, as a message the user types in T3 Code's app does. Read from T3 Code's server bundle (`resources\server.asar`), not documented, and **not tried yet**. Whether a thread can be steered depends on its agent (`supportsActiveSteering` in the bundle: true for most providers, false for one); a queued message can also be turned into a steer (`queued-message.promote-to-steer`).
- A thread's latest messages, for the check to read: `t3 thread show <thread> --messages <n> --json` (350 ms; `thread` with its `status`, `activeRunId`, `title`; `messages` with `role` and `text`).

**The check with Claude Code on the user's subscription: works, in about 3 seconds.**

- `claude -p --model haiku --output-format json --no-session-persistence --strict-mcp-config --tools "" --setting-sources "" --system-prompt "You answer with JSON only."`, the prompt on stdin, run in an empty folder: no tools, no MCP servers, none of the user's settings, hooks or CLAUDE.md, signed in as the user. (`--bare` would be leaner but takes only an API key, not the subscription.)
- Given two engines about to stop and three made-up working threads (their titles, projects and latest message), it picked the two that used the engines and left the one running Gradle, as `{"ask": [{"thread", "why"}]}`.
- About 3 s from start to answer (1.2 s of it the model), about 1,400 tokens in and 170 out: a few hundredths of a cent at list price, so next to nothing of the plan.

## To decide (the user's)

- How the request reaches a thread: steering (the WebSocket, undocumented, mid-turn) or the command line (supported, but only after the turn).
- What Iris may do in T3 Code: GLOSSARY.md's Thread and CODING_STANDARDS.md say Iris only reads threads (and settles one on the user's tap). This sends a message into one.
- What happens when the check can't be had (Claude Code missing, signed out, slow), and whether "Gracefully" always asks the threads or it's a choice of its own.

## Then

- [ ] Try steering for real first, on a thread that can be watched.
- [ ] Gracefully: the check picks the threads; Iris posts to each ("The AI engines stop in a moment: finish this step, then pause and say so"); waits for those threads to stop working (the thread watch), up to a limit; then the engines' own wait-for-idle as in 05.
- [ ] The tile and its outcome say which threads were asked and what came of it.
