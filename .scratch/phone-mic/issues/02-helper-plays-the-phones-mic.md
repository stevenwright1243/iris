# 02: The picture helper plays the phone's mic

**What to build:** `iris-picture serve` receives an Opus stream from the viewer and plays it into Steam's virtual mic. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 01

- [ ] A third stream in the offer, audio from the viewer (`iris-mic`), so the phone can start and stop sending without a new offer.
- [ ] Its Opus frames decoded with `opus-pure` (a lost one concealed: `contiguous` false), about 40 ms buffered, then played by WASAPI into `Speakers (Steam Streaming Microphone)`; the device is opened when sound first arrives and closed after a while without any. The device's name read from a flag or the PC app's word, not hard-coded twice.
- [ ] Readings on stdout as the sound's are (packets, losses, level), so the PC app can tell when the mic is arriving.
- [ ] Tried with `viewer/main.js` sending a tone (Chromium's WebRTC, as the phone's would), heard at `Microphone (Steam Streaming Microphone)`.
- [ ] `cargo fmt --check`, `cargo clippy --release -- -D warnings`.
