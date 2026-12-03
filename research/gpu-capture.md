# Capture at 60 fps while a game runs: Chromium's limits, and Apollo's way

Researched 2026-12-03 by two Opus research searchers, after the user found games choppy on the phone and anime smooth. The PC app's log showed Windows' capture handing over a steady ~32 frames a second at 4K, whatever played. The main session re-read Chromium's capture throttle and Electron issue #55180 itself. Inferences are marked as such.

## Summary

1. **The ~32 fps is Chromium's own throttle.** `DesktopCaptureDevice` lets capture use at most half of one core's time: `kDefaultMaximumCpuConsumptionPercentage = 50`, and the next capture waits `max(last_capture_duration * 100 / 50, requested_frame_duration)` (`content/browser/media/capture/desktop_capture_device.cc` at 156.0.8078.114, lines 86 and 1296; re-read). No switch changes it. A capture that takes ~15 ms gives a 30 ms period, about 33 fps.
2. **What takes the 15 ms:** by default each WGC frame is copied on the GPU, then read back with a blocking `Map` (which waits behind a game's GPU work), copied into CPU memory, and converted to I420 on the CPU, all inside the timed capture (WebRTC `wgc_capture_session.cc`). Others measured the same: friendspeak PR #35 (2026-10-02) "10 ms per capture gives 50 fps, 16 ms gives 32 fps"; Telinha PR #25 (2026-11-02) about 10 fps beside God of War on an RTX 3070.
3. **Electron 45.6.0 is Chromium 156.0.8078.114** (released 2026-12-01).
4. **Chromium's one GPU-resident route is `--enable-features=WebRtcAllowWgcUsingTexture`** (off by default, still off on main). The frame stays a texture (a shared handle into a SharedImage, no Map, no I420), so capture is nearly free and the throttle stops binding. It covers `getUserMedia` with `chromeMediaSource: 'desktop'`. Needs Windows 11 build 26100+ (this PC: 26300). Breakout box (`MediaStreamTrackProcessor` → `new VideoFrame` → `MediaStreamTrackGenerator`) keeps it on the GPU (RGB→NV12 on the GPU), and the Media Foundation encoder takes it without a CPU readback. Landed 2026-06-10 (e415f4b; crbug 40929600, "One copy desktop capture on Windows", Intel). Its risks:
   - **A GPU memory leak on exactly this setup:** electron/electron#55180 (open; Electron 45 / Chromium 156, build 26300, RTX 5080): the flag "keeps the main-process growth and additionally leaks in the GPU process on every delivered frame" (re-read). How much per frame isn't stated.
   - Frames going backwards under heavy game load (Telinha #39: 25 times in ~12 minutes); copying each frame fixed it but cut a real game from 27.4 to 11.1 fps (#46), so they turned the copy off.
   - Capture ends with no fallback if the GPU process restarts or the adapter changes. A thread-safety fix (2940b9d, 2026-11-24) isn't in 156.
   - Reports: sinal-app #49 reached 53 fps (AMD); noxa #253 turned it back off after a "capture_fps: 0" report (cause unconfirmed). No clean 4K60 before/after found.
5. **`ZeroCopyDesktopCapture` is not a GPU path:** it only skips one CPU copy, crashes when its pool fills in 156 (fixed on main 2026-12-02), and NVIDIA's encoder hangs on its frames (lan-screenshare #56).
6. **Even without the flag, every capture session leaks one frame-sized GPU buffer in the main process until it exits** (#55180: 15 MB per session at 1440p; reusing the hidden window doesn't help). The PC app starts a fresh capture for each viewer, so (inference) each opening of the picture leaves about 33 MB of video memory taken at 4K until the PC app restarts.
7. **GPU priority:** Chromium only raises its GPU process's CPU priority (`ABOVE_NORMAL_PRIORITY_CLASS`). Sunshine calls `D3DKMTSetProcessSchedulingPriorityClass` (REALTIME; HIGH on NVIDIA with hardware-accelerated GPU scheduling if `nvenc_realtime_hags` is off, for an NVIDIA freeze bug) plus `SetGPUThreadPriority(7)`, and asks for administrator. OBS uses HIGH with HAGS, REALTIME without. Telinha #25 (build 26300, HAGS on) got HIGH accepted without admin on Discord's main and GPU processes; no measured gain posted. (Inference: a higher priority shortens the blocking `Map`'s wait behind the game, so the default path's capture gets shorter and the throttle allows more frames.)

## Apollo's way: a native sender

- **Sunshine on Windows:** Desktop Duplication first, then WGC; the capture texture shared with the encoder's D3D11 device by a keyed mutex; colour conversion in HLSL shaders; NVENC through NVIDIA's SDK directly (`src/nvenc/`); the GPU priority above. Nothing touches the CPU.
- **Ready-made pieces for a helper process the PC app starts:**
  - **Rust + str0m** (MIT, sans-IO; NACK, TWCC, bandwidth estimation, key-frame requests): the only first-hand library choice found for exactly this job (Rubylight's `docs/webrtc-design.md`, 2026-10: "str0m wins on control"). Capture, NVENC and colour conversion are written by hand, as Sunshine does.
  - **GStreamer** (`d3d12screencapturesrc` → `nvh264enc` → `webrtcsink`, congestion control built in): least code, but a ~540 MB runtime, d3d12 elements called "a bit experimental" by their author, and webrtcsink doesn't know `nvd3d11h264enc`.
  - **FFmpeg** `ddagrab` + `h264_nvenc` + `-f whip`: no code, but no key-frame requests, no congestion control, and it expects an ICE-lite server.
  - **Pion** (Go) and **libdatachannel** (C++): send pre-encoded H.264, with no congestion control unless added (Pion bug #2424: every slice of a frame needs one RTP timestamp).
  - **Vibepollo's WebRTC** (GPL, NVENC passthrough, GPU priority): its 2.5 Mbps cap was fixed 2026-11-21 (6ce4010). Its code appears to stream a physical monitor when no virtual display is asked for (inference from `webrtc_stream.cpp`, untested), which suits the whole-LG model now; the phone app would speak its HTTP signalling. No frame-rate or delay reports.
- **Pitfalls with pre-encoded H.264 to the phone's libwebrtc:** Android advertises only `42e01f` and `640c1f` (level 3.1), matched by profile, so NVENC's High must be offered as profile 64 (inference); send SPS/PPS with every IDR; pace packets evenly over each frame; ~1200-byte payloads for Tailscale's 1280 MTU.

## Could not find

A glass-to-glass or 4K60-under-game-load measurement for any of these; the per-frame size of #55180's texture-flag leak; the comments on crbug 40929600; any rollout of the texture flag to Chrome stable; which privileges `D3DKMTSetProcessSchedulingPriorityClass` needs per Microsoft.
