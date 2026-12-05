# 06: Threads asked to pause before a graceful stop

**What to build:** before Stop AI's graceful stop, an AI looks over the PC and asks the T3 Code threads that rely on the AI engines to finish their step and pause, then the stop waits for them (the user's idea, 2026-12-05: "claude quickly investigates my pc and requests relevant t3 threads pause at a good spot"). Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05), not tried for real (a real try stops the user's engines)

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

## Decided (the user, 2026-12-05)

- The request reaches a thread by **steering** its running turn (the WebSocket's `message.dispatch`), not the command line.
- Iris may write this one message into a thread: GLOSSARY.md's Thread and CODING_STANDARDS.md say so now (Iris reads threads, settles one on the user's tap, and asks one to pause on a graceful Stop AI).
- **Gracefully always asks** the threads the check names; the dialog stays Stop now / Gracefully / Cancel.
- When the check can't be had (Claude Code missing, signed out, too slow), the stop **goes on without asking** anyone, and its outcome says so.

## Tried (2026-12-05)

Steering works: `message.dispatch` with `deliveryIntent: 'steer'` and `dispatchMode: { type: 'steer_active', targetRunId }` (the thread's `activeRunId`), `createdBy: 'user'`, `creationSource: 'web'`, `attachments: []` and a new `messageId`, sent as Settle is, answered `Success`; the message arrived inside the running turn of a Claude Code thread a moment later (tried on the thread doing this work, from a scratch script).

## Then

## Built (2026-12-05)

- [x] `pc/src/pause-threads.ts` (part of the AI stack): reads the threads; those at work (running, on a run, not waiting on the user, not a helper thread) are shown to Claude by number, each with its title, project and latest 3 messages (600 letters of each), with the engines about to stop; Claude names the ones to ask; each gets the request, which says it's from Iris, not the user. No thread at work: Claude isn't asked.
- [x] `pc/src/stop-ai.ts`, gracefully: asks first, then waits for the threads asked to leave the run they were on (looked at every 3 s, for 10 minutes at most), then the engines' own wait-for-idle as in 05. "Stop now" asks nobody.
- [x] The outcome begins with who was asked ("Asked 1 thread to pause (Render the trailer). Stopped ComfyUI: ..."), or why nobody was ("Claude couldn't be asked which threads use the engines, so none was asked to pause.", "The threads couldn't be read (...)", or which thread couldn't be given the message).
- [x] The Windows port's three new calls: `messageThread` and `threadMessages` (`pc/src/t3-code.ts`: the WebSocket's `message.dispatch` steering the run, with a pass asked for that one command; `t3 thread show`), and `askClaude` (`pc/src/claude-check.ts`: `claude.exe -p` with Haiku, no tools, none of the user's settings, in an empty folder, 30 s at most).
- [x] Tests: through the server with the fake port (`server-stop-ai.test.ts`: asks the thread Claude names and waits for it; goes on when Claude can't be asked; asks nobody on Stop now or with no thread at work), and the real parts against a made-up T3 Code and a made-up Claude Code (`t3-code.test.ts`, `claude-check.test.ts`).
- [x] GLOSSARY.md (Thread, Thread watch, Stop AI), CODING_STANDARDS.md (what Iris may write into a thread; what goes to Claude) and contract/README.md (`runWhenIdle`). Nothing changes on the phone: the dialog and the outcome's place are as they were.
- [ ] Tried for real by the user: with a thread rendering or generating, Stop AI > Gracefully; the thread gets Iris's message, finishes its step and stops; the engines stop; the outcome names the thread.

Not covered: a thread whose agent can't be steered (T3 Code refuses, and the outcome says that thread couldn't be asked); a thread on another PC's T3 Code.
