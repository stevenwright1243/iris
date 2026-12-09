# 03: The PC app's side of the mic

**What to build:** the phone says mic on or off; the PC app switches Windows' devices and tells the phone when the mic is arriving. Parent spec: [spec.md](../spec.md).

**Status:** done (2026-12-09), not tried in the app

**Blocked by:** 02

- [x] `picture-mic.json` (`{type: "mic", on}`, from the viewer) and `senderStats`' `mic` (from the helper) in `contract/` and `pc/src/contract.ts`; the phone's `Contract.kt` side comes with 04. Both are additions an older app ignores, so the protocol version stays 1.
- [x] On: `voice-mic.ps1 -SwitchOn -VirtualMic 'Microphone (*Steam Streaming Microphone)'` (`pc/src/phone-mic.ts`) makes Steam's mic the default and the Pebble the speakers, keeping the ones before in `voice-devices.json`; `-Restore` with the same name puts them back on off, when the viewer goes, when the PC app quits, and when it starts (in case it ended with them switched), only while Steam's mic is still the default, so it never undoes AudioRelay's Voice. Switches run one at a time, in order.
- [x] Steam not running: started hidden (`-silent`); its device missing: the script exits 2 and the viewer gets a notice saying why.
- [x] Tests (`server-phone-mic.test.ts`, `phone-mic.test.ts`); `npm run typecheck`, `npm run lint`, `npm test`. `-SwitchOn` not run for real (it would switch the user's devices mid-use); `-Restore` run with Steam's mic not the default left everything alone.
