# 04: The phone's mic button sends the mic

**What to build:** the zoom pad's mic button turns the phone's mic on and off over the picture's connection, in call mode. Parent spec: [spec.md](../spec.md).

**Status:** built (phone app 0.68.0, 2026-12-09), not tried on the phone

**Blocked by:** 03

- [x] The answer takes the PC's `iris-mic` stream (`micMid`: the offer's one receive-only audio section) as send-only with no track; on, the sender gets a mic track (`createAudioSource`: the audio device module's `VOICE_COMMUNICATION` with Android's echo cancelling where there is one); off, none; no new offer either way. The stereo edit of the answer leaves the mic's section alone (mono at WebRTC's usual rate).
- [x] `RECORD_AUDIO` asked on the first tap; refused, a snackbar says why and the button stays off.
- [x] `PhoneMicService`, a foreground service of type `microphone` (`FOREGROUND_SERVICE_MICROPHONE`), started from the tap (the view model follows the session's `micOn`), stopped on off and when the picture's run ends; Android refusing it turns the button back off.
- [x] Call mode while the service runs: `MODE_IN_COMMUNICATION`, back to normal after. The call's device picked, as Discord does: Bluetooth (BLE, then SCO), wired or USB headphones, else the loudspeaker (phone app 0.68.1).
- [x] Found in the user's trial of 0.68.0 (2026-12-09), on Bluetooth headphones: Spotify and the PC's sound went silent (still "playing") while the mic was on, and came back after. 0.68.0 only moved the call off the earpiece, never picking the headphones, so Android suspended their music profile with nothing in its place. Fixed in 0.68.1 by picking them: sound then goes mono over the headphones' call profile, with their mic, as in a Discord call. Not tried yet.
- [x] The user's ask (2026-12-09), phone app 0.68.2: the call's device picked again whenever a device comes or goes while the mic is on, and never a Bluetooth device whose name starts with "DEA" (`CallDevice.kt`'s `NEVER_PICKED`; the loudspeaker when it's the only one, the other headphones when there are two). Not tried yet. Android offers only its active Bluetooth headset for calls, so with DEA the active one, the other headphones aren't seen; and whether DEA's music keeps playing during the call (on the loudspeaker) is to be seen.
- [x] Lit while on; its dot (and its label, "starting" / "on") only once `senderStats.mic` says it's arriving.
- [x] While the mic is on, going out of sight (screen off, another app) keeps the call; turning the mic off then ends it. A new opening asks for the mic again first.
- [x] AudioRelay's Voice switch moved beside it (the pad's empty middle cell) until 05.
- [ ] Echo tried by the user: Discord's voices played on the phone mustn't come back through the mic. If they do, the PC's sound played as a call too while on (a second audio device module), noted here.
- [x] `./gradlew lintDebug`, `ktlintCheck`, `testDebugUnitTest`; the APK sent to the phone.
