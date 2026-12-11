"""The awkward cases for cancel.py: how much music it leaves (dB below the
voice), and, with --wavs, the wavs for the model to hear, in
m-wav/awk-<case>-raw and m-wav/awk-<case> (names from the corpus: song 0's).

    python -u m-awkward.py [--wavs] [--only a,b] [--pieces 8] [name=value ...]

The voice is 0 dB over the music but where it says otherwise.
"""
import sys
import time
import zipfile
import zlib
import subprocess

import numpy as np

import cancel
import rooms

corpus, RATE = rooms.corpus, rooms.RATE
args = sys.argv[1:]
wavs = "--wavs" in args


def option(name, otherwise):
    return args[args.index(f"--{name}") + 1] if f"--{name}" in args else otherwise


settings = {a.split("=")[0]: eval(a.split("=")[1]) for a in args if "=" in a}
_stereo = None


def stereo_songs():
    """The songs with singing, left and right, 16 kHz."""
    global _stereo
    if _stereo is None:
        folder = rooms.DATA / "m-music"
        folder.mkdir(exist_ok=True)
        _stereo = []
        with zipfile.ZipFile(corpus["DL"] / "musdb7.zip") as z:
            for name in sorted(n for n in z.namelist() if n.endswith(".mp4")):
                key = f"{zlib.crc32(name.encode()):08x}"
                got = np.load(rooms.DATA / "music" / f"{key}.npz")
                if corpus["rms"](got["sung"]) <= 0.3 * corpus["rms"](got["mix"]):
                    continue
                done = folder / f"{key}.npy"
                if not done.exists():
                    mp4 = folder / f"{key}.mp4"
                    mp4.write_bytes(z.read(name))
                    raw = subprocess.run(
                        ["ffmpeg", "-v", "error", "-i", str(mp4), "-map", "0:0", "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"],
                        capture_output=True,
                        check=True,
                    ).stdout
                    mp4.unlink()
                    np.save(done, np.frombuffer(raw, np.float32).reshape(-1, 2))
                _stereo.append(np.load(done))
    return _stereo


def song(n, rng):
    """(samples, left and right)"""
    all_, out = stereo_songs(), []
    while sum(map(len, out)) < n:
        x = all_[rng.integers(len(all_))]
        out.append(x / corpus["rms"](x) * 0.1)
    return np.concatenate(out)[:n]


def heard_at(played, at):
    return np.interp(at, np.arange(len(played)), played).astype(np.float32)


def case(name, id_, db=0):
    """(voice, music in the mic, copy)"""
    rng = corpus["rng_of"](f"awkward {id_}")
    room, through = corpus["room"], corpus["through"]
    voice = through(rooms.speech()[id_], room(rng, rng.uniform(0.25, 0.45), rng.uniform(6, 12)))
    voice = voice * (rooms.VOICE / corpus["speaking_rms"](voice))
    n, ahead = len(voice), RATE // 2
    voice = voice + 2e-4 * rng.standard_normal(n).astype(np.float32)
    both = song(n + 2 * ahead, rng)
    clean = both.mean(1)
    t60, direct = rng.uniform(0.3, 0.55), rng.uniform(-4, 3)
    far = [room(rng, t60, direct) for _ in range(3)]
    drift, lag = rng.uniform(-40e-6, 40e-6), int(rng.uniform(0.06, 0.3) * RATE)
    speaker = corpus["loudspeaker"]
    at = np.arange(n) * (1 + drift) + ahead - lag
    copy = clean[ahead : ahead + n]
    if name.startswith("stereo"):
        played = through(speaker(both[:, 0], rng), far[0]) + through(speaker(both[:, 1], rng), far[1])
        if name == "stereo-two-copies":
            copy = both[ahead : ahead + n]
    else:
        played = through(speaker(clean, rng), far[0])
    if name.startswith("jump"):
        # The player's buffer slips: what's heard is suddenly 90 ms later (and
        # then 60 ms earlier).
        at = at - 0.09 * RATE * (np.arange(n) > 0.45 * n)
        if name == "jump-twice":
            at = at + 0.06 * RATE * (np.arange(n) > 0.75 * n)
    loud = heard_at(played, at)
    if name.startswith("moving"):
        # The phone moves: from one room's echoes to another's and back, over
        # 3 s (or, slowly, over the whole recording). The direct sound stays.
        other = heard_at(through(speaker(clean, rng), far[1]), at)
        t = np.arange(n) / RATE
        a = 0.5 - 0.5 * np.cos(2 * np.pi * t / 6) if name == "moving" else np.arange(n) / n
        loud = np.sqrt(1 - a) * loud + np.sqrt(a) * other
    if name == "stops":
        # The music stops halfway: the copy is silent from then.
        half = n // 2
        loud[half + lag :] = 0
        copy = copy.copy()
        copy[half:] = 0
    if name == "wrong-copy":
        copy = song(n, corpus["rng_of"](f"another {id_}")).mean(1)
    if name == "no-copy":
        copy = np.zeros(n, np.float32)
    loud = loud * (rooms.VOICE / corpus["rms"](loud)) * 10 ** (-db / 20)
    if name == "wrong-copy-quiet":
        copy, loud = song(n, corpus["rng_of"](f"another {id_}")).mean(1), loud * 0
    if name == "with-tv":
        # Somebody else talking on top, whom there's no copy of.
        tv, _ = corpus["noise"]("tv", n, rng)
        voice = voice + tv * (rooms.VOICE / corpus["rms"](tv)) * 10 ** (-15 / 20)
    if name == "agc":
        # The phone turns its mic up and down by itself, by up to 6 dB.
        mixed = voice + loud
        level = np.sqrt(np.convolve(mixed**2, np.ones(4800) / 4800, "same") + 1e-6)
        gain = np.clip((0.1 / level) ** 0.5, 0.5, 2).astype(np.float32)
        voice, loud = voice * gain, loud * gain
    return voice, loud, copy


CASES = "ordinary,jump,jump-twice,moving,moving-slowly,stops,stereo,stereo-two-copies,with-tv,agc,wrong-copy,wrong-copy-quiet,no-copy".split(",")


def db_of(x):
    return 10 * np.log10(np.mean(np.square(x)) + 1e-12)


def main():
    ids = [i for i in dict.fromkeys(m["id"] for m in rooms.manifest) if i in rooms.subset]
    ids = ids[:: max(1, len(ids) // int(option("pieces", 25 if wavs else 8)))]
    for name in option("only", ",".join(CASES)).split(","):
        got, sure = [], []
        for id_ in ids:
            voice, loud, copy = case(name, id_)
            mixed = voice + loud
            mixed = mixed * min(1, 0.98 / np.abs(mixed).max())
            scale = mixed.std() / (voice + loud).std()
            began = time.perf_counter()
            out, told = cancel.cancel(mixed, copy, **settings)
            took = time.perf_counter() - began
            got.append((db_of(voice) - db_of(loud), db_of(voice * scale) - db_of(out - voice * scale), took / len(voice) * RATE * 15, told.get("sure", 0)))
            if "-v" in args:
                print(id_, len(voice) / RATE, told, np.round(got[-1], 1), flush=True)
            if wavs:
                for folder, x in ((f"awk-{name}-raw", mixed), (f"awk-{name}", out)):
                    d = rooms.DATA / "m-wav" / folder
                    d.mkdir(parents=True, exist_ok=True)
                    corpus["write"](d / f"{id_}__song_0.wav", x)
        a = np.array(got)
        print(f"{name:18} before {a[:, 0].mean():6.1f} dB, after {a[:, 1].mean():6.1f} (worst {a[:, 1].min():.1f}); sure {a[:, 3].min():.0f} to {a[:, 3].max():.0f}; {a[:, 2].mean():.2f} s per 15 s", flush=True)


main()
