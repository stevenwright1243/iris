# The AI stack in Iris

Agreed with the user 2026-12-04 (in comfy-char-replacement's thread, then here). Not started: the tickets wait on the user's go-ahead.

## What it gives

The user's AI programs are a web of engines, launchers and front ends. They are now listed once, in the stack file `C:\AI\ai-stack\stack.json` (its own repo; `C:\AI\ai-stack\MAP.md` is the map for people). Iris is the control panel over it:

1. **Iris builds the engine and app rows from the stack file** instead of hand-written shortcuts: Basalt, llama.cpp CPU, ComfyUI, SillyTavern, and whatever is added there later, with no edit to Iris.
2. **A GPU owner row** on the phone: who holds the RTX 5090 now (a Basalt model, ComfyUI, a game or something else, or nobody), and a way to free it for the next job.

## Decisions

- **The stack file lives in its own repo** (`C:\AI\ai-stack`, the user's choice), since other projects read it too and Iris stays a general hub. **JSON** (Node, Python and PowerShell read it built in). **Only the AI stack** goes in it; the PC controls (Autopilot, Quick RGB, LG monitor, Voice, Dump VRAM, T3 Code, Claude) stay Iris shortcuts in `settings.json`.
- **Iris reads, never writes, the stack file.** Changes to it are made in that repo, checked by its `npm test`.
- **Its ids are the keys.** A stack entry whose id matches a hand-written shortcut replaces it (the hand-written `basalt` and `comfyui` then go from `settings.json`).
- **Ask the engines, not nvidia-smi**, who holds the card: on Windows nvidia-smi shows N/A for each process's memory. Each GPU engine's `holdsGpu` and `release` in the stack file say how.
- **Nothing is moved or restarted** to build this; ComfyUI's install stays where it is.

## Open questions

- Does Basalt's `POST /v1/unload` give the card's memory back on Windows? Iris's `dump-vram.ps1` says only stopping Basalt does; comfy-char-replacement's `local_llm.unload` uses the unload. Ticket 03.
- Icons: the stack file has none. An optional `icon` in stack.json (useful to any front end) or Iris-only icons in `settings.json`? Ticket 01 asks the user.

## Out of scope here

- Other readers: comfy-char-replacement's `scripts/comfy.py` reading the stack file for Basalt's address, OpenCode's named agents (`coder`, `writer`, `comfy-pilot`). Their own projects' work.
- The always-on AI box (a second host in the stack file); engines listening beyond `127.0.0.1`.

## Tickets

In [issues/](issues/): 01 rows from the stack file, 02 Starting until the health check answers, 03 does Basalt's unload free the card (a trial), 04 the GPU owner row, 05 freeing the card from the phone.
