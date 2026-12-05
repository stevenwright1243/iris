# 06: Threads asked to pause before a graceful stop

**What to build:** before Stop AI's graceful stop, an AI looks over the PC and asks the T3 Code threads that rely on the AI engines to finish their step and pause, then the stop waits for them (the user's idea, 2026-12-05: "claude quickly investigates my pc and requests relevant t3 threads pause at a good spot"). Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (agreed as the next step after 05; two things to find out first)

**Blocked by:** 05

**To find out first:**

- [ ] Can the PC app post a message into a running T3 Code thread (steering it, as the user typing would)? `pc/src/t3-code.ts` already sends `thread.settle` over T3 Code's WebSocket, read from T3 Code's server code (not documented); look for the command that starts a turn or queues a message.
- [ ] Running the check with Claude Code on the user's subscription (the user's choice): `claude -p` with a small model (Haiku), what it's given (the working threads' titles and last messages, the engines' states from the stack file), what it answers (thread ids to ask, and why), how long it takes and what it costs of the plan.

**Then:**

- [ ] Gracefully: the check picks the threads; Iris posts to each ("The AI engines stop in a moment: finish this step, then pause and say so"); waits for those threads to stop working (the thread watch), up to a limit; then the engines' own wait-for-idle as in 05.
- [ ] The tile and its outcome say which threads were asked and what came of it.
