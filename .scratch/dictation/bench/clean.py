"""Cleans the corpus with one cleaner, into m-wav/<name>/ of the bench folder
(same file names), for hear.mjs --wavs.

    python -u clean.py <cleaner> [--as <name>] [--all] [--cond a,b] [--set k=v ...]

Without --all, only the subset (every third piece of speech). A cleaner is a
function in cleaners.py: clean(sound, about, **settings) -> sound, where
`about` is the manifest's line; cleaners.py's `ONE_AT_A_TIME` names those that
use many threads by themselves. Carries on where it stopped.
"""
import argparse
import json
import os
import sys
import time
from multiprocessing import Pool

import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument("cleaner")
ap.add_argument("--as", dest="name")
ap.add_argument("--all", action="store_true")
ap.add_argument("--cond", default="quiet,song 10,song 5,song 0,song -5,tune 5,tune 0")
ap.add_argument("--set", nargs="*", default=[])
ap.add_argument("--jobs", type=int, default=8)


def work(job):
    import cleaners

    cleaner, about, settings, out = job
    x, _ = sf.read(str(cleaners.DATA / "wav" / f"{about['name']}.wav"), dtype="float32")
    began = time.perf_counter()
    y = np.asarray(getattr(cleaners, cleaner)(x, about, **settings), np.float32)
    took = time.perf_counter() - began
    y = np.pad(y[: len(x)], (0, max(0, len(x) - len(y))))
    tmp = out + ".part"
    sf.write(tmp, (np.clip(y, -1, 1) * 32767).astype(np.int16), 16000, subtype="PCM_16", format="WAV")
    os.replace(tmp, out)
    return took, len(x) / 16000


def main():
    import cleaners
    import rooms

    a = ap.parse_args()
    conds = a.cond.split(",")
    settings = {}
    for each in a.set:
        k, v = each.split("=")
        settings[k] = eval(v)
    folder = cleaners.DATA / "m-wav" / (a.name or a.cleaner)
    folder.mkdir(parents=True, exist_ok=True)
    jobs = []
    for m in rooms.manifest:
        if m["cond"] in conds and (a.all or m["id"] in rooms.subset):
            out = folder / f"{m['name']}.wav"
            if not out.exists():
                jobs.append((a.cleaner, m, settings, str(out)))
    took = secs = 0
    if a.cleaner in cleaners.ONE_AT_A_TIME or a.jobs == 1:
        results = map(work, jobs)
        pool = None
    else:
        os.environ["OPENBLAS_NUM_THREADS"] = "1"
        pool = Pool(a.jobs)
        results = pool.imap_unordered(work, jobs)
    for n, (t, s) in enumerate(results, 1):
        took += t
        secs += s
        if n % 50 == 0 or n == len(jobs):
            print(f"{n} of {len(jobs)}: {took / secs * 15:.2f} s for each 15 s", flush=True)
    if pool:
        pool.close()
        pool.join()
    print("Cleaned.", flush=True)


if __name__ == "__main__":
    main()
