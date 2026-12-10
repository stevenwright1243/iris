# 01: Steam's virtual mic as a cable

**What to build:** prove on this PC that sound played into `Speakers (Steam Streaming Microphone)` comes out of `Microphone (Steam Streaming Microphone)`, and find its format. Parent spec: [spec.md](../spec.md).

**Status:** done (2026-12-09)

**Blocked by:** none

- [x] A tone played into the render end is heard at the capture end: `iris-picture mic-test [seconds]` plays a 440 Hz tone at -12 dB through the phone's path (`mic.rs`: Opus in 20 ms packets, one in 50 lost on purpose, decoded, buffered, WASAPI); ffmpeg recording `Microphone (Steam Streaming Microphone)` read a peak of -11.5 dB. Windows' default devices untouched.
- [x] Formats: the render end 48 kHz stereo 32-bit, the capture end 44.1 kHz mono 32-bit (Windows converts both ways). The delay through it wasn't measured; the buffer is 60 ms (with 40 ms, a 22 ms gap every few seconds; with 60, none in 11 s).
- [x] **Corrected after the user's trial (2026-12-09: "unusably bad" in Discord):** Windows doesn't convert between the two ends. Steam's driver hands the bytes on as they are, so a 1000 Hz tone came out at 459 Hz; the check above read only the level. Both ends must have one format, bits included (32 against 16 gave full-volume noise): 48 kHz, stereo, 16 bits, which `voice-mic.ps1 -SwitchOn` now sees to. Then 1000 Hz came out at 1000 Hz, at its own level.
- [x] The skips (3 cuts every 5 s): the phone sends 50.6 packets a second, not 50. The helper now plays a little faster to keep up instead of cutting, and holds more after running dry (up to 160 ms). 40 s of `mic-test` at that rate: no cuts, gaps or clicks.
- [ ] Whether it works with Steam closed: not tried (Steam was running; closing it needs the user's go-ahead). Vibepollo's guide says Steam must run.
