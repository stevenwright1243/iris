# 02: The AI stack as one module

**What to build:** understanding one engine means reading six files (`ai-stack.ts`, `ai-watch.ts`, `stop-ai.ts`, `iris-core.ts`, `shortcuts.ts`, `settings.ts`), and a Stop AI tap loops shortcuts → Iris core → stop-ai → shortcuts → Iris core through closures set up later in the file. One module owns the stack file (reading and watching it), which engines run, the watch and Stop AI. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 01

- [ ] The AI stack module: made with the stack file's path, the Windows port, the process list and a way to close an app; gives its shortcuts (and the unusable entries to log), what the AI holds, whether to ask first, and Stop AI.
- [ ] Iris core no longer reads or watches the stack file, builds Stop AI's helpers, or works out which engines run: it holds the one module.
- [ ] `shortcuts.ts` no longer knows Stop AI by name: built-in actions come to it as a table (what to run, whether to ask first).
- [ ] The existing server tests pass unchanged (`server-stack.test.ts`, `server-stop-ai.test.ts`).
- [ ] GLOSSARY.md: the module's name under "Inside the PC app".
- [ ] The everyday PC app restarted and looked at from the phone (the AI row, Stop AI's tile).

After this ticket: the AI stack's [08](../../ai-stack/issues/08-ask-first-from-the-first-look.md) and [07](../../ai-stack/issues/07-graceful-waits-on-a-silent-engine.md), then 03.
