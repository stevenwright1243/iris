"""Makes this folder's files from the official Silero VAD (see README.md).

    python make.py <silero_vad_v6.onnx> <speech.wav>

The .onnx is the one in the faster-whisper package (faster_whisper/assets);
the .wav is any few seconds of speech, 16 kHz, one channel, 16-bit. Needs
numpy, onnx and onnxruntime.
"""

import json
import sys
import wave
from pathlib import Path

import numpy as np
import onnx
import onnxruntime
from onnx import numpy_helper

here = Path(__file__).parent
CHUNK, CONTEXT = 512, 64

model, speech = sys.argv[1:]
parts = {t.name: numpy_helper.to_array(t) for t in onnx.load(model).graph.initializer}

# The model's numbers, one after another, in the order README.md gives.
bias = parts["onnx::LSTM_211"].reshape(2, 512).sum(axis=0)
order = [parts["encoder.feature_extractor.forward_basis_buffer"]]
for n in range(4):
    order += [parts[f"encoder.conv_layers.{n}.weight"], parts[f"encoder.conv_layers.{n}.bias"]]
order += [parts["onnx::LSTM_209"], parts["onnx::LSTM_210"], bias]
order += [parts["decoder.conv1d.weight"], parts["decoder.conv1d.bias"]]
numbers = np.concatenate([p.ravel() for p in order]).astype("<f4")
(here / "assets").mkdir(exist_ok=True)
numbers.tofile(here / "assets" / "silero-vad.bin")

# An example: some speech, and what the official model makes of it.
with wave.open(speech) as w:
    assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2)
    sound = np.frombuffer(w.readframes(CHUNK * 120), dtype="<i2")
sound = sound[: len(sound) // CHUNK * CHUNK]
sound.tofile(here / "example.pcm")
session = onnxruntime.InferenceSession(model, providers=["CPUExecutionProvider"])
h = c = np.zeros((1, 1, 128), dtype=np.float32)
before = np.zeros(CONTEXT, dtype=np.float32)
speaking = []
for chunk in (sound.astype(np.float32) / 32768).reshape(-1, CHUNK):
    given = np.concatenate([before, chunk])[None]
    said, h, c = session.run(None, {"input": given, "h": h, "c": c})
    speaking.append(round(float(said[0]), 4))
    before = chunk[-CONTEXT:]
(here / "example.json").write_text(json.dumps({"speaking": speaking}) + "\n", newline="\n")
print(len(numbers), "numbers,", len(speaking), "chunks")
