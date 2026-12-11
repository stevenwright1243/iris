# Dictation bench: which model, and what to do about music

Status: running (2026-12-11)

The user's ask (2026-12-11): find the best model for Iris's dictation by test, with invented noises; and whether noise removal or voice isolation helps. **Special emphasis: music playing while they talk** (Discord seems to handle it exceptionally well). On the CPU, not the GPU; little RAM. They're open to just pausing the phone's media if that proves best, but want the test.

Iris's dictation today: [spec](../spec.md). Parakeet TDT 0.6B v2 Q8 in transcribe-cpp 0.6.0, 8 threads, no noise removal; the phone cancels the echo of what the phone itself plays.

## Known from the phone's log (2026-12-10 and 11)

- The phone playing on Bluetooth, its canceller on: the mic's quiet moments at 0.0005 to 0.014 of full scale. It works.
- This morning's noisiest dictations (quiet moments 0.08 to 0.15, the loudest 0.25 to 0.36; so about 0 to 5 dB): Android said **nothing was playing** on the phone. So the sound came from something else (perhaps Spotify on the PC's Pebble speakers): the phone has no copy of it, and pausing the phone's media wouldn't have helped. Ask the user where it came from.

## The bench

Sound and models are in `%LOCALAPPDATA%\Iris\bench` (big; not in the repo), the scripts here:

- `corpus.py`: made the test sound. 82 pieces of speech (read aloud; off the cuff; 35-60 s long; `dictations.json`, the user's kind of dictation in made-up voices), each quiet and in 13 noises (fan, crowd, clatter, TV, songs with singing, tunes without; the number is how many dB the voice is over the noise), music put through a made-up loudspeaker and room with a lag of 60-300 ms and clock drift; `ref/<ref>.wav` is the clean music, as its player has it. Plus noise with nobody speaking, and 150 of URGENT 2024's noisy speech. `manifest.jsonl` lists them.
- `hear.mjs`: one model over the wavs. `--wavs <folder>` for a folder of cleaned copies (same names), `--cond`, `--sets`.
- `score.py`: words wrong out of a hundred (WER) by condition, speed, memory, and each one against the first, with a 95% range.
- `out/*.jsonl` (in the bench folder): the answers.

## Stage 1: the models (this file's first thread)

`run-models.sh`, 16 models, about 6 minutes each. Results: `results-models.md`.

## Stage 2: music and noise removal (a thread of its own)

Model: v2 Q8 (the current one), then again with stage 1's winner if it differs. Start on a subset (every third piece of speech, the sets read, talk and mine), then run the promising ones on everything. The measure: WER on song, tune, tv, crowd and fan against the same model on the plain wavs, **and** that "quiet" isn't more than 0.3 points worse. "quiet" is also what pausing the music gets: the ceiling. A cleaner must take under about 0.5 s for 15 s of sound, on the CPU.

1. **With a copy of the music** (`ref/`): possible for what the phone itself plays (the phone does it already) and, unbuilt, for what the PC plays: the PC has a copy (its own loopback) and is the one that turns speech into text, so it could take its music out of the *phone's* mic too. Try (a) our own offline canceller: find the lag by cross-correlation (and the drift), then per frequency a weighted least-squares filter over the last 0.3 s or so of the copy, the weights from the speech's own loudness, repeated 2-3 times (as WPE does), in numpy; non-causal, so no settling time; (b) WebRTC's AEC3 (`pip install pywebrtc-audio`), whose known weakness is needing time to settle; (c) (a) followed by a blind cleaner on what's left.
2. **With no copy** (blind): GTCRN and DPDFNet (sherpa-onnx), DeepFilterNet3, RNNoise (a control), Alkove Focus (pip; with a saved voice; has a `strength`), VoxLock (sherpa-onnx; with a saved voice), MossFormerGAN or FRCRN (ClearerVoice), a vocals separator if one runs fast enough. For the saved voice: another recording of the same speaker (from `dl/*.parquet`, or the same Kokoro voice).
3. **Blending** the cleaned with the original (25, 50, 75% cleaned), which the research found is what helps when anything does; and picking between plain and cleaned by the model's own confidence (the tokens' `p`).
4. Louder for the engine: level normalisation, 0.25 s of silence before and after (`--pad 250`).

Not: Krisp's files out of Discord's folder (its licence), anything needing an account or the GPU, anything left running afterwards.

Results: `results-music.md`, a table and a plain verdict: what wins, by how much, what it would take to build into Iris, against pausing.

## Research (2026-12-11), in short

- **Models:** nothing published beats v2 on everything. Cohere Transcribe 2 Nano is best in noise (URGENT 9.82) and lightest, but takes no word list and has an open bug of blank answers ([Handy #2648](https://github.com/cjpais/Handy/issues/2648)); Parakeet Ultra beats v3 in noise (8.31 against 9.06 at 0 dB); Granite 5.0 470M is the most accurate on clean reading, no word list. Parakeet in transcribe-cpp 0.6.0 can take a third less RAM from a re-made file ([PR 282](https://github.com/handy-computer/transcribe.cpp/pull/282)).
- **Noise removal in front of a speech model mostly hurts** ([2512.17562](https://arxiv.org/abs/2512.17562), and "in none of 30 comparisons did a denoiser lower the word error rate", [ragleap](https://github.com/ragleap/ragleap-core/pull/853)); it helped blended with the original at 25% ([2607.11157](https://arxiv.org/html/2607.11157v1)) or by the model's confidence ([2602.20967](https://arxiv.org/html/2602.20967), on Parakeet v2 itself). Nobody has published Parakeet with music and singing.
- **With a copy of the music, cancelling helps enormously** (Google, at -10 dB: 80.5 wrong to 28.8 with a plain canceller, 17.8 with a neural one after it), but a live one needs sound to settle on.
- **Discord:** Krisp against noise, and echo cancelling against what Discord's own device plays, which may be what takes the music out ([a user without Krisp](https://www.reddit.com/r/discordapp/comments/1umnp2q/)).
- **A saved voice:** VoxLock takes other voices out of Parakeet's way (23.2 to 4.95), but is poor in loud noise (pink noise: 17.8 to 68.8 wrong).
