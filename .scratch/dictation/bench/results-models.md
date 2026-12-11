# Stage 1: which speech model

Status: done (2026-12-11). How it was tested: [plan.md](plan.md). Music: [results-music.md](results-music.md).

## The verdict

1. **Cohere Transcribe 2 (the full one, Q4) is the most accurate by far in noise:** 15.7 words wrong in a hundred, against 26.1 for today's Parakeet v2, and the same in a quiet room (3.4). It takes about 0.8 s for 15 s of speech, against 0.4, and 1.8 GB of RAM at most, against 1.6.
2. **Cohere Transcribe 2 Nano, Q4, is the light one:** 20.8 in noise, today's speed, and under half the RAM (0.7 GB at most). A little worse in quiet (4.0).
3. **Today's model loses whole dictations:** of 120 clean pieces of 1 to 40 s, it gave nothing at all for two (26 and 29 s long), every time. A quarter second of silence either side only moves which ones. Parakeet Ultra lost four; both Coheres none, so Nano's reported bug ([Handy #2648](https://github.com/cjpais/Handy/issues/2648)) didn't show here.
4. **Neither Cohere takes the list of words, and it doesn't matter:** a rule that takes "silly tavern" for SillyTavern gets 199 (Cohere 2) and 183 (Nano) of 247 right; Parakeet v2 with the list and the rule, 161.

All of it is made-up rooms, and made-up voices for the user's own kind of dictation. URGENT 2024's noisy speech, which isn't ours, agrees: 12.5 (v2), 9.9 (Nano Q4), 8.3 (Cohere 2).

## The table

Words wrong out of a hundred. The number after a noise is how many dB the voice is over it; "noisy" is all 13 noises together.

| Model                     | quiet | fan 0 | crowd 5 | clatter 0 | tv 10 | song 5 | song 0 | URGENT | noisy    | peak RAM, MB | 15 s of speech, s |
| ------------------------- | ----- | ----- | ------- | --------- | ----- | ------ | ------ | ------ | -------- | ------------ | ----------------- |
| Parakeet v2, Q8 (today's) | 3.4   | 24.2  | 18.0    | 9.7       | 20.2  | 13.1   | 35.8   | 12.5   | 26.1     | 1610         | 0.37              |
| **Cohere 2, Q4**          | 3.4   | 17.9  | 9.0     | 5.0       | 7.9   | 8.1    | 17.6   | 8.3    | **15.7** | 1790         | 0.79              |
| **Cohere 2 Nano, Q4**     | 4.0   | 20.0  | 14.2    | 7.3       | 13.7  | 10.5   | 25.1   | 9.9    | **20.8** | 730          | 0.33              |
| Cohere 2 Nano, Q8         | 3.8   | 19.2  | 13.8    | 6.9       | 13.7  | 10.0   | 25.2   | 10.4   | 20.9     | 950          |                   |
| Parakeet Ultra, Q8        | 4.2   | 24.2  | 16.0    | 8.5       | 9.8   | 12.0   | 29.8   | 11.7   | 22.1     | 1460         |                   |
| Underdog Bark 3.0 Pro, Q8 | 3.9   | 24.7  | 16.0    | 8.7       | 8.9   | 12.6   | 30.4   | 12.6   | 22.1     | 1760         |                   |
| Orukeet, Q8               | 4.1   | 25.6  | 17.1    | 9.3       | 16.0  | 13.5   | 32.4   | 12.0   | 24.4     | 1730         |                   |
| Granite 5.0 470M, Q8      | 3.7   | 22.2  | 19.1    | 9.6       | 17.0  | 15.3   | 33.2   | 13.4   | 25.3     | 820          |                   |
| Parakeet v2, Q4           | 4.0   | 23.9  | 18.5    | 9.5       | 22.0  | 13.1   | 36.7   | 12.6   | 26.7     | 1470         |                   |
| Nemotron Labs Unified, Q8 | 5.2   | 27.4  | 19.2    | 10.3      | 16.7  | 14.0   | 35.0   | 14.5   | 26.8     | 1460         |                   |
| Parakeet v3, Q8           | 4.2   | 26.7  | 17.9    | 9.5       | 28.3  | 14.2   | 33.4   | 12.6   | 27.0     | 1760         |                   |
| Parakeet Unified, Q8      | 3.5   | 24.8  | 21.9    | 10.2      | 20.4  | 14.2   | 36.2   | 13.3   | 27.3     | 1430         |                   |
| Parakeet 110M, Q8         | 5.9   | 36.8  | 27.0    | 15.5      | 23.4  | 23.2   | 46.2   | 17.1   | 33.7     | 710          |                   |
| Canary 180M, Q8           | 9.0   | 41.7  | 43.1    | 23.5      | 48.8  | 30.4   | 68.1   | 33.9   | 47.0     | 1180         |                   |
| Moonshine streaming, Q8   | 11.1  | 52.6  | 43.0    | 24.7      | 37.8  | 37.5   | 65.4   | 22.9   | 48.0     | 1060         |                   |

Against today's, over all the noise: Cohere 2 9.9 points better (95% range 8.4 to 11.5), Nano Q4 5.1 (4.1 to 6.2). Qwen3 0.6B was stopped a third of the way through: four times slower than today's, and no better.

The three timed were timed alone, with the PC quiet; more threads than 8 make no difference. The other models' peaks were taken beside other work. The peak is while hearing a 60 s dictation; between dictations it's 1.25 GB (v2), 1.6 (Cohere 2) and 0.5 (Nano). Iris gives it all back after 10 idle minutes.

## Also found

- **Don't tell Cohere the language is English:** given a crowd and nobody speaking, it then repeats itself ("I was like, I was like"), where left alone it writes a line of the French it heard in the crowd's recording.
- **With nobody speaking over a song, every model writes lyrics.** Over fans and tunes none but Parakeet v2 wrote anything, and that was "Ah."
- **The "um"s:** Cohere's own "clean" style does no better than Iris's rules.
- **The word list** is worth 45 of Parakeet's 266 words, and costs nothing in noise.
- **Cohere 2 and DPDFNet8 at 75%** (results-music.md), on six of the conditions: music 7.4 to 5.4, a TV 20.5 to 11.1, quiet unchanged.

## To switch

`tools/get-speech-model.ps1` and `pc/src/real-speech-engine.ts` name the model's file: `cohere-transcribe-2.0-Q4_K_M.gguf` (1.4 GB) or `cohere-transcribe-2.0-nano-Q4_K_M.gguf` (335 MB), from `handy-computer` on Hugging Face (Apache 2.0). Then the rule for words written apart (`withWords` in `dictation-text.ts`), no word list for a model that doesn't take one, and a dictation the engine cuts short ("run output truncated") keeping what it got.
