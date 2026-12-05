# 07: Saved and received JSON, each shape described once

**What to build:** the PC app checks JSON by hand: 14 readers in `settings.ts` (about 330 lines), `commandIn` in `commands.ts`, the stack file's reader in `ai-stack.ts`, `isText` three times. Each shape is written twice, as a type and as its checker, and nothing checks they agree. With Zod (the user's choice), each shape is described once and both come from that. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 03 (built last)

- [ ] Zod added to `pc/` (its current major version; check its docs for the way to keep good entries of a list and report the bad ones).
- [ ] The settings reader, the command reader and the stack file reader describe their shapes with it; the exported types come from the descriptions.
- [ ] Kept: a list with one bad entry keeps its good ones and logs the unusable one; a half-written file never replaces the last good read; the messages the user sees stay in plain words ("no name", "no folder"...).
- [ ] The picture's messages (`picture.ts`, `server.ts`) stay hand-checked.
- [ ] The existing tests pass unchanged (`app-data.test.ts`, `user-shortcuts.test.ts`, the `server-*` tests that send bad commands, `server-stack.test.ts`).
- [ ] The everyday PC app restarted; its settings read as before (the grid, the projects).
