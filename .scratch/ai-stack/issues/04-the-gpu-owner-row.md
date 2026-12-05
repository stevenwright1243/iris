# 04: The GPU owner row

**What to build:** a row on the phone's main screen (a `BannerRow`, like T3 Code's and Hermit Purple's) saying who holds the RTX 5090 now: a Basalt model (named), ComfyUI (rendering, or models cached), something else (with the memory in use, and the app in focus when it's full screen, e.g. a game), or nobody. Parent spec: [spec.md](../spec.md).

**Status:** needs-triage (waits on the user's go-ahead)

**Blocked by:** 01

- [ ] The PC app works it out every few seconds while the phone is connected: each running GPU engine's `holdsGpu` (`basalt-models`: a model loaded or loading; `comfyui`: a job in `/queue`, or `torch_vram_total` well above its empty level), then nvidia-smi's total against `gpuOwner.nobodyBelowMiB`.
- [ ] Two owners at once (e.g. a Basalt model and a ComfyUI render) is shown as a warning: it's what makes renders slow.
- [ ] Sent in the full state (contract example, `contract.ts`, `Contract.kt` together); the phone's row reads it. Design the row with the user first (a mock).
- [ ] Tests with fake engine answers.
