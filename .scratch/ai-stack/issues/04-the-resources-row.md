# 04: The resources row

**What to build:** a row on the phone's main screen (a `BannerRow`, like T3 Code's and Hermit Purple's) showing what the AI stack holds now: the RTX 5090's memory, RAM and CPU in use, and which engines hold them, including a model running on the CPU (the user's ask, 2026-12-05). Tapping opens each engine's line and the Stop AI button. Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (the user asked for it 2026-12-05; built after 05)

**Blocked by:** 01, 05

- [ ] The PC app reads it every few seconds while the phone is connected: nvidia-smi's total, Windows' RAM and CPU use, each running engine's processes' memory, and each engine's own answer (`holdsGpu`: a Basalt model loaded, ComfyUI's models; `busy`: rendering or answering).
- [ ] An engine on the CPU (llama.cpp CPU) shows as a model running on the CPU, with the RAM it holds.
- [ ] Two GPU holders at once (a Basalt model and a ComfyUI render) shows as a warning: it's what makes renders slow.
- [ ] Sent in the full state (contract example, `contract.ts`, `Contract.kt` together); the phone's row reads it.
- [ ] Tests with fake engine answers.
