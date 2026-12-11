"""Picking between the plain and the cleaned by how sure the model is
(m-hear-p.mjs's answers), against the best that picking could ever do.

    python m-pick.py <plain.jsonl> <cleaned.jsonl> [<cleaned.jsonl> ...]
"""
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

import jiwer
from whisper_normalizer.english import EnglishTextNormalizer

DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
normal = EnglishTextNormalizer()
asked = {m["name"]: m for m in map(json.loads, open(DATA / "manifest.jsonl", encoding="utf-8"))}


def read(f):
    out = {}
    for r in map(json.loads, open(DATA / "out" / f, encoding="utf-8")):
        m = asked[r["name"]]
        ref, hyp = normal(m["text"]), normal(r["text"])
        got = jiwer.process_words(ref, hyp or "nothing_heard")
        out[r["name"]] = r | {"e": got.substitutions + got.deletions + (got.insertions if hyp else 0), "n": len(ref.split()), "m": m}
    return out


all_ = [read(f) for f in sys.argv[1:]]
names = [n for n in all_[0] if all(n in a for a in all_)]
ways = {Path(f).stem: (lambda rs, i=i: rs[i]) for i, f in enumerate(sys.argv[1:])}
ways["pick by mean sureness"] = lambda rs: max(rs, key=lambda r: r["sure"])
ways["pick by the least sure tenth"] = lambda rs: max(rs, key=lambda r: r["least"])
ways["pick perfectly"] = lambda rs: min(rs, key=lambda r: r["e"])
conds = list(dict.fromkeys(asked[n]["cond"] for n in asked if asked[n]["cond"] in {all_[0][k]["m"]["cond"] for k in names}))
print(" " * 30 + "".join(f"{c:>9}" for c in conds) + "    music")
for what, way in ways.items():
    by = defaultdict(lambda: [0, 0])
    for n in names:
        r = way([a[n] for a in all_])
        for key in [r["m"]["cond"]] + (["music"] if r["m"].get("ref") else []):
            by[key][0] += r["e"]
            by[key][1] += r["n"]
    print(f"{what:30}" + "".join(f"{100 * by[c][0] / by[c][1]:9.1f}" for c in conds) + f"{100 * by['music'][0] / by['music'][1]:9.2f}")
