"""Blends cleaned wavs with the sound as it was: m-wav/<name>-25 and so on.

    python m-blend.py <name> [<name> ...] [--over <folder of m-wav to blend with, not the plain>]
"""
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

B = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
args = sys.argv[1:]
over = B / "wav"
if "--over" in args:
    at = args.index("--over")
    over = B / "m-wav" / args[at + 1]
    del args[at : at + 2]
for name in args:
    for file in (B / "m-wav" / name).glob("*.wav"):
        y, _ = sf.read(file, dtype="float32")
        x, _ = sf.read(over / file.name, dtype="float32")
        late = {"rnnoise": 320}.get(name, 0)
        y = np.pad(y[late:], (0, late))
        for keep in (25, 50, 75):
            d = B / "m-wav" / f"{name}-{keep}"
            d.mkdir(exist_ok=True)
            z = keep / 100 * y + (1 - keep / 100) * x
            sf.write(d / file.name, (np.clip(z, -1, 1) * 32767).astype(np.int16), 16000)
    print(name)
