# 03: Does Basalt's unload free the card?

**What to find out:** after `POST http://127.0.0.1:8290/v1/unload {"model": "<id>"}`, does nvidia-smi's total drop back to what it was before the model loaded, or does Basalt keep the memory until it stops? Iris's `tools/shortcuts/dump-vram.ps1` stops Basalt, saying Windows gets the memory back no other way; comfy-char-replacement's `scripts/local_llm.py` unloads instead. The answer decides `release` for Basalt in the stack file and what ticket 05 does. Parent spec: [spec.md](../spec.md).

**Type:** trial

**Status:** wontfix (2026-12-05: Stop AI stops Basalt's server outright, the user's choice, so whether its unload frees the card no longer decides anything)

**Blocked by:** none, but only when the card is free: nothing rendering in ComfyUI, no game, no other thread's GPU job (check `nvidia-smi` and ComfyUI's `/queue` first; the user's rule is one heavy job per GPU).

- [ ] nvidia-smi's total before; load the smallest model with one short request; the total; unload it; the total after 10 s and after 60 s.
- [ ] Record the numbers here. If the memory comes back: change dump-vram.ps1 to unload rather than stop. If not: change the stack file's `release` for Basalt to stopping it, and say so in MAP.md.
