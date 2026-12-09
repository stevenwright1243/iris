# 01: Steam's virtual mic as a cable

**What to build:** prove on this PC that sound played into `Speakers (Steam Streaming Microphone)` comes out of `Microphone (Steam Streaming Microphone)`, and find its format. Parent spec: [spec.md](../spec.md).

**Status:** done (2026-12-09)

**Blocked by:** none

- [x] A tone played into the render end is heard at the capture end: `iris-picture mic-test [seconds]` plays a 440 Hz tone at -12 dB through the phone's path (`mic.rs`: Opus in 20 ms packets, one in 50 lost on purpose, decoded, buffered, WASAPI); ffmpeg recording `Microphone (Steam Streaming Microphone)` read a peak of -11.5 dB. Windows' default devices untouched.
- [x] Formats: the render end 48 kHz stereo 32-bit, the capture end 44.1 kHz mono 32-bit (Windows converts both ways). The delay through it wasn't measured; the buffer is 60 ms (with 40 ms, a 22 ms gap every few seconds; with 60, none in 11 s).
- [ ] Whether it works with Steam closed: not tried (Steam was running; closing it needs the user's go-ahead). Vibepollo's guide says Steam must run.
