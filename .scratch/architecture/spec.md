# Architecture: seven deepenings

From the architecture review of 2026-12-05 (`/mattpocock-skills:improve-codebase-architecture`, after the AI stack milestone): seven places where a change touches more files than it should, each reorganised into a deep module (a lot of behaviour behind a small interface). The user chose all seven. **None changes what Iris does**: the existing tests, driving the PC app through its server and the phone app through its state holders, are the proof.

## Decisions (the user's, 2026-12-05)

- One ticket per candidate, built one at a time on master, the checks run and a commit after each. Order: 01 to 07 below.
- The AI stack's bug tickets ([07](../ai-stack/issues/07-graceful-waits-on-a-silent-engine.md), [08](../ai-stack/issues/08-ask-first-from-the-first-look.md)) are fixed right after ticket 02 here, before ticket 03.
  - 07: gracefully, a silent engine counts as **working**: Stop AI keeps waiting until it answers idle or its process ends, up to the hour's limit.
  - 08: until the AI watch's first look has answered, Stop AI **always asks first**, saying Iris hasn't checked yet. No change to the contract.
- The user's everyday PC app (a phone trial, `tools/phone-trial.current`) is restarted after each PC ticket passes its checks (`phone-trial.ps1 restart`).
- The three phone tickets (04, 05, 06) share one APK, sent after the last of them (the user's choice, over CLAUDE.md's one APK per change).
- Code that moves without a test today (a shortcut tile's words and badges, the theater sizing rules) gets a test of what it does now as it moves.
- The watch loop covers only the two loops that run while a phone is connected (the AI watch, the PC status). The other six keep their own timing.
- Ticket 07's library was to be Zod, reaching the settings reader, the command reader and the stack file reader. **Dropped** before any code (the user's decision on a closer reading, 2026-12-05): [ADR 0003](../../docs/adr/0003-json-readers-stay-hand-written.md).

## How it went (2026-12-05)

Tickets 01 to 06 are built; 07 is dropped. Each ticket's file says what was built and what was left. Short of the plan: ticket 06 took about 25 of the picture state holder's 58 forwards, not all (the rest are in no action interface); ticket 05 kept one difference between the grid and the zoom pad's switch as a named option. Found on the way: a failed look ended the AI watch for good (01), and an engine's unread answers held their connections (the PC check failed once on GitHub).

## The shapes

**PC app**

- **Watch loop**: runs one look at a time while at least one phone is connected, drops a look that finishes after the last phone left, survives a failed look. The AI watch and the PC status keep only what they ask.
- **AI stack**: one module owning the stack file (reading and watching it), which engines run, the watch and Stop AI. Iris core gives it the process list and a way to close an app. `shortcuts.ts` stops knowing Stop AI by name: it gets a table of built-in actions.
- **Process list**: one module owning the list, its poll, "what runs under this folder" and closing (windows first, then by id and creation time). Shortcuts, projects and the AI stack use it directly. Projects' "stopping" state stays in Iris core.

**Phone app**

- **PC link**: the interface becomes the state, "send a command", and the three calls with their own answers (scan, list a folder, a shortcut's icon). The named calls (`start`, `stop`...) stay as one-line helpers, so screens read as before. The tests share one fake that records what was sent.
- **Shortcut taps**: one module turns the full state's shortcuts into tiles (each with its word and badge) and decides every tap, pending, "close?" and "ask first?". The grid and the zoom pad's Voice switch both use it.
- **Picture**: PictureViewModel stays, only to keep the page alive across rotations; its 58 forwards go, the session answering the page's actions itself. The theater sizing rules become plain functions with tests.

**Schema library**: each shape is described once (Zod), its type and its check both coming from that; "keep the good entries, log the unusable ones" and today's plain-word messages stay.

Tickets: [issues/](issues/).
