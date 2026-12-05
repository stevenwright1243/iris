# 05: Stop AI

**What to build:** the Dump VRAM shortcut becomes **Stop AI** (the user's name, 2026-12-05), built into the PC app: one tap stops every AI engine in the stack file (Basalt, ComfyUI, llama.cpp CPU), each as its tile's Close does, and says what it gave back. Replaces `tools/shortcuts/dump-vram.ps1`. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05, phone app 0.56.0), not tried on the phone

**Blocked by:** 01

- [x] A built-in action (`builtIn: "stopAi"` in place of `run`; `pc/src/stop-ai.ts`), tested with the rest (`pc/src/server-stop-ai.test.ts`). It keeps the shortcut id `vram`, so its place in the phone's grid stays.
- [x] Stops every running engine (stack `engines`), never a front end (T3 Code, SillyTavern stay up).
- [x] While an engine is working (its `busy` check: ComfyUI's queue, Basalt's `/status`, llama.cpp's `/slots`, asked every few seconds while a phone is connected, `pc/src/ai-watch.ts`), the shortcut carries `askFirst` and the phone asks: Stop now, Gracefully, or Cancel (the user's ask).
- [x] Gracefully (`runWhenIdle`): each engine is stopped once it's idle; one still working after an hour is left running, and the outcome says so.
- [x] Its outcome says what stopped and what came back: GPU memory (nvidia-smi) and RAM (Windows' available memory), before and after, about 2 s apart.
- [x] Icon: Material Symbols' chip with its power symbol (`tools/shortcuts/icons/stop-ai.svg`, rendered to `stop-ai.png` by `render-icon.cjs`).

## Review (2026-12-05)

Standards and spec review of tickets 01, 02, 04 and 05 together (`e921bbe..62b6141`). Recorded after the fact, in the retro.

**Fixed** (`a174960`, phone app 0.58.1):

- Stop AI said "Stopped Basalt" even when the stop failed: only engines gone from the process list count now, and one still running is named.
- A reading that finished after the last phone left kept a stale "ComfyUI is rendering"; what the AI held stayed in the full state after the phone left.
- The AI row's bars said "nearly full" by colour alone: each shows its percentage, and the words past 90%.
- Stop AI's id was found by any built-in: now by `builtIn === 'stopAi'`.
- Syntax notes missing (`for (;;)`, a type guard, `flatMap`, `?.let`).

**Rejected:**

- The phone working out "X and Y both hold the GPU" breaks "Iris core decides": it's presentation (the rule is clearer in CODING_STANDARDS.md now).
- The preview's `stopAi = "vram"` looks like a placeholder: it's the real id, kept from Dump VRAM so the tile keeps its place.
- Engines already running at launch show Starting for about 2 s: one health check ends it.
- The user's live settings may still hold the old Dump VRAM tile, pointing at the deleted script: checked, the trial's settings have Stop AI and no `dump-vram` (`restart -Shortcuts` put the new list in).
- The "came back" text leaves out the CPU: CPU use is a rate, not something held; the AI row shows it fall.
- The standards reviewer's structure notes (fetch-with-timeout twice, `MemoryUse`/`MemoryAmount` alike, short names like `ask`, `look`, `want`): not in CODING_STANDARDS.md; left for an architecture pass.

**Ticketed:**

- Gracefully stops an engine that's up but not answering at once: [07](07-graceful-waits-on-a-silent-engine.md).
- Stop AI doesn't ask first for the first few seconds a phone is connected: [08](08-ask-first-from-the-first-look.md).
