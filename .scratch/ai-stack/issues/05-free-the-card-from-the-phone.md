# 05: Free the card from the phone

**What to build:** the GPU owner row opens to a Free the card button that asks the holder to let go, by its `release` in the stack file (ComfyUI's `/free`; Basalt's unload or stop, per ticket 03), asking first on the phone. It replaces the Dump VRAM shortcut once it works. Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (waits on the user's go-ahead)

**Blocked by:** 03, 04

- [ ] Asks first, naming what will happen ("Basalt unloads qwen38-27b; a question to it loads it again").
- [ ] Refuses while ComfyUI has a job running, saying so (freeing mid-render fails the render).
- [ ] Never frees "something else" (a game): only engines in the stack file.
- [ ] Later, with the user: "Give the card to ComfyUI / Basalt" (free the other, then start or warm the one asked for).
