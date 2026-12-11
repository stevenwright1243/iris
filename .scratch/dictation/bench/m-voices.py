"""A saved voice for each piece of speech: other recordings of the same speaker,
about 8 s, into m-voices/<id>.wav of the bench folder."""
import os
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import soundfile as sf

import rooms

corpus = rooms.corpus
out = rooms.DATA / "m-voices"
out.mkdir(exist_ok=True)
ids = list(dict.fromkeys((m["id"], m["set"]) for m in rooms.manifest if m["set"] in ("read", "talk", "mine", "long")))

wanted = {}
for parquet, sets, who, row_id in (
    ("ls_other", ("read", "long"), lambda i: i.split("-")[0], lambda i: i.split("-", 1)[1]),
    ("ami1", ("talk",), lambda i: i.split("_")[3], lambda i: i.split("-", 1)[1]),
):
    file = pq.ParquetFile(corpus["DL"] / f"{parquet}.parquet")
    plain = file.read(columns=["text", "id", "audio_length_s"]).to_pylist()
    need = [(i, s) for i, s in ids if s in sets]
    for id_, set_ in need:
        mine = row_id(id_)
        others = [
            k
            for k, r in enumerate(plain)
            if who(r["id"]) == who(mine)
            and not r["id"].startswith(mine)
            and 3 < r["audio_length_s"] < 20
        ]
        # As far from this piece as there is.
        others = others[::-1] if others and others[0] < next((k for k, r in enumerate(plain) if r["id"].startswith(mine)), 0) else others
        sound, total = [], 0
        for k in others[:4]:
            ((_, x),) = corpus["sounds"](file, plain, [k])
            sound.append(x)
            total += len(x)
            if total > 8 * 16000:
                break
        if not sound:
            print("no other recording of", id_)
            continue
        wanted[id_] = np.concatenate(sound)[: 10 * 16000]

n_mine = sorted({i for i, s in ids if s == "mine"})
for id_ in n_mine:
    n = int(id_.split("-")[1])
    others = [k for k in range(len(n_mine)) if k % 6 == n % 6 and k != n]
    wanted[id_] = np.concatenate([rooms.load(rooms.DATA / "tts" / f"{k:02}.wav") for k in others])[: 10 * 16000]

for id_, x in wanted.items():
    x = x * (rooms.VOICE / corpus["speaking_rms"](x))
    corpus["write"](out / f"{id_}.wav", x)
print(len(wanted), "voices of", len(ids))
