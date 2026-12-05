# The AI stack in Iris

Agreed with the user 2026-12-04 (in comfy-char-replacement's thread, then here); building from 2026-12-05.

## What it gives

The user's AI programs are a web of engines, launchers and front ends. They are now listed once, in the stack file `C:\AI\ai-stack\stack.json` (its own repo; `C:\AI\ai-stack\MAP.md` is the map for people). Iris is the control panel over it:

1. **Iris builds the engine and app rows from the stack file** instead of hand-written shortcuts: Basalt, llama.cpp CPU, ComfyUI, SillyTavern, T3 Code, and whatever is added there later, with no edit to Iris.
2. **Stop AI** (was Dump VRAM): one tap stops every AI engine in the stack file and gives back what they held, GPU, RAM and CPU alike.
3. **A resources row** on the phone: the RTX 5090, RAM and CPU in use, and which engines hold them, including a model running on the CPU.

## Decisions

- **The stack file lives in its own repo** (`C:\AI\ai-stack`, the user's choice), since other projects read it too and Iris stays a general hub. **JSON** (Node, Python and PowerShell read it built in). **Only the AI stack** goes in it; the PC controls (Autopilot, Quick RGB, LG monitor, Voice, Claude, Stop AI) stay Iris shortcuts in `settings.json`.
- **Iris reads, never writes, the stack file.** Changes to it are made in that repo, checked by its `npm test`.
- **Its ids are the keys.** A stack entry whose id matches a hand-written shortcut takes its place.
- **Icons are an `icon` field in stack.json** (the user's choice, 2026-12-05), a full path or one relative to the stack file.
- **Stop AI stops every engine, not just the GPU's** (the user's choice, 2026-12-05: "stop everything and return to me all my system resources that are being used by AI"). Basalt, ComfyUI and llama.cpp CPU are stopped, each as its own tile's Close does. Front ends stay up (T3 Code runs the agents' threads, this one included). Named **Stop AI**, icon a chip with a power symbol (the user's picks).
- **It asks first while an engine is working** (the user's ask, 2026-12-05): a render in ComfyUI, a request in Basalt or llama.cpp CPU. The phone shows "are you sure", naming what's busy, with Cancel. Each engine's `busy` in the stack file says how to tell (`basalt-status`, `llama-slots`, `comfyui-queue`).
- **Stop now, or gracefully** (the user's ask, 2026-12-05): while an engine is working, the phone offers Stop now, Stop gracefully (when idle) and Cancel. Gracefully, Iris stops each engine as soon as it's idle (its `busy` check), waiting up to an hour for one still working and then leaving it running, saying so. No AI is needed for that part.
- **Later, an AI asks the T3 threads to pause** (the user's idea, 2026-12-05; ticket 06): before a graceful stop, a quick check by Claude Code on the user's subscription (`claude -p`, a small model; the user's choice over an API key or the local model) reads the working T3 threads, picks the ones that rely on the engines, and Iris asks those to finish their step and pause.
- **The resources row tracks CPU and RAM too** (the user's ask, 2026-12-05), and says when a model runs on the CPU, besides who holds the GPU.
- **Ask the engines, not nvidia-smi**, who holds the card: on Windows nvidia-smi shows N/A for each process's memory.
- **Nothing is moved** to build this; ComfyUI's install stays where it is.

## Out of scope here

- Other readers: comfy-char-replacement's `scripts/comfy.py` reading the stack file for Basalt's address, OpenCode's named agents (`coder`, `writer`, `comfy-pilot`). Their own projects' work.
- The always-on AI box (a second host in the stack file); engines listening beyond `127.0.0.1`.

## Tickets

In [issues/](issues/): 01 rows from the stack file (built), 02 Starting until the health check answers, 03 does Basalt's unload free the card (wontfix: Stop AI stops Basalt), 04 the resources row, 05 Stop AI, 06 AI-checked graceful stop (threads asked to pause).
