# 04: The resources row

**What to build:** a row on the phone's main screen (a `BannerRow`, like T3 Code's and Hermit Purple's) showing what the AI stack holds now: the RTX 5090's memory, RAM and CPU in use, and which engines hold them, including a model running on the CPU (the user's ask, 2026-12-05). Tapping opens each engine's line and the Stop AI button. Parent spec: [spec.md](../spec.md).

**Status:** built (2026-12-05, phone app 0.58.0), not tried on the phone

**Blocked by:** 01, 05

- [x] The PC app reads it every 5 s while a phone is connected (`pc/src/ai-watch.ts`): nvidia-smi's total, Windows' RAM in use, the processor's use (Node's count of the cores' busy time), each running engine's processes' RAM (their working sets, now in the process list), and each engine's own answer (`holdsGpu`: Basalt's models loaded or loading, ComfyUI's PyTorch memory above 2 GB; `busy`: rendering or answering).
- [x] An engine on the CPU (llama.cpp CPU) shows as "on the CPU", with the RAM it holds and whether it's answering.
- [x] Two engines holding the GPU at once (a Basalt model and a ComfyUI render) shows as a warning in place of the usage line: it's what makes renders slow.
- [x] Sent in the full state as `resources` (contract `full-state-resources.json`, `contract.ts`, `Contract.kt`); none without a stack file or a phone watching.
- [x] The phone's row (`AiBanner.kt`, under Hermit Purple's): the chip icon; GPU, RAM and CPU in use; who holds what. Opened: a bar for each (red past 90%), a line per engine, and Stop AI (the grid tile's tap, which asks first when something's at work). Its words are worked out in `AiCard.kt`.
- [x] Tests: the PC's reading with fake engines (`server-stop-ai.test.ts`), the phone's words (`ProjectsViewModelTest`).
