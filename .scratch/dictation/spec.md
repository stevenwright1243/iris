# Dictation: speak instead of typing, on the phone and the PC

Status: built, not tried by the user

The user's ask (2026-12-10): something like the Wispr Flow app inside Iris. Tap (or hold), speak, and the words go into whatever text field is in use, in any app on the phone and any program on the PC. The PC turns the speech into text.

## How it works for the user

**On the phone:** a round mic button floats by the keyboard whenever one is up over a text field (never for passwords, numbers or phone numbers).

- Tap it, speak, tap ✓ (✕ drops it). Or hold it 0.3 s (it buzzes): the same, with what the phone's playing paused until ✓ or ✕ (the user's ask, 2026-12-12, a second at first, 0.3 s from 2026-12-13; it replaced push-to-talk). To drag the button, move the finger at once: still for 0.3 s, it's a hold. Paused by the media keys, as a headset's button does: Android 17 ignores volume changes and audio focus from an app with no screen showing, which the accessibility service is (`MediaPause.kt`).
- Hold it on for 3 s in all (a longer buzz) and it's a word for the dictionary instead (the user's ask, 2026-12-17: "Mello", a friend, came out "mellow", and "CUA" came out "Kua"): the dictation the hold began is dropped, and a card opens on the keyboard with two boxes, **Write it as** ("Melo") and **When dictation writes** ("mellow", which may be left empty for a word that's only spelt or capitalised its own way). Add sends it to the PC; the button says "Added" for a moment. From then on every "mellow" is written "Melo", on the phone and the PC: the user's choice over swapping only a capitalised "Mellow", since the engine can't tell the name from the mood.
- Drag it anywhere; it stays at that edge and height. Dragged down onto the keyboard, it's gone until the keyboard next opens.
- The text goes in where the cursor is. If the app won't take it, it's on the clipboard, and the button says so.
- If the PC can't be reached, the speech is kept: tap to try again.
- Settings › Dictation: the switch, and the words to get right, a line each; one added from the card with what's heard in its place shows as `Melo = mellow`, and can be typed that way too.

**On the PC:** hold Ctrl+Win, speak, let go. Tapped twice, it's hands-free until Ctrl+Win again. Esc drops it. Alt+Shift+Z pastes the last one again. A small bar at the foot of the screen shows it listening: grey until the mic is open, then coloured. The tray's menu turns it off.

**On both:** "um"s and stutters go; "new line" and "new paragraph" work when said on their own; "press enter" at the end presses it. And one style for both, picked in the phone's Settings (the user's ask, 2026-12-10, from Wispr Flow's): formal, casual (no commas, nor the last full stop) or very casual (no capitals, and no marks but question marks).

**In a Discord call** on the PC (the user's ask, 2026-12-10): not muted, the user is muted while they speak and unmuted after, so the call doesn't hear it; muted already, they stay so. A phone that drops out of reach is taken for done after 3 s, so it never leaves them muted. (`discord-hush.ts`, through Discord's local API.)

## How it's built

- **The speech engine** (`pc/src/speech-engine.ts`): Cohere's Transcribe 2 (Q4) in transcribe-cpp, the Handy dictation app's engine (T3 Code uses it too), on the processor alone, so it never waits on a game or the AI stack. It runs in a child process, started when the user begins to speak (0.3 s) and ended after 10 idle minutes; about 1.6 GB of RAM meanwhile. Measured on this PC (9950X3D, 8 threads): 5 s of speech in 0.26 s, 15 s in 0.79 s, 45 s in 2.3 s. The user's pick (2026-12-11) over NVIDIA's Parakeet v2, the first one, after [a test of 16](bench/results-models.md): in noise it gets 16 words in a hundred wrong where Parakeet got 26; and Parakeet now and then wrote nothing at all. `tools/get-speech-model.ps1` fetches the model.
- **The user's words** (`dictationWords`) are written as the user writes them, however the engine split them ("silly tavern"); and given to the engine, if its model takes words (Transcribe 2 doesn't: transcribe.cpp's docs for it say a word list or a context prompt is ignored, checked 2026-12-17). So a word the engine writes as another ("mellow" for "Melo") is put right after it, by rule: its line in the list names what's heard in its place (`Melo = mellow, mello`), and each of those is swapped for the word wherever it stands. The card's Add is one command (`addDictationWord`), so the PC adds to the list as it is at that moment and the phone needn't hold a copy.
- **The card** (`DictionaryCard.kt`) is a second window of the accessibility service's, which, unlike the button's, takes the keyboard; the button is away while it's open.
- **Tidying** is plain rules (`dictation-text.ts`).
- **The phone** streams the speech to `/dictate` as it's spoken ([contract/README.md](../../contract/README.md)), so there's nothing left to upload at the end. The button, the mic and the typing are all Iris's one accessibility service's, which the user switched on for split screen. It types through Android 13's input connection for accessibility services, as a keyboard would, so it needn't be the keyboard.
- **What's playing out loud** on the device dictated on is taken out of what the mic hears, as Discord does (the user's pick over pausing it, 2026-12-10; tried on the phone with music on Bluetooth, and kept): the phone's own echo canceller (a call's kind of recording, only while something plays, not on wired headphones nor in a call; a switch in Settings › Dictation) and Chromium's on the PC (`echoCancellation: 'all'`). Noise removal stays off, which [makes speech engines mishear](https://arxiv.org/abs/2512.17562v1).
- **The PC's keys** are looked at 25 times a second rather than hooked (`push-to-talk.ts` says why).

## Chosen, and why (research of 2026-12-10)

| Choice               | Pick                                                         | Why                                                                                                                                                                                             | Runner-up                                                                                                            |
| -------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Model                | Cohere Transcribe 2, Q4 (2026-12-11; Parakeet TDT v2 before) | The most accurate in noise of 16 tested here; as good as any in quiet; loses no dictations ([results](bench/results-models.md))                                                                 | Cohere Transcribe 2 Nano: under half the RAM and twice the speed, but 21 words in a hundred wrong in noise to its 16 |
| Tidying              | Rules                                                        | No clean-up model runs under a second on the CPU, and the small ones lose or invent words                                                                                                       | An LLM pass on Basalt, when the GPU is free                                                                          |
| Typing on the phone  | Accessibility input connection, then paste                   | Types at the cursor and reads nothing; setting the field's text replaces all of it and garbles some apps ([Dictate #314](https://github.com/DevEmperor/DictateKeyboard/issues/314))             | Being a keyboard                                                                                                     |
| Putting it in, on PC | Clipboard and Ctrl+V, then the clipboard put back            | One piece, which every program takes                                                                                                                                                            | Typing it (used when the clipboard holds files)                                                                      |
| Ready-made apps      | None                                                         | [Handy](https://github.com/cjpais/Handy) on the PC and [Dictate](https://github.com/DevEmperor/DictateKeyboard) on the phone do much of this; two more apps, and a second accessibility service | Those                                                                                                                |

Wispr Flow itself wasn't taken apart: its docs and the open-source apps above cover how it works.

## Left out

- Wispr's backtrack ("at 2, actually 3"), styles per app and command mode: they need a language model. So does telling "Melo" from "feeling mellow" by the sentence around it (offered to the user as a later trial, 2026-12-17; not taken up).
- Languages other than English.
- A history: nothing dictated is kept on either side beyond the last one, in memory.
- Pausing the phone's music while dictating: it's taken out of what the mic hears instead.
