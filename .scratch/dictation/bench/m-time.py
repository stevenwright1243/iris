"""How long cancel.py takes, and how much memory, on 15 s and on a minute."""
import sys
import time

import numpy as np
import psutil

import cancel
import rooms

for name in ("read-5764-299665-0014", "long-367-130732"):
    x = rooms.load(rooms.DATA / "wav" / f"{name}__song_0.wav")
    r = rooms.load(rooms.DATA / "ref" / f"{name}__song.wav")
    cancel.cancel(x[:80000], r[:80000])
    wall, cpu = [], []
    for _ in range(5):
        a, b = time.perf_counter(), time.process_time()
        cancel.cancel(x, r, **{k: eval(v) for k, v in (s.split("=") for s in sys.argv[1:])})
        wall.append(time.perf_counter() - a)
        cpu.append(time.process_time() - b)
    print(f"{len(x) / 16000:.1f} s of sound: {min(wall):.2f} to {np.median(wall):.2f} s, {np.median(cpu):.2f} s of processor time, {psutil.Process().memory_info().peak_wset / 1e6:.0f} MB at most")
