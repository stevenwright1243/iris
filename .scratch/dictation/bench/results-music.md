# Stage 2: music and noise removal

Status: done (2026-12-11). The plan is [plan.md](plan.md)'s stage 2.

## The verdict

1. **With a copy of the music, take it out with our own canceller** ([cancel.py](cancel.py)). Music goes from 27.6 words wrong in a hundred to **4.4**; no music at all gets 3.4. It beats every blind cleaner and every change of model by far.
2. **It doesn't beat pausing the music, but it's within a point of it** (4.4 against 3.4), and for the user's own kind of dictation there's nothing between them (2.0 against 2.1).
3. **With no copy, DPDFNet8 blended 75% cleaned, 25% as it was**: music 27.6 to 18.4, and crowd, fan and TV better too, with quiet no worse. Worth having for sound Iris has no copy of, but it doesn't make loud songs usable (49 wrong at -5 dB).
4. **The PC's dictation now may be hurting itself.** It uses Chromium's canceller, which is WebRTC's AEC3; AEC3 made music _worse_ here (18.9 to 31 wrong at its best), as it quiets the voice along with the music. That was AEC3's Python package, not Chromium: try it there before changing anything.

All of this is made-up rooms. The canceller's numbers especially are a best case until it's tried on real recordings.

## The table

Words wrong out of a hundred (WER), v2 Q8, the whole corpus (82 pieces of speech). The number after a noise is how many dB the voice is over it. "music" is the six song and tune columns together.

|                                   | quiet   | song 10 | song 5 | song 0 | song -5 | tune 5 | tune 0 | music    | tv 5 | crowd 0 | fan 0 | seconds for 15 s |
| --------------------------------- | ------- | ------- | ------ | ------ | ------- | ------ | ------ | -------- | ---- | ------- | ----- | ---------------- |
| Plain                             | 3.4     | 7.3     | 13.1   | 35.8   | 71.1    | 10.6   | 27.6   | 27.6     | 48.5 | 42.0    | 24.2  | none             |
| **Our canceller** (with the copy) | **3.4** | 4.0     | 4.0    | 4.5    | 5.6     | 3.8    | 4.1    | **4.35** |      |         |       | 0.8              |
| **The same, quick settings**      | **3.4** | 3.8     | 3.9    | 4.5    | 6.1     | 3.8    | 4.3    | **4.40** |      |         |       | **0.36**         |
| DPDFNet8, 75% cleaned (blind)     | 3.5     | 5.8     | 9.6    | 20.5   | 49.2    | 8.0    | 17.1   | 18.4     | 29.9 | 35.8    | 20.8  | 2.9              |
| DPDFNet8, 50%                     | 3.5     | 5.7     | 10.3   | 22.4   | 52.7    | 8.0    | 18.6   | 19.6     | 36.2 | 35.0    | 21.0  | 2.9              |
| DPDFNet8, all cleaned             | 3.8     | 6.7     | 11.6   | 25.8   | 52.0    | 9.3    | 19.4   | 20.8     | 33.9 | 48.3    | 27.6  | 2.9              |
| DPDFNet2, 75%                     | 3.5     | 6.0     | 11.2   | 23.3   | 51.7    | 8.4    | 19.1   | 20.0     | 36.2 | 36.6    | 21.9  | 1.1              |
| _Another model, plain:_ Nano      | 3.8     | 6.1     | 10.0   | 25.2   | 62.6    | 9.5    | 20.2   | 22.3     | 38.6 | 35.9    | 19.2  | none             |
| Nano, DPDFNet8 75%                | 3.9     | 5.9     | 8.4    | 18.9   | 42.1    | 7.7    | 16.1   | 16.5     | 23.4 | 33.4    | 20.2  | 2.9              |
| Ultra, DPDFNet8 75%               | 4.0     | 5.7     | 10.2   | 19.9   | 44.6    | 9.1    | 17.6   | 17.8     | 20.6 | 34.0    | 20.5  | 2.9              |
| Nano, our canceller               | 3.8     | 4.1     | 4.4    | 4.6    | 5.6     | 4.0    | 4.5    | 4.5      |      |         |       | 0.8              |
| Ultra, our canceller              | 4.2     | 4.2     | 4.5    | 4.8    | 5.5     | 4.1    | 4.5    | 4.6      |      |         |       | 0.8              |

Against plain, on music: our canceller 23.2 points better (95% range 19.3 to 27.0); DPDFNet8 at 75% 9.2 better (7.8 to 10.6). On quiet: no difference for the first (it left all 82 alone, given a song that wasn't in them), 0.07 worse for the second (-0.15 to +0.31).

With our canceller the model hardly matters, so music is no reason to leave v2.

The seconds are one thread's, measured while stage 1 was running, so rough. DPDFNet's are over the 0.5 s limit, but it works as the sound arrives, so it could run while the user talks (a fifth of one thread).

## The rest, on the subset

25 pieces (every third), where plain music is 18.9 and quiet 4.2. One without a blend is wholly cleaned.

| Cleaner                                            | music               | quiet | seconds for 15 s |
| -------------------------------------------------- | ------------------- | ----- | ---------------- |
| Our canceller                                      | 4.0                 | 4.2   | 0.8              |
| Our canceller, then DPDFNet8 at 25%                | 3.8 (nothing in it) | 3.8   | 3.7              |
| AEC3, with the copy                                | 45.0                | 43.4  | 0.1              |
| AEC3, the copy lined up for it and already settled | 30.8                | 4.5   | 0.2              |
| DPDFNet8, DPDFNet4, DPDFNet2                       | 12.4, 13.0, 15.2    | 4.4   | 2.9, ?, 1.1      |
| GTCRN                                              | 24.7                | 3.8   | 0.5              |
| Spleeter (a vocals separator)                      | 26.9                | 4.4   | 0.5              |
| VoxLock, with a saved voice                        | 27.1                | 4.0   | 2.9              |
| DeepFilterNet3                                     | 28.4                | 3.5   | 0.7              |
| RNNoise                                            | 39.0                | 4.2   | 0.6              |
| Alkove Focus, with a saved voice                   | 44.4                | 2.8   | 1.9              |

- **Blending** (25 and 50%) turns those that harm into ones that do nothing much: at best 2 points better than plain (DeepFilterNet3 and VoxLock at 50%). Only DPDFNet gains by it.
- **A saved voice:** VoxLock is very good against a TV's voices (tv 5: 23.3 to 6.3) and bad at everything else (fan 0: 17.3 to 53). Focus takes the voice out with the noise.
- **Picking by the model's sureness** between plain, DPDFNet8 and its half blend: 12.6, no better than the half blend every time (12.1). Picking perfectly would get 10.3.
- **Louder** (18.7) and **0.25 s of silence either side** (19.6): no help.
- **Too slow to test:** UVR's vocals model (12.7 s for 15 s of sound), FRCRN (21 s), MossFormerGAN (longer still).
- DPDFNet did nothing for URGENT's published noisy speech (12.5 to 12.6), so its gain may be partly this corpus's.

## The canceller's awkward cases

Song at 0 dB, the subset, words wrong:

| Case                                                                     | Without | With                                     |
| ------------------------------------------------------------------------ | ------- | ---------------------------------------- |
| The lag jumps 90 ms mid-sentence                                         | 22.0    | 4.4                                      |
| The phone moves about                                                    | 22.9    | 6.1                                      |
| The music stops halfway                                                  | 16.1    | 3.5                                      |
| Stereo speakers, a copy of each side                                     | 23.3    | 4.7                                      |
| Stereo speakers, one copy of both                                        | 23.3    | 5.6                                      |
| A TV talking as well                                                     | 24.0    | 8.2                                      |
| The mic turning itself up and down                                       | 20.3    | 6.3                                      |
| The wrong song's copy, or silence                                        | 21.5    | 21.5 (it sees that, and leaves it alone) |
| The lag jumps twice within 2 s (how much music is left, not words wrong) | -1.4 dB | 0 to 3 dB: barely helps                  |

It knows whether the copy is in the recording: music that's there scores 14 to 250, music that isn't 3.5 to 8.4 ([m-sure.py](m-sure.py)); the line is at 10. What makes it work while the user talks is counting the moments where the voice is loud for less, and lining the clocks up to a millionth: without the first it leaves 5 dB more music, without the second as much again.

Not tried: real recordings; the phone's own canceller and its `VOICE_COMMUNICATION` sound (which may be too altered for ours); a loudspeaker's "sound enhancements"; two people's music at once.

## What building it into Iris would take

It can only ever reach **what the PC plays**, whether the user dictates on the PC or on the phone beside it. Music the phone itself plays stays with the phone's canceller: Android gives an app a copy of other apps' sound only after a screen-recording prompt, every time.

Before any of that, about an hour: **record a few real dictations** with Spotify on the Pebble speakers (the phone's mic, the PC's mic, and the PC's loopback at once) and run `cancel.py` on them. If real rooms keep most of the gain, build:

1. **The copy:** `iris-picture` already captures the PC's sound (`sound.rs`). Keep the last couple of minutes' worth while a dictation is on, at 16 kHz, both sides, in memory only.
2. **The canceller, in Rust:** about 300 lines, the quick settings (two rounds, no allowance for moving: as accurate here, and under the 0.5 s limit; the fuller settings if real phones move enough to need them). It gets the dictation and the copy, and gives back the cleaned sound, before the speech engine. Search lags up to a couple of seconds rather than 0.6, since the phone's sound crosses the network.
3. **The PC's own mic:** Chromium's `echoCancellation: 'all'` and `autoGainControl` off, so ours gets the plain sound.
4. Later, maybe: **DPDFNet8** through sherpa-onnx (a 15 MB model) at 75%, as the sound arrives, for what Iris has no copy of.

**Pausing** is much less work, and a point better, but only helps when Iris knows what's playing: the morning of 2026-12-11's noisiest dictations had nothing playing on the phone.

## To run it again

The scripts are here; the sound, models and answers are in `%LOCALAPPDATA%\Iris\bench` (`m-*`, and `out\m-*.jsonl`). `clean.py` cleans the corpus with a cleaner from `cleaners.py`, `m-hear.sh` has the model hear it, `m-score.py` scores it against plain (`python m-score.py v2-q8 m-ours-final`), `try_cancel.py` and `m-awkward.py` measure the canceller in decibels in a minute. `m-run1.sh` to `m-run7.sh` are what was run.
