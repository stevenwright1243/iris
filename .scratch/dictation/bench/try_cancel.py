"""How much music cancel.py leaves, in dB below the voice, on a few pieces of
the corpus remade in parts (rooms.py), and how long it takes. Quick to try
settings with, before any speech model hears it.

    python try_cancel.py [pieces] [name=value ...]
"""
import sys
import time

import numpy as np

import cancel
import rooms

pieces = int(sys.argv[1]) if len(sys.argv) > 1 else 8
settings = {}
for arg in sys.argv[2:]:
    k, v = arg.split("=")
    settings[k] = eval(v)
ids = sorted(rooms.subset)
ids = ids[:: max(1, len(ids) // pieces)]


def db(x):
    return 10 * np.log10(np.mean(np.square(x)) + 1e-12)


for kind, level in (("song", 5), ("song", -5), ("tune", 0)):
    got = []
    for id_ in ids:
        voice, loud, ref = rooms.parts(id_, kind, level)
        began = time.perf_counter()
        out, told = cancel.cancel(voice + loud, ref, **settings)
        took = time.perf_counter() - began
        left = out - voice
        got.append((db(voice) - db(loud), db(voice) - db(left), took / len(voice) * 16000 * 15))
        if "-v" in sys.argv or pieces <= 4:
            print(id_, f"{len(voice) / 16000:.1f} s", {k: v for k, v in told.items() if k != "Y"}, [round(float(g), 2) for g in got[-1]])
    a = np.array(got)
    print(f"{kind} {level}: voice over music {a[:, 0].mean():.1f} dB, after {a[:, 1].mean():.1f} dB (worst {a[:, 1].min():.1f}), {a[:, 2].mean():.2f} s per 15 s", flush=True)
