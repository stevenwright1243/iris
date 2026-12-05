# The JSON readers stay hand-written

The PC app reads saved and received JSON with its own code: the settings reader (`pc/src/settings.ts`, 14 readers, about 330 lines), the command reader (`commandIn` in `pc/src/commands.ts`) and the stack file reader (`pc/src/stack-file.ts`). An architecture review (2026-12-05) proposed a schema library (Zod), so each shape would be described once and its type and its check both come from that. The user agreed, then dropped it on a closer reading of the readers.

## Considered options

- **Zod for the settings, command and stack file readers**: rejected. Its promise was that a type and its checker can't drift apart. Here they already can't: each reader's return type is the hand-written type (`Project | string`, `Command | undefined`), so TypeScript refuses a reader that builds the wrong shape. And most of the readers' lines aren't shape checks but Iris's own rules for a file the user edits by hand: keep the good entries of a list and say which one is unusable and why ("no name", "the same id as an earlier project"), fall back to a default, prefer one field over another. In a schema library those become transforms, catches and custom messages, harder to read than the plain `if`s, for no check gained.
- **Zod for the command reader only** (strict shapes, no such rules, the best fit): rejected too: a library added for about 95 lines, with the contract's types (`pc/src/contract.ts`, written by hand as its documentation) then written twice or lost to inferred ones.

## Consequences

- A new field is added in two places, the type and its reader, and the compiler says so when the reader is forgotten for a required one. An optional field's reader can still be forgotten: its test is what catches that.
- Worth reopening if the readers stop being mostly tolerance rules (many strict shapes, such as a much larger command set), or if JSON starts arriving from somewhere less trusted than the user's own files and phone.
