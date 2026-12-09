# 01: Steam's virtual mic as a cable

**What to build:** prove on this PC that sound played into `Speakers (Steam Streaming Microphone)` comes out of `Microphone (Steam Streaming Microphone)`, and find its format. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** none

- [ ] A tone played into the render end (`iris-picture` gains a test subcommand, or a throwaway tool in the scratchpad) is heard at the capture end (its level read, as `tools/voice/record-relay.ps1` reads the Virtual Mic's with ffmpeg). Without changing Windows' default devices, so it can run while the user works.
- [ ] Both ends' mix format (rate, channels) and the delay through it, written here.
- [ ] Whether it works with Steam closed: only with the user's go-ahead to close Steam; otherwise left as a note.
