# Pie

Pie is the Iris phone app's dictation, as an app of its own. A floating mic button sits by the keyboard in any app: tap it (or hold it), speak, and the words are typed into the field.

**How it differs from Iris's dictation:** Iris sends the sound to the PC, which turns it into text. Pie does that on the phone, so it needs no PC and sends your speech nowhere. Things that live on the PC in Iris (your words to get right, the style, the speech model) are settings in Pie. A word it writes as another is put right the same way as in Iris, typed into the words box as `Melo = mellow`; but Pie has no card for it on a 3-second hold, since holding Pie's button is how you talk.

It needs Android 13 or later (an accessibility service can only type into a field from there).

## Build

Run these in `pie/`, one at a time (two Gradle builds fight over locks on Windows):

```
./gradlew ktlintFormat
./gradlew lintDebug
./gradlew ktlintCheck
./gradlew testDebugUnitTest
./gradlew assembleDebug
```

The APK is `app/build/outputs/apk/debug/pie-<version>-debug.apk`.

## Models

The speech models are too big for the app, so Pie downloads one when you ask (from Hugging Face), checks its SHA-256, and keeps it in the app's `noBackupFilesDir/models/` folder (not backed up: it can be fetched again). A download that stops carries on from where it was.

- Nano, 335 MB: faster, lighter.
- Nano Q8, 528 MB: the same model in more detail; on Arm processors maybe faster (the speed test tells).
- Full, 1.4 GB: most accurate in noise.

These are Cohere's Transcribe 2 (Apache 2.0), as the engine's makers publish them (`handy-computer` on Hugging Face). Measured on the PC in noise (`.scratch/dictation/bench/results-models.md`): Nano gets 21 words in a hundred wrong, the full one 16.

## The speech engine

[transcribe.cpp](https://github.com/handy-computer/transcribe.cpp) (MIT), the engine Iris's PC app uses, built for the phone by the NDK:

- `native/transcribe.cpp`: its source, a git submodule pinned to a release (`git submodule update --init` after cloning).
- `app/src/main/cpp/`: `CMakeLists.txt` builds it, always optimised, for the S24's processor features (`PIE_ARM_ARCH`), and `pie_speech.c` is the bridge Kotlin calls (`speech/NativeSpeech.kt`).
- `speech/NativeSpeechEngine.kt`: loads the model when you start speaking, uses one thread per fast core (at most 4), and lets the model go after 10 idle minutes.

The NDK and CMake versions are in `app/build.gradle.kts`; `android sdk install ndk/<version> cmake/<version>` puts them in place.

The screen's **speed test** hears 16.5 s of recorded speech (`app/src/main/assets/speed-test.pcm`, one of Windows' voices) with the picked model and says how long loading and hearing took.
