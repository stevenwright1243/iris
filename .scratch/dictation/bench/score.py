"""Scores the dictation bench's answers (hear.mjs): words wrong out of every
hundred (word error rate, WER), by condition.

Run: <bench venv>\\python.exe score.py <out.jsonl> [<out.jsonl> ...] [--sets a,b] [--json file]
The first one is what the others are compared with (a 95% range of the
difference, from resampling the speech).
"""
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import jiwer
import numpy as np
from whisper_normalizer.english import EnglishTextNormalizer

DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
normal = EnglishTextNormalizer()
args = sys.argv[1:]


def option(name):
    if f"--{name}" in args:
        at = args.index(f"--{name}")
        value = args[at + 1]
        del args[at : at + 2]
        return value
    return None


sets = option("sets")
save = option("json")
manifest = option("manifest") or "manifest.jsonl"
asked = {}
for line in open(DATA / manifest, encoding="utf-8"):
    each = json.loads(line)
    each["ref"] = normal(each["text"])
    if not sets or each["set"] in sets.split(","):
        asked[each["name"]] = each


def wrong(ref, hyp):
    if not ref:
        return len(hyp.split()), 0, len(hyp.split())
    got = jiwer.process_words(ref, hyp if hyp else "nothing_heard")
    if not hyp:
        return len(ref.split()), len(ref.split()), 0
    return (
        got.substitutions + got.deletions + got.insertions,
        len(ref.split()),
        got.insertions,
    )


def read(file):
    rows, memory = {}, {}
    for line in open(file, encoding="utf-8"):
        row = json.loads(line)
        if row["name"] == "_memory":
            memory = row
        elif row["name"] in asked:
            each = asked[row["name"]]
            e, n, i = wrong(each["ref"], normal(row["text"]))
            rows[row["name"]] = {**each, **row, "e": e, "n": n, "i": i}
    return rows, memory


def wer(rows):
    n = sum(r["n"] for r in rows)
    return 100 * sum(r["e"] for r in rows) / n if n else float("nan")


all_ = {Path(f).stem: read(f) for f in args}
conds = list(dict.fromkeys(a["cond"] for a in asked.values() if a["set"] != "nobody"))
wide = max(map(len, all_)) + 1
table = {}
print(f"{'':{wide}}" + "".join(f"{c.replace('clatter', 'clat').replace('urgent', 'urg'):>8}" for c in conds) + "    noisy   terms  made up")
for name, (rows, _m) in all_.items():
    by = defaultdict(list)
    for r in rows.values():
        by[r["cond"]].append(r)
    noisy = [r for r in rows.values() if r["cond"] not in ("quiet", "urgent") and r["set"] != "nobody"]
    mine = [r for r in rows.values() if r["terms"]]
    right = sum(t in r["text"] for r in mine for t in r["terms"])
    total = sum(len(r["terms"]) for r in mine)
    nobody = [r for r in rows.values() if r["set"] == "nobody"]
    made = sum(len(r["text"].split()) for r in nobody)
    table[name] = {c: round(wer(by[c]), 2) for c in conds} | {"noisy": round(wer(noisy), 2)}
    print(
        f"{name:{wide}}"
        + "".join(f"{wer(by[c]):8.1f}" for c in conds)
        + f"{wer(noisy):9.2f}  {right:3}/{total:<4} {made:4} words"
    )

print("\nBy kind of speech (quiet / noisy):")
kinds = [k for k in dict.fromkeys(a["set"] for a in asked.values()) if k not in ("nobody", "urgent")]
for name, (rows, _m) in all_.items():
    cells = []
    for k in kinds:
        q = wer([r for r in rows.values() if r["set"] == k and r["cond"] == "quiet"])
        z = wer([r for r in rows.values() if r["set"] == k and r["cond"] != "quiet"])
        cells.append(f"{k} {q:.1f}/{z:.1f}")
    blank = sum(1 for r in rows.values() if r["n"] and not r["text"].strip())
    problems = sum("problem" in r for r in rows.values())
    print(f"{name:{wide}} " + "   ".join(cells) + f"   blank {blank}, errors {problems}")

print("\nSpeed and memory:")
for name, (rows, m) in all_.items():
    near = [r["ms"] for r in rows.values() if 13 < r["secs"] < 17]
    long_ = [r["ms"] for r in rows.values() if r["secs"] > 38]
    about = f"{np.median(near):6.0f} ms for 15 s, {np.median(long_):6.0f} ms for 45 s" if near and long_ else ""
    print(f"{name:{wide}} {about}   {m.get('peakMB')} MB at most, loads in {m.get('loadMs')} ms, takes words: {m.get('knows')}")

first, (base, _m) = next(iter(all_.items()))
if len(all_) > 1:
    print(f"\nAgainst {first}, all noisy ones (points of WER, 95% range; below 0 is better):")
    for name, (rows, _m) in list(all_.items())[1:]:
        # Resampled by piece of speech: one speaker's conditions go together.
        by = defaultdict(lambda: [0, 0])
        for key, r in rows.items():
            if key in base and r["n"] and r["cond"] != "quiet":
                by[r["id"]][0] += r["e"] - base[key]["e"]
                by[r["id"]][1] += r["n"]
        pairs = np.array(list(by.values()), float)
        if not len(pairs):
            continue
        rng = np.random.default_rng(0)
        draws = [100 * s[:, 0].sum() / s[:, 1].sum() for s in (pairs[rng.integers(0, len(pairs), len(pairs))] for _ in range(2000))]
        print(f"{name:{wide}} {100 * pairs[:, 0].sum() / pairs[:, 1].sum():+6.2f}   ({np.percentile(draws, 2.5):+.2f} to {np.percentile(draws, 97.5):+.2f})")

if save:
    Path(save).write_text(json.dumps(table, indent=1), encoding="utf-8")
