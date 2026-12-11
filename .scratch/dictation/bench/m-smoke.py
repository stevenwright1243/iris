"""Each cleaner over one recording: does it work, how long does it take, does its
answer line up with the sound that went in? Keeps every download in the bench
folder."""
import os
import sys
import time

import numpy as np

import cleaners

os.environ.setdefault("HF_HOME", str(cleaners.DATA / "m-hf"))
import rooms

x = rooms.load(rooms.DATA / "wav" / "read-7105-2340-0008__song_0.wav")
q = rooms.load(rooms.DATA / "wav" / "read-7105-2340-0008__quiet.wav")
about = next(m for m in rooms.manifest if m["name"] == "read-7105-2340-0008__song_0")
for name in sys.argv[1:]:
    try:
        clean = getattr(cleaners, name)
        clean(x[:48000], about)
        began = time.perf_counter()
        y = clean(x, about)
        took = time.perf_counter() - began
        z = np.asarray(clean(q, about))
        n = min(len(z), len(q))
        c = np.fft.irfft(np.fft.rfft(z[:n], 2 * n) * np.conj(np.fft.rfft(q[:n], 2 * n)))
        j = int(np.abs(c).argmax())
        print(f"{name}: {took / len(x) * 16000 * 15:.2f} s per 15 s, {len(y)} of {len(x)} samples, {j if j < n else j - 2 * n} late, rms {np.std(x):.3f} to {np.std(y):.3f}, quiet {np.std(q):.3f} to {np.std(z):.3f}", flush=True)
    except Exception as e:
        print(name, "FAILED", repr(e)[:500], flush=True)
