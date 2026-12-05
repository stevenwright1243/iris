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
