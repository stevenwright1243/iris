# 03: The PC app's side of the mic

**What to build:** the phone says mic on or off; the PC app switches Windows' devices and tells the phone when the mic is arriving. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 02

- [ ] The message (mic on, mic off; then the PC's word that it's arriving) in `contract/`, `pc/src/contract.ts` and the phone's `data/Contract.kt` together, the protocol version raised.
- [ ] On: Windows' default mic becomes `Microphone (Steam Streaming Microphone)` and its speakers the Pebble, as `tools/voice/voice-mic.ps1` does with `CoreAudio.cs`; the ones before kept, and put back on off, when the viewer goes, and when the PC app starts after a crash with them still switched.
- [ ] Steam not running, or its device missing: the phone is told in words, nothing switched.
- [ ] Tests on a temporary data folder; `npm run typecheck`, `npm run lint`, `npm test`.
