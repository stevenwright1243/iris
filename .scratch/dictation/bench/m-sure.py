"""How sure cancel.find is, of copies that are in the recording and copies that
aren't: is there room between them for its threshold?"""
import numpy as np

import cancel
import rooms

ids = list(dict.fromkeys(m["id"] for m in rooms.manifest if m.get("ref")))
wav = lambda name: rooms.load(rooms.DATA / "wav" / f"{name}.wav")
ref = lambda name: rooms.load(rooms.DATA / "ref" / f"{name}.wav")
rng = np.random.default_rng(0)
told = {}
for k, id_ in enumerate(ids):
    other = ids[(k + 1 + rng.integers(len(ids) - 1)) % len(ids)]
    quiet, loud = wav(f"{id_}__quiet"), wav(f"{id_}__song_0")
    music = loud - 0  # the mic's, with the voice in it
    for what, mic, copy in (
        ("right, song 10", wav(f"{id_}__song_10"), ref(f"{id_}__song")),
        ("right, song -5", wav(f"{id_}__song_-5"), ref(f"{id_}__song")),
        ("right, tune 5", wav(f"{id_}__tune_5"), ref(f"{id_}__tune")),
        ("wrong, quiet", quiet, ref(f"{id_}__song")),
        ("wrong, song 0", music, ref(f"{other}__song")),
        ("wrong, song 0, its tune", music, ref(f"{id_}__tune")),
    ):
        n = min(len(mic), len(copy))
        if n < 16000:
            continue
        told.setdefault(what, []).append((cancel.find(mic[:n], copy[:n])[2], n / 16000))
for what, got in told.items():
    a = np.array(got)
    print(f"{what:26} {len(a)}: least {a[:, 0].min():.1f}, middle {np.median(a[:, 0]):.1f}, most {a[:, 0].max():.1f}")
