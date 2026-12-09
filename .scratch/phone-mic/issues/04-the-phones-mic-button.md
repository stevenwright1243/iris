# 04: The phone's mic button sends the mic

**What to build:** the zoom pad's mic button turns the phone's mic on and off over the picture's connection, in call mode. Parent spec: [spec.md](../spec.md).

**Status:** ready-for-agent

**Blocked by:** 03

- [ ] The answer takes the PC's `iris-mic` stream as send-only with no track; on, the sender gets the mic's track; off, none (no new offer either way).
- [ ] `RECORD_AUDIO` asked on the first tap, with a line saying why; refused, the button says so.
- [ ] A foreground service of type `microphone` (with `FOREGROUND_SERVICE_MICROPHONE`), started from the tap while the page shows, stopped on off and when the picture ends; theater and picture-in-picture keep it.
- [ ] Call mode while on: `MODE_IN_COMMUNICATION`, the loudspeaker as the communication device (not the earpiece), back to normal on off. The audio source `VOICE_COMMUNICATION` with echo cancelling.
- [ ] The button lit only when the PC says the mic is arriving; a word under it otherwise (starting, no Steam, refused).
- [ ] Echo tried by the user: Discord's voices played on the phone mustn't come back through the mic. If they do, the PC's sound played as a call too while on (a second audio device module), noted here.
- [ ] `./gradlew lintDebug`, `ktlintCheck`, `testDebugUnitTest`; the APK sent to the phone.
