# Coding standards

Judgement calls for reviewing a change to Iris; the linters (oxlint, oxfmt, ktlint, Android lint) and the type checker cover the mechanical rules. Each rule below came from a review or a bug.

## Words and comments

- Names and comments use [GLOSSARY.md](GLOSSARY.md)'s words; its _Avoid_ words stay out.
- Comments say why, in plain English. The user is returning to programming after years away, so syntax they may not know (`??=`, a `void` promise, destructuring, `flatMap`, Kotlin's `?.let`, a `suspend` lambda) gets a short clause saying what it does.
- A comment states what the code does now: two comments that disagree, or a comment the code has outgrown, is a finding.

## Where logic lives

- Iris core decides; the PC app's server and the settings window only translate (read a request, call Iris core, send its answer). Whether a full state is new ("no change, no push") is decided in one place in Iris core.
- The phone app presents what the full state says: it turns it into words, bars and warnings (e.g. "Basalt and ComfyUI both hold the GPU" from the engines' `holds`). A rule the PC app also acts on (what to stop, whether to ask first) comes from the PC in the full state.
- The Windows port is the only code that touches Windows, Tailscale, T3 Code or Claude Code.
- Iris reads from T3 Code, as it does from Tailscale: its kept pass is read-only, in memory, and sent only to T3 Code's server on this PC. It changes a thread in two ways only, each with a pass asked for that one command and never kept: Settle, on the user's tap, and the request to pause before a graceful Stop AI (the user's choices). Nothing else writes into a thread, and that message says it's from Iris.
- What goes to Claude (the check before a graceful Stop AI: the titles, projects and latest messages of the threads at work) goes through Claude Code on the user's own subscription, with no tools; nothing else of the user's is sent anywhere.

## The contract

- A change to a message changes, together: its example in `contract/`, `pc/src/contract.ts`, the phone app's `data/Contract.kt`, and `contract/README.md`; both sides' tests read the example.
- The phone app reads a value it doesn't know (a newer PC app's) through a default rather than failing the whole message.

## Processes

- Code that closes or ends a process works from a listing (id and creation time) and checks the creation time at the moment it acts, on the open process: Windows reuses process ids.
- Nothing ends or closes the PC app itself or the processes above it.
- A stop reaches only the project's own processes: those the running rules match, the tree Iris started, and what's below them.
- The one way to close anything else is the Resources panel's Close app (under the phone's header), on the user's press (the user's choice, 2026-12-05): it reaches the processes of the one program named, never a part of Windows (anything under its folder), a process Windows names no program for, or Iris. Asking its windows to close and ending it by force are two presses, never one.

## What the user sees

- An error or failure the user sees says what happened in plain words, and where to look when there's more (e.g. the project's log file in the data folder).
- The phone app never shows state by colour alone: a word, a shape or both.

## Data

- Anything the PC app writes in its data folder is named in the data folder's ABOUT text (`pc/src/app-data.ts`).
- Tests use a fresh temporary data folder (`IRIS_DATA_DIR`) and end every process and delete every folder they make.

## Tests

- Tests drive Iris from outside, at the seams the spec agrees (the server with a fake Windows port; the real Windows port; the phone's state holder; the contract's examples), never its inner functions. Reaching inside for test setup only is acceptable, with a comment saying why.
- An expected value comes from a known-good literal or the contract's examples, never recomputed the way the code computes it.
