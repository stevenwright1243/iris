"""corpus.py's own pieces (its rooms, loudspeaker, songs), for making more test
sound, without making the whole corpus again: corpus.py does that when it's
imported, so this reads everything in it but its last line, `main()`.
"""
import json
from pathlib import Path

import numpy as np

_file = Path(__file__).with_name("corpus.py")
corpus = {"__file__": str(_file), "__name__": "corpus"}
exec(_file.read_text(encoding="utf-8").rsplit("\nmain()", 1)[0], corpus)

RATE = corpus["RATE"]
DATA = corpus["DATA"]
VOICE = corpus["VOICE"]

manifest = [json.loads(line) for line in open(DATA / "manifest.jsonl", encoding="utf-8")]
# Every third piece of speech, of the sets read, talk and mine: the subset
# the cleaners are tried on first.
_ids = list(dict.fromkeys(m["id"] for m in manifest if m["set"] in ("read", "talk", "mine")))
subset = set(_ids[::3])


def load(path):
    import soundfile as sf

    return sf.read(path, dtype="float32")[0]


_speech = None


def speech():
    """{id: the voice alone, dry}"""
    global _speech
    if _speech is None:
        _speech = {s[0]: s[4] for s in corpus["speech"]()}
    return _speech


def parts(id_, kind, db):
    """What a wav of the corpus is made of: (the voice and the mic's own hiss,
    the music as the mic hears it, the music as its player has it), just as
    corpus.py made it (but for its 16 bits)."""
    rng = corpus["rng_of"](f"{id_} {kind}")
    near = corpus["room"](rng, rng.uniform(0.25, 0.45), rng.uniform(6, 12))
    voice = corpus["through"](speech()[id_], near)
    voice = voice * (VOICE / corpus["speaking_rms"](voice))
    voice = voice + 2e-4 * rng.standard_normal(len(voice)).astype(np.float32)
    loud, ref = corpus["noise"](kind, len(voice), rng)
    loud = loud * (VOICE / corpus["rms"](loud)) * 10 ** (-db / 20)
    peak = np.abs(voice + loud).max()
    scale = 0.98 / peak if peak > 0.98 else 1
    ref = None if ref is None else ref / (np.abs(ref).max() + 1e-9) * 0.7
    return voice * scale, loud * scale, ref
