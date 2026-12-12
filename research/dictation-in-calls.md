# Research: dictation during a phone call, and HeliBoard

Date: 2026-12-11. For Pie (`pie/`, the standalone dictation app) and the user's question: can dictation keep working during a normal cellular call, and should the HeliBoard keyboard be built into Pie or stay its own app? HeliBoard is cloned to `C:\AI\HeliBoard` (its own T3 project, upstream untouched).

## Summary

1. **During a cellular call, Android silences every ordinary app's mic, keyboards included.** Only one non-privileged path is let through: **an accessibility service recording with the `VOICE_RECOGNITION` source** while its process is "on top" (bound and the screen awake). This is how Pie already records (`PhoneMic.kt`), so Pie's design is the right one for calls.
2. **A keyboard (IME) gets no exception in a cellular call**, only in RTT (real-time text) calls. So building dictation into a HeliBoard fork would _not_ work during calls, unless the same app is also an accessibility service (the rule goes by the app's uid).
3. **Tried on the emulator (Android 17, fake cellular call):** Gboard's mic records (not silenced) with no call. In a call, Gboard refuses up front with "Microphone already in use" and never starts recording. Samsung's voice input says "can't use voice input while on a call" (user report, S21). HeliBoard's own mic key only switches to one of those, so it inherits their refusal. A throwaway probe app (section 5) confirmed the rule itself: in the call, an ordinary app screen and a voice keyboard were **silenced**; with the probe's accessibility service on, both its accessibility button and its voice keyboard were **allowed**.
4. **Untested and only the S24 can answer:** whether Samsung's audio hardware actually passes the mic to an accessibility service during a cellular call, whether muting the call silences it too, and whether the screen going off at the ear (proximity sensor) ends the "on top" state.
5. **HeliBoard: keep it as its own, unmodified app.** Its mic key switches to whatever installed keyboard declares a voice mode. Pie can declare one (a voice-mode keyboard that records in Pie's own process, so the accessibility rule still covers it) and get HeliBoard's mic key without a fork. A fork means GPL-3, NDK 28, about one upstream release a month to merge, and a stalled precedent (WhisperBoard).

---

## 1. Android's rule (AOSP source)

`frameworks/av/services/audiopolicy/service/AudioPolicyService.cpp`, `updateUidStates_l()`, main branch fetched 2026-12-11 ([gitiles](https://android.googlesource.com/platform/frameworks/av/+/refs/heads/main/services/audiopolicy/service/AudioPolicyService.cpp)). Read in this session, not only reported:

- The call gate, for every app: `return !(isInCall && !canCaptureCall) && ...` with `canCaptureCall = recordClient->canBypassConcurrentPolicy` (CAPTURE_AUDIO_OUTPUT or the newer bypass permission, both `signature|privileged`). `isInCall` is `AUDIO_MODE_IN_CALL`, a cellular call. VoIP calls (`MODE_IN_COMMUNICATION`, Discord) are looser: an app is blocked only while the call's own app is recording.
- Accessibility service: "For accessibility service allow capture if: ... OR Is on TOP AND the source is VOICE_RECOGNITION or HOTWORD". `isA11yOnTop()` is true when any accessibility service's process state is from `PROCESS_STATE_TOP` to `PROCESS_STATE_BOUND_FOREGROUND_SERVICE`; Android binds them with `BIND_FOREGROUND_SERVICE_WHILE_AWAKE`.
- Current keyboard: "For current InputMethodService allow capture if: A RTT call is active AND the source is VOICE_RECOGNITION". Otherwise the default rule, which the call gate blocks.
- The assistant (role holder, with CAPTURE_AUDIO_HOTWORD) is let through when _any_ accessibility service is on top. One S24 owner said voice typing worked in calls on a colleague's S24 but not theirs ([r/AndroidQuestions](https://www.reddit.com/r/AndroidQuestions/comments/m4inoi/), 2024); this rule may be why. Unconfirmed.
- Docs agree: [Sharing audio input](https://developer.android.com/media/platform/sharing-audio-input), in a call: "The call always receives audio. The app can capture audio if it is an accessibility service." CDD 5.4.5 [C-1-1] requires devices to allow an accessibility service capturing with `VOICE_RECOGNITION`.
- [AOSP concurrent capture](https://source.android.com/docs/core/audio/concurrent): during a call "device selection and pre processing should always be driven by the voice call", so Pie would hear the call's own mic processing, not its own settings.

## 2. Evidence from other apps

- Fairphone 4, 2022 ([axet call-recorder MR !39](https://gitlab.com/axet/android-call-recorder/-/merge_requests/39)): from an accessibility service, the "Voice Recognition channel" recorded the user's side of a cellular call; "Voice Line and Mic did record only silence". Matches the source.
- Cube ACR's [FAQ](https://cubeacr.app/faq.html) tells Android 10+ users to pick "voice recognition (software)" with its accessibility "App Connector" on. Its troubleshooting covers "you hear only yourself", which implies the user's own voice comes through.
- No first-hand Samsung S2x report either way for an accessibility service in a cellular call. One S23 FE report of distorted Cube ACR audio (One UI 6.1, unclear which side).
- Mute, speakerphone and Bluetooth leave the phone in `MODE_IN_CALL`, so the rule is the same. What the mute switch does to the app's mic is Samsung's audio code; one user said muting didn't help Google voice typing, which is blocked anyway.
- No route through Shizuku or ADB: the bypass permissions are `signature|privileged`. Root (making the app privileged) is the only other way (BCR's approach).

## 3. HeliBoard

- **Mic key:** `LatinIME.java:1246` calls `RichInputMethodManager.switchToShortcutIme`, which switches to the first voice-mode keyboard Android reports (`getShortcutInputMethodsAndSubtypes`). HeliBoard has no `RECORD_AUDIO` permission and no recogniser. The key is hidden when no voice keyboard is found. On the emulator it stayed hidden for Google's speech-services voice keyboard, which declares no language. Dictate's notes report the same with an untagged voice mode ("HeliBoard hid its mic key").
- **Maintainer's stance:** not against built-in voice. Draft PR [#2743](https://github.com/HeliBorg/HeliBoard/pull/2743) (Aug–Oct 2026) would call Android's speech service (no recogniser of its own), off by default ("I'm not happy about adding permissions, but this seems to be genuinely useful").
- **Known issues:** [#1547](https://github.com/HeliBorg/HeliBoard/issues/1547) (always picks Google's voice input), [#1772](https://github.com/HeliBorg/HeliBoard/issues/1772) (voice keyboard opens and closes, re-reported on Android 17, 2026-11-15), [#1832](https://github.com/HeliBorg/HeliBoard/issues/1832) (S24+ with FUTO: keyboard collapses, field loses focus).
- **How voice keyboards are built** (FUTO Voice Input, WhisperIME, Transcribro, Sayboard, Dictate): a keyboard service with one subtype `android:imeSubtypeMode="voice"`, `isAuxiliary="true"`, `overridesImplicitlyEnabledSubtype="true"` and a language; it inserts the text and calls `switchToPreviousInputMethod()` (WhisperIME waits about 100 ms first, or "some apps, e.g. WhatsApp, do not accept the committed text"). Most also ship a speech recognition service.
- **Forks with speech inside:** [WhisperBoard](https://github.com/david-digitis/WhisperBoard) (whisper.cpp, later Parakeet; +1,569 lines, mostly new files) has not merged upstream since 2026-03-01 (366 commits behind). [LeanType](https://github.com/LeanBitLab/LeanType) keeps voice in a separate APK it calls over AIDL.
- **Fork upkeep:** GPL-3.0; ndk-build with NDK 28.0.13004108; AGP 9.1.1, Kotlin 2.4.0, targetSdk 37, minSdk 21; releases v3.7 to v4.3-beta2 between 2026-03-01 and 2026-11-15.
- **A cost of Pie's accessibility route:** Google Pay began blocking payments around 2026-11-12 while an accessibility service not marked `isAccessibilityTool` is on ([r/androiddev](https://www.reddit.com/r/androiddev/comments/1xvwgyq/), 2026-11-14; Wispr Flow hit too; Google Wallet on Samsung reported unaffected).

## 4. The emulator

Set up 2026-12-11: Android Emulator 37.3, AVD `medium_phone` on the Android 17 Google Play image (`system-images/android-37.0/google_apis_playstore/x86_64`, 4 GB RAM). Start with `android emulator start medium_phone`; always pass `-s emulator-5554` to `adb`, since another device (`cm01_se`) may be connected. Useful commands:

- `adb -s emulator-5554 emu gsm call 5551234`, then `emu gsm accept 5551234` (a cellular call, `MODE_IN_CALL`); `emu gsm cancel 5551234` hangs up.
- `adb -s emulator-5554 shell dumpsys audio`, section `RecordActivityMonitor`: each recording's app, source and `silenced:` flag, which shows Android's decision even when the mic hears nothing.
- `settings put secure show_ime_with_hard_keyboard 1` shows the on-screen keyboard (the AVD pretends a hardware keyboard is attached).

What it can't show: Samsung's audio hardware and One UI's own rules. The S24 is the final test.

## 5. The probe app (2026-12-12)

A throwaway app, "Mic Probe" (`io.github.stevenwright1243.micprobe`, built in a session scratchpad, not kept in the repo). It records 4 s the way Pie does (`VOICE_RECOGNITION`, `setPrivacySensitive(false)`) from three places: its own screen (test 1), an accessibility service's on-screen Probe button (test 2), and a voice-mode keyboard (test 3, what HeliBoard's mic key opens). Each result records the call state, whether the accessibility service is on, and Android's own verdict (`AudioRecordingConfiguration.isClientSilenced`). The emulator's mic was the PC's (`-allow-host-audio`), which picked up little: -77 dB, the same in every allowed run.

| Test, on the emulator                | Call             | Accessibility service | Result   |
| ------------------------------------ | ---------------- | --------------------- | -------- |
| 1 app screen                         | none             | off                   | allowed  |
| 1 app screen                         | cellular (`gsm`) | off                   | SILENCED |
| 3 voice keyboard                     | cellular         | off                   | SILENCED |
| 2 accessibility button               | cellular         | on                    | allowed  |
| 3 voice keyboard (same app as the 2) | cellular         | on                    | allowed  |

So a voice keyboard inside Pie (the HeliBoard hookup) would work in calls, as long as Pie's accessibility service is on. Sent to the S24 by Taildrop for the same tests in a real call, muted and unmuted.

## 6. Muting the call while dictating (2026-12-12, a trial)

The user's ask: in a phone call, mute them while they dictate, as Discord is on the PC. A non-dialer app has one switch for it, `AudioManager.setMicrophoneMute` (needs only `MODIFY_AUDIO_SETTINGS`; AudioService on AOSP main checks nothing else). Telecom takes the change as the call's own mute (`MUTE_EXTERNALLY_CHANGED`, so the dialer shows Muted), except in an emergency call, which it unmutes. The other routes are closed: `InCallService.setMuted` needs the default dialer, a system app or a paired watch's app (`MANAGE_ONGOING_CALLS`); the CALL_COMPANION role is gone; Samsung's call notification has no Mute button.

The risk: Qualcomm's reference audio HAL blanks every input stream while the mic is muted (`audio_hw.c`, `in_read`), not only the call's, so the dictation may hear silence too. Samsung's HAL is closed, and no report either way was found. Iris 0.97.0 (branch `try/call-mute`) mutes in `MODE_IN_CALL` only, unless the user muted already, and unmutes when the recording ends. Test on the S24: call voicemail on speaker, dictate, play it back. If Iris says it heard no sound, the HAL silences it too.
