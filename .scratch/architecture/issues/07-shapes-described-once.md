# 07: Saved and received JSON, each shape described once

**What to build:** the PC app checks JSON by hand: 14 readers in `settings.ts` (about 330 lines), `commandIn` in `commands.ts`, the stack file's reader in `stack-file.ts`. Each shape is written twice, as a type and as its checker. With Zod (the user's choice), each shape would be described once and both come from that. Parent spec: [spec.md](../spec.md).

**Status:** wontfix (the user's decision, 2026-12-05)

**Blocked by:** none

Dropped before any code, on reading the readers closely: TypeScript already ties each reader to its type (a reader that builds the wrong shape doesn't compile), and most of the readers' lines are Iris's own tolerance rules for a hand-edited file, which a schema library would make harder to read. The reasons, and when to reopen it, are in [ADR 0003](../../../docs/adr/0003-json-readers-stay-hand-written.md).
