# The voice sense

How dictation's bars tell the user's voice from a noisy room: [Silero VAD](https://github.com/snakers4/silero-vad) v6 (VAD: voice activity detection), a small neural network that says how sure it is, 0 to 1, that each 0.032 s of sound is speech. Loudness alone couldn't: the user is somewhere loud most of the time.

Both halves work it out themselves, in plain arithmetic (`pc/src/voice-sense.ts`, the phone app's `VoiceSense.kt`): it's small enough that the usual library for it, ONNX Runtime, isn't worth its size in the phone app.

- `assets/silero-vad.bin`: the model's 309,121 numbers (32-bit, little-endian), in the order below. Both apps carry it.
- `example.pcm`, `example.json`: some speech (16 kHz, 16-bit; one of Windows' voices) and the official model's answer for each 512 samples of it. Both halves' tests read them.
- `make.py`: makes all three from the official model.

Tried on speech in noise (a fan's, music, clicks) up to 0.05 loud, with the speech at 0.12: it heard 96% of the speech and took none of the noise for it. Other people's voices it does take for speech, unless they're far quieter than the user's (`voice-level.ts`); there are seldom any.

## The numbers' order

| What                                                                                       | Numbers            |
| ------------------------------------------------------------------------------------------ | ------------------ |
| The pitches' waves (129 cosines, 129 sines)                                                | 258 × 256          |
| Layer 1: weights, bias                                                                     | 128 × 129 × 3, 128 |
| Layer 2 (steps of 2)                                                                       | 64 × 128 × 3, 64   |
| Layer 3 (steps of 2)                                                                       | 64 × 64 × 3, 64    |
| Layer 4                                                                                    | 128 × 64 × 3, 128  |
| The memory (an LSTM; gates in ONNX's order: in, out, forget, cell): weights for what's new | 512 × 128          |
| its weights for what it last gave                                                          | 512 × 128          |
| its bias                                                                                   | 512                |
| The last layer: weights, bias                                                              | 128, 1             |

The sound goes in as the last 64 samples of the chunk before, the chunk's 512, then the last 128 mirrored.

## Licence

Silero VAD: MIT License, Copyright (c) 2020-present Silero Team.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
