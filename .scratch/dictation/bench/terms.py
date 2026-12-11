"""The user's own words: how many each model gets right as it writes them
now (Iris puts the capitals right), and with a rule that also takes a word
written apart ("silly tavern", "comfy UI") for the word.

Run: <bench venv>\\python.exe terms.py <out.jsonl> ...
"""
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
asked = {}
for line in open(DATA / "manifest.jsonl", encoding="utf-8"):
    each = json.loads(line)
    asked[each["name"]] = each


def apart(word):
    """The word with spaces or hyphens wherever it may have been split."""
    letters = re.sub(r"[\s-]", "", word)
    return re.compile(r"(?<!\w)" + r"[\s-]?".join(map(re.escape, letters)) + r"(?!\w)", re.I)


for file in sys.argv[1:]:
    plain, fixed, total = 0, 0, 0
    missed = defaultdict(int)
    for line in open(file, encoding="utf-8"):
        row = json.loads(line)
        for term in asked.get(row["name"], {}).get("terms", []):
            if asked[row["name"]]["cond"] == "song -5":
                continue
            total += 1
            plain += term.lower() in row["text"].lower()
            ok = bool(apart(term).search(row["text"]))
            fixed += ok
            if not ok:
                missed[term] += 1
    print(f"{Path(file).stem:20} {plain}/{total} now, {fixed}/{total} with the rule; missed: {dict(sorted(missed.items(), key=lambda m: -m[1]))}")
