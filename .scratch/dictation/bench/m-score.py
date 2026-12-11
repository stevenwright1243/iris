"""score.py's answers for stage 2: words wrong out of a hundred, only over the
wavs every file named has, the first being the plain one.

    python m-score.py <out.jsonl> [<out.jsonl> ...] [--by set]
"""
import json
import os
import sys
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import jiwer
import numpy as np
from whisper_normalizer.english import EnglishTextNormalizer

DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
normal = lru_cache(None)(EnglishTextNormalizer())
by_set = "--by" in sys.argv
files = [a for a in sys.argv[1:] if a.endswith(".jsonl") or (not a.startswith("--") and a != "set")]
files = [f if f.endswith(".jsonl") else str(DATA / "out" / f"{f}.jsonl") for f in files]
asked = {}
for line in open(DATA / "manifest.jsonl", encoding="utf-8"):
    m = json.loads(line)
    if m["set"] not in ("nobody", "urgent"):
        asked[m["name"]] = m


def rows(file):
    out = {}
    for line in open(file, encoding="utf-8"):
        r = json.loads(line)
        m = asked.get(r["name"])
        if not m:
            continue
        ref, hyp = normal(m["text"]), normal(r["text"])
        got = jiwer.process_words(ref, hyp or "nothing_heard")
        out[r["name"]] = (
            got.substitutions + got.deletions + (got.insertions if hyp else 0),
            len(ref.split()),
            m,
            got.insertions if hyp else 0,
        )
    return out


all_ = {Path(f).stem: rows(f) for f in files}
first = next(iter(all_))
# What's compared: the wavs each has, against the first's same wavs.
conds = list(dict.fromkeys(m["cond"] for m in asked.values()))
wide = max(map(len, all_)) + 2


def line_of(name, mine, base):
    names = [n for n in mine if n in base]
    by = defaultdict(lambda: [0, 0, 0])
    for n in names:
        for key in (mine[n][2]["cond"], "music" if mine[n][2].get("ref") else "other"):
            by[key][0] += mine[n][0]
            by[key][1] += mine[n][1]
            by[key][2] += base[n][0]
    return by


shown = [c for c in conds if any(m[2]["cond"] == c for r in all_.values() for m in r.values())]
common = [k for k in all_[first] if all(k in r for r in all_.values())]
if by_set:
    for s in ("read", "talk", "mine", "long"):
        print(s)
        for name, r in all_.items():
            got = {k: v for k, v in r.items() if v[2]["set"] == s and k in common}
            by = line_of(name, got, all_[first])
            print(f"  {name:{wide}}" + "".join(f"{c}: {100 * by[c][0] / by[c][1]:.1f}  " for c in shown if by[c][1]))
else:
    here = [c for c in shown if any(all_[first][k][2]["cond"] == c for k in common)]
    print(f"{len(common)} wavs in all of them")
    print(" " * wide + "".join(f"{c:>9}" for c in here) + "    music")
    for name, r in all_.items():
        by = line_of(name, {k: r[k] for k in common}, all_[first])
        music = by["music"]
        print(
            f"{name:{wide}}"
            + "".join(f"{100 * by[c][0] / by[c][1]:9.1f}" for c in here)
            + (f"{100 * music[0] / music[1]:9.2f}" if music[1] else "")
        )
    # How sure: resampled by piece of speech.
    for name, r in list(all_.items())[1:]:
        by = defaultdict(lambda: [0, 0])
        quiet = defaultdict(lambda: [0, 0])
        for k in common:
            m = r[k][2]
            into = quiet if m["cond"] == "quiet" else by if m.get("ref") else None
            if into is not None:
                into[m["id"]][0] += r[k][0] - all_[first][k][0]
                into[m["id"]][1] += r[k][1]
        said = []
        for what, got in (("music", by), ("quiet", quiet)):
            if not got:
                continue
            p = np.array(list(got.values()), float)
            rng = np.random.default_rng(0)
            draws = [100 * s[:, 0].sum() / s[:, 1].sum() for s in (p[rng.integers(0, len(p), len(p))] for _ in range(2000))]
            said.append(f"{what} {100 * p[:, 0].sum() / p[:, 1].sum():+.2f} ({np.percentile(draws, 2.5):+.2f} to {np.percentile(draws, 97.5):+.2f})")
        print(f"{name:{wide}}against {first}: " + "   ".join(said))
