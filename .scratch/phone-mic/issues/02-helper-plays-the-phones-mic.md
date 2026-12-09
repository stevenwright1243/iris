# 02: The picture helper plays the phone's mic

**What to build:** `iris-picture serve` receives an Opus stream from the viewer and plays it into Steam's virtual mic. Parent spec: [spec.md](../spec.md).

**Status:** done (2026-12-09), not tried with the phone

**Blocked by:** 01

- [x] A third stream in the offer, audio from the viewer (`iris-mic`, receive-only), so the phone can start and stop sending without a new offer.
- [x] `mic.rs`: Opus decoded with `opus-pure` (a gap concealed as one lost packet), 60 ms gathered before playing (see 01), more than 125 ms waiting cut back to 60, played by WASAPI into `Speakers (Steam Streaming Microphone)`; the device opened when the first packet comes and closed after 2 s without any. The name is one constant in `mic.rs` (the PC app names the capture end, a different device).
- [x] `senderStats` gains `mic`: true while the mic is arriving and playing; the log has a 5 s line of the mic's packets, losses, runs dry, cuts and peak.
- [x] Tried with `viewer/main.js` (`MIC_TONE=1`: answered send-only with no track, a tone put on the sender 3 s later, as the phone will): heard at `Microphone (Steam Streaming Microphone)` at -11.9 dB (sent at -12), `mic` turned true. Chromium sent bursts (9 cuts as the tone started, 3 more about 2 s later, then none; the same on two runs), so each cut skips some sound; watch the cuts in the log when the phone tries it.
- [x] `cargo fmt --check`, `cargo clippy --release -- -D warnings`.
