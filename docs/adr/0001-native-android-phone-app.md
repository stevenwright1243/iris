# The phone app is native Kotlin, separate from the stream

Hermit Purple drew its controls on the PC, on Apollo's phone-sized virtual display, and the phone only ran Artemis. Two pains came from that: the PC can't open the phone's keyboard, and the controls can't reflow when the window is resized, split or rotated, because they are part of a video. Iris takes the controls out of the video into an app of its own on the phone, which talks to the PC app over Tailscale; the PC's live picture stays with the host and stock Artemis. The user chose a native Kotlin app with Jetpack Compose (2026-12-01).

## Considered options

- **A responsive web app served by the PC app** (optionally wrapped with Capacitor): the LLM council's pick, since it stays in TypeScript and needs no Android toolchain. The user chose native instead, for an app that behaves like a real Android app.
- **A fork of Artemis** with Iris built in: rejected; a large Java/C++ upstream to merge forever.
- **An app embedding Moonlight's streaming core**: rejected as the riskiest and largest piece of work.

## Consequences

- Two languages: TypeScript in the PC app (keeping Hermit Purple's Win32 code), Kotlin on the phone. What the two exchange needs one written definition both sides follow.
- Hermit Purple's phone view code (web) doesn't carry over to the phone; its PC-side code does.
- The phone app needs Android Studio, Gradle and its own checks.
