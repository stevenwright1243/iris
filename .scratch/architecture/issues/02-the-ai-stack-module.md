# 02: The AI stack as one module

**What to build:** understanding one engine means reading six files (`ai-stack.ts`, `ai-watch.ts`, `stop-ai.ts`, `iris-core.ts`, `shortcuts.ts`, `settings.ts`), and a Stop AI tap loops shortcuts → Iris core → stop-ai → shortcuts → Iris core through closures set up later in the file. One module owns the stack file (reading and watching it), which engines run, the watch and Stop AI. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05)

**Blocked by:** 01

- [x] The AI stack module (`pc/src/ai-stack.ts`, `createAiStack`): made with the stack file's path, the Windows port, the process list and a way to close an app; gives the shortcuts with the stack's (`shortcutsWith`), what the AI holds (`resources`), Stop AI as a built-in action (`stopAi`), and `want` / `close`. It logs the stack file's unusable entries itself.
- [x] The stack file's reader moved to `pc/src/stack-file.ts` (what `ai-stack.ts` was); `ai-watch.ts` and `stop-ai.ts` are made and run by the AI stack only.
- [x] Iris core no longer reads or watches the stack file, builds Stop AI's helpers, or works out which engines run: it holds the one module (56 lines shorter).
- [x] `shortcuts.ts` no longer knows Stop AI by name: built-in actions come to it as a table (`builtIns`, each a `BuiltInAction`: `run` and `askFirst`).
- [x] The existing server tests pass unchanged (`server-stack.test.ts`, `server-stop-ai.test.ts`).
- [x] GLOSSARY.md: "AI stack (in Iris core)" under "Inside the PC app".
- [ ] The everyday PC app restarted and looked at from the phone (the AI row, Stop AI's tile).

One arrow is left pointing back: the AI stack closes an app through the shortcuts (`closeApp`), which are made after it. Ticket 03 (the process list) takes away the two process-list forwards it's given.

After this ticket: the AI stack's [08](../../ai-stack/issues/08-ask-first-from-the-first-look.md) and [07](../../ai-stack/issues/07-graceful-waits-on-a-silent-engine.md), then 03.
