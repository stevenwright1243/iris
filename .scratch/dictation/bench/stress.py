"""Looks for blank and cut-off answers (Cohere Nano's open bug, Handy #2648):
clean speech cut to many lengths, very quiet, very loud, with long silences
around it, or starting mid-word. Makes stress/*.wav and stress.jsonl in the
bench folder; hear.mjs runs it with --manifest stress.jsonl --wavs <stress>.
"""
import json
import os
from pathlib import Path

import numpy as np
import soundfile as sf

DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
RATE = 16_000
OUT = DATA / "stress"
OUT.mkdir(exist_ok=True)

quiet = [json.loads(l) for l in open(DATA / "manifest.jsonl", encoding="utf-8")]
quiet = [q for q in quiet if q["cond"] == "quiet"]
long_ = [q for q in quiet if q["set"] == "long"]
short = [q for q in quiet if q["set"] in ("mine", "talk")]
rng = np.random.default_rng(0)
lines = []


def add(name, cond, x, text=""):
    sf.write(OUT / f"{name}.wav", (np.clip(x, -1, 1) * 32767).astype(np.int16), RATE)
    lines.append({"name": name, "id": name, "set": cond, "cond": cond, "text": text, "terms": [], "secs": round(len(x) / RATE, 2)})


def load(q):
    return sf.read(DATA / "wav" / f"{q['name']}.wav", dtype="float32")[0]


# Every length from 1 to 40 s, at odd numbers of samples.
for n in range(120):
    x = load(long_[n % len(long_)])
    secs = 1 + n * 39 / 119
    length = int(secs * RATE) + int(rng.integers(0, 2000))
    start = int(rng.integers(0, max(1, len(x) - length)))
    add(f"length-{n:03}", "length", x[start : start + length])
for n, q in enumerate(short[:40]):
    x = load(q)
    hush = 1.5e-4 * rng.standard_normal(3 * RATE).astype(np.float32)
    add(f"faint-{n:02}", "faint (a 20th as loud)", x * 0.05, q["text"])
    add(f"clipped-{n:02}", "clipped (4 times)", x * 4, q["text"])
    add(f"before-{n:02}", "3 s of silence before", np.concatenate([hush, x]), q["text"])
    add(f"after-{n:02}", "3 s of silence after", np.concatenate([x, hush]), q["text"])
with open(DATA / "stress.jsonl", "w", encoding="utf-8") as f:
    for line in lines:
        f.write(json.dumps(line) + "\n")
print(len(lines))
