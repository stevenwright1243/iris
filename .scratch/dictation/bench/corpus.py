"""Makes the dictation bench's test sound: speech whose words are known, alone
and with made-up rooms of noise around it. Everything goes in
%LOCALAPPDATA%\\Iris\\bench (not the repo): wav/*.wav (16 kHz, 16-bit, one
channel, as Iris's halves send it), ref/*.wav (the music alone, as the device
playing it has it) and manifest.jsonl (a line per wav).

Run: %LOCALAPPDATA%\\Iris\\bench\\venv\\Scripts\\python.exe -u corpus.py
Always makes the same thing (one random seed per wav).
"""
import io
import json
import os
import subprocess
import zipfile
import zlib
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import soundfile as sf
import soxr
from scipy.signal import butter, fftconvolve, resample, sosfilt

HERE = Path(__file__).parent
DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
DL = DATA / "dl"
RATE = 16_000
# How loud the voice is (RMS while speaking): about what the phone's log says.
VOICE = 0.07

for folder in ("wav", "ref", "music"):
    (DATA / folder).mkdir(parents=True, exist_ok=True)


def rng_of(name):
    return np.random.default_rng(zlib.crc32(name.encode()))


def mono16(data, rate):
    if data.ndim > 1:
        data = data.mean(axis=1)
    if rate != RATE:
        data = soxr.resample(data, rate, RATE)
    return data.astype(np.float32)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)) + 1e-12))


def speaking_rms(x):
    """How loud it is while there's speech: the frames within 25 dB of the loudest."""
    n = RATE // 50
    frames = x[: len(x) // n * n].reshape(-1, n)
    each = np.sqrt(np.mean(frames**2, axis=1) + 1e-12)
    return float(np.sqrt(np.mean(each[each > each.max() * 10 ** (-25 / 20)] ** 2)))


# --- Speech ----------------------------------------------------------------


def parquet(name):
    """(row, sound) of each row, the sound read only when asked for."""
    file = pq.ParquetFile(DL / f"{name}.parquet")
    return file


def pick(name, keep, want, key, seed):
    """`want` rows `keep` accepts, no two with the same `key`, with their sound."""
    file = pq.ParquetFile(DL / f"{name}.parquet")
    plain = file.read(columns=["text", "id", "audio_length_s"]).to_pylist()
    order = np.random.default_rng(seed).permutation(len(plain))
    seen, chosen = set(), []
    for i in order:
        if keep(plain[i]) and key(plain[i]) not in seen:
            seen.add(key(plain[i]))
            chosen.append(int(i))
            if len(chosen) == want:
                break
    return sounds(file, plain, chosen)


def sounds(file, plain, rows):
    """The rows' sounds, reading only the parts of the file they're in."""
    out, start = [], 0
    for g in range(file.num_row_groups):
        n = file.metadata.row_group(g).num_rows
        here = [r for r in rows if start <= r < start + n]
        if here:
            audio = file.read_row_group(g, columns=["audio"]).column("audio")
            for r in here:
                data, rate = sf.read(io.BytesIO(audio[r - start].as_py()["bytes"]))
                out.append((plain[r], mono16(data, rate)))
        start += n
    return out


def speech():
    """[(id, set, reference text, terms, sound)]"""
    made = []
    # Read aloud, a speaker each.
    for row, x in pick(
        "ls_other",
        lambda r: 6 < r["audio_length_s"] < 18,
        28,
        lambda r: r["id"].split("-")[0],
        1,
    ):
        made.append((f"read-{row['id']}", "read", row["text"], [], x))
    # Off the cuff, in meetings, on headset mics: at least 12 words.
    for row, x in pick(
        "ami1",
        lambda r: 6 < r["audio_length_s"] < 18 and len(r["text"].split()) > 11,
        28,
        lambda r: r["id"].split("_")[3],
        2,
    ):
        made.append((f"talk-{row['id']}", "talk", row["text"], [], x))
    # Long ones, 35 to 60 s: the user's go past a minute. Pieces of one
    # chapter after another, with a breath between.
    file = pq.ParquetFile(DL / "ls_other.parquet")
    plain = file.read(columns=["text", "id", "audio_length_s"]).to_pylist()
    chapters = {}
    for i, row in enumerate(plain):
        chapters.setdefault(row["id"].rsplit("-", 1)[0], []).append((row["id"], i))
    names = sorted(chapters)
    speakers = set()
    for c in np.random.default_rng(3).permutation(len(names)):
        name = names[c]
        speaker = name.split("-")[0]
        if speaker in speakers or len(speakers) == 8:
            continue
        rows, total = [], 0.0
        for _id, i in sorted(chapters[name]):
            if total > 38:
                break
            rows.append(i)
            total += plain[i]["audio_length_s"]
        if not 38 < total < 60:
            continue
        speakers.add(speaker)
        got = {r["id"]: x for r, x in sounds(file, plain, rows)}
        pieces, words = [], []
        for i in rows:
            pieces += [got[plain[i]["id"]], np.zeros(RATE // 3, np.float32)]
            words.append(plain[i]["text"])
        made.append((f"long-{name}", "long", " ".join(words), [], np.concatenate(pieces)))
    # The user's own kind of dictation, in made-up voices (Kokoro).
    made += dictations()
    return made


def dictations():
    from kokoro_onnx import Kokoro

    lines = json.loads((HERE / "dictations.json").read_text(encoding="utf-8"))
    voices = ["am_michael", "af_heart", "am_fenrir", "af_bella", "am_puck", "af_nicole"]
    kokoro = None
    made = []
    folder = DATA / "tts"
    folder.mkdir(exist_ok=True)
    for n, line in enumerate(lines):
        wav = folder / f"{n:02}.wav"
        if not wav.exists():
            kokoro = kokoro or Kokoro(str(DL / "kokoro.onnx"), str(DL / "voices.bin"))
            # Said as a person would say them.
            said = (
                line["text"]
                .replace("qBittorrent", "Q bit torrent")
                .replace("ComfyUI", "Comfy U I")
                .replace("Wispr", "Whisper")
                .replace("T3 Code", "T 3 Code")
            )
            x, rate = kokoro.create(said, voice=voices[n % len(voices)], speed=1.1, lang="en-us")
            sf.write(wav, mono16(x, rate), RATE)
        x, _ = sf.read(wav, dtype="float32")
        x = np.concatenate([np.zeros(RATE // 4), x, np.zeros(RATE // 4)]).astype(np.float32)
        made.append((f"mine-{n:02}", "mine", line["text"], line["terms"], x))
    return made


# --- Rooms -------------------------------------------------------------------


def room(rng, t60, direct_db):
    """How a room changes a sound on its way to the mic: the sound itself,
    then its echoes dying away over `t60` seconds, the first `direct_db` over
    all the rest."""
    n = int(t60 * RATE)
    tail = rng.standard_normal(n) * 10 ** (-3 * np.arange(n) / n)
    tail[: int(0.002 * RATE)] = 0
    # Walls take the treble first.
    tail = sosfilt(butter(1, 5000, fs=RATE, output="sos"), tail)
    tail /= np.sqrt(np.sum(tail**2))
    out = tail * 10 ** (-direct_db / 20)
    out[0] = 1
    return out.astype(np.float32)


def through(x, response):
    return fftconvolve(x, response)[: len(x)].astype(np.float32)


# --- Noises --------------------------------------------------------------------

KINDS = {
    "fan": ["AirConditioner_1", "AirConditioner_4", "CopyMachine_1", "VacuumCleaner_1"],
    "crowd": ["Babble_1", "Babble_3", "Babble_5", "Babble_7", "CafeTeria_1", "Cafe_1", "Restaurant_1"],
    "clatter": ["Typing_1", "Typing_2", "Munching_1", "ShuttingDoor_1", "ShuttingDoor_4", "Kitchen_1", "Traffic_1", "Metro_1", "AirportAnnouncements_1"],
}


def recording(name):
    for folder in ("snsd", "snsdt"):
        file = DL / folder / f"{name}.wav"
        if file.exists():
            return mono16(*sf.read(file))
    raise FileNotFoundError(name)


def lasting(x, n, rng):
    """`n` samples of `x`, from anywhere in it, over again if it's short."""
    if len(x) < n:
        x = np.tile(x, n // len(x) + 1)
    start = rng.integers(0, len(x) - n + 1)
    return x[start : start + n]


_tracks = None


def tracks():
    """The songs, as (with singing, without), 44.1 kHz turned to 16: those that
    have real singing in them."""
    global _tracks
    if _tracks is not None:
        return _tracks
    _tracks = []
    with zipfile.ZipFile(DL / "musdb7.zip") as z:
        names = sorted(n for n in z.namelist() if n.endswith(".mp4"))
        for name in names:
            key = f"{zlib.crc32(name.encode()):08x}"
            done = DATA / "music" / f"{key}.npz"
            if not done.exists():
                mp4 = DATA / "music" / f"{key}.mp4"
                mp4.write_bytes(z.read(name))
                # Its tracks: the mix, drums, bass, the rest, the singing.
                stems = []
                for s in (0, 4):
                    raw = subprocess.run(
                        ["ffmpeg", "-v", "error", "-i", str(mp4), "-map", f"0:{s}", "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
                        capture_output=True,
                        check=True,
                    ).stdout
                    stems.append(np.frombuffer(raw, np.float32))
                mp4.unlink()
                n = min(map(len, stems))
                np.savez(done, mix=stems[0][:n], sung=stems[1][:n])
            got = np.load(done)
            if rms(got["sung"]) > 0.3 * rms(got["mix"]):
                _tracks.append((got["mix"], got["mix"] - got["sung"]))
    return _tracks


def music(n, rng, sung):
    all_ = tracks()
    out = []
    while sum(map(len, out)) < n:
        x = all_[rng.integers(len(all_))][0 if sung else 1]
        out.append(x / rms(x) * 0.1)
    return np.concatenate(out)[:n]


_talkers = None


def somebody_else(n, rng):
    """A TV's talk: one voice after another."""
    global _talkers
    if _talkers is None:
        _talkers = [
            x
            for _row, x in pick(
                "ls_clean",
                lambda r: 5 < r["audio_length_s"] < 12,
                40,
                lambda r: r["id"].split("-")[0],
                9,
            )
        ]
    out = []
    while sum(map(len, out)) < n:
        x = _talkers[rng.integers(len(_talkers))]
        out.append(x / rms(x) * 0.1)
    return np.concatenate(out)[:n]


def loudspeaker(x, rng):
    """Played out loud: little bass, a little bent when loud."""
    x = sosfilt(butter(2, 110, btype="high", fs=RATE, output="sos"), x)
    drive = 2.0 / (np.abs(x).max() + 1e-9)
    return (np.tanh(x * drive) / drive).astype(np.float32)


# (condition's name, what the noise is, how far the voice is over it, in dB)
CONDITIONS = [
    ("quiet", None, None),
    ("fan 5", "fan", 5),
    ("fan 0", "fan", 0),
    ("crowd 5", "crowd", 5),
    ("crowd 0", "crowd", 0),
    ("clatter 0", "clatter", 0),
    ("tv 10", "tv", 10),
    ("tv 5", "tv", 5),
    ("song 10", "song", 10),
    ("song 5", "song", 5),
    ("song 0", "song", 0),
    ("song -5", "song", -5),
    ("tune 5", "tune", 5),
    ("tune 0", "tune", 0),
]


def noise(kind, n, rng):
    """(the noise as the mic hears it, the music as its player has it)"""
    far = room(rng, rng.uniform(0.3, 0.55), rng.uniform(-4, 3))
    if kind in KINDS:
        # Recorded in a real room already.
        x = recording(KINDS[kind][rng.integers(len(KINDS[kind]))])
        return lasting(x, n, rng), None
    if kind == "tv":
        return through(loudspeaker(somebody_else(n, rng), rng), far), None
    ahead = int(0.5 * RATE)
    clean = music(n + 2 * ahead, rng, sung=kind == "song")
    played = through(loudspeaker(clean, rng), far)
    # It reaches the mic a while after its player sends it (Bluetooth's lag),
    # and the two clocks don't quite agree (up to 40 parts in a million).
    lag = int(rng.uniform(0.06, 0.3) * RATE)
    drift = rng.uniform(-40e-6, 40e-6)
    heard_at = (np.arange(n) * (1 + drift)) + ahead - lag
    x = np.interp(heard_at, np.arange(len(played)), played)
    return x.astype(np.float32), clean[ahead : ahead + n]


def write(path, x):
    sf.write(path, (np.clip(x, -1, 1) * 32767).astype(np.int16), RATE, subtype="PCM_16")


def main():
    lines = []
    all_speech = speech()
    print(f"{len(all_speech)} pieces of speech, {sum(len(s[4]) for s in all_speech) / RATE / 60:.1f} minutes")
    print(f"{len(tracks())} songs with singing")
    for cond, kind, db in CONDITIONS:
        for id_, set_, text, terms, x in all_speech:
            rng = rng_of(f"{id_} {kind}")
            near = room(rng, rng.uniform(0.25, 0.45), rng.uniform(6, 12))
            voice = through(x, near)
            voice *= VOICE / speaking_rms(voice)
            ref = None
            mixed = voice + 2e-4 * rng.standard_normal(len(voice)).astype(np.float32)
            if kind:
                loud, ref = noise(kind, len(voice), rng)
                mixed = mixed + loud * (VOICE / rms(loud)) * 10 ** (-db / 20)
            peak = np.abs(mixed).max()
            if peak > 0.98:
                mixed *= 0.98 / peak
            name = f"{id_}__{cond.replace(' ', '_')}"
            write(DATA / "wav" / f"{name}.wav", mixed)
            line = {"name": name, "id": id_, "set": set_, "cond": cond, "text": text, "terms": terms, "secs": round(len(x) / RATE, 2)}
            if ref is not None:
                write(DATA / "ref" / f"{id_}__{kind}.wav", ref / (np.abs(ref).max() + 1e-9) * 0.7)
                line["ref"] = f"{id_}__{kind}"
            lines.append(line)
        print(cond, "made", flush=True)
    # Noise with nobody speaking (what's written then is made up), and a
    # published set of noisy speech, as it is.
    for cond, kind, _db in CONDITIONS:
        if kind in ("fan", "crowd", "clatter", "song", "tune") and cond.endswith(" 0"):
            for n in range(5):
                rng = rng_of(f"nobody {kind} {n}")
                x, _ = noise(kind, 8 * RATE, rng)
                name = f"nobody-{kind}-{n}"
                write(DATA / "wav" / f"{name}.wav", x / rms(x) * VOICE)
                lines.append({"name": name, "id": name, "set": "nobody", "cond": f"nobody, {kind}", "text": "", "terms": [], "secs": 8})
    for row, x in pick("urgent2024", lambda r: r["audio_length_s"] > 4, 150, lambda r: r["id"], 5):
        name = f"urgent-{row['id']}"
        write(DATA / "wav" / f"{name}.wav", x)
        lines.append({"name": name, "id": name, "set": "urgent", "cond": "urgent", "text": row["text"], "terms": [], "secs": round(len(x) / RATE, 2)})
    with open(DATA / "manifest.jsonl", "w", encoding="utf-8") as f:
        for line in lines:
            f.write(json.dumps(line) + "\n")
    print(f"{len(lines)} wavs, {sum(l['secs'] for l in lines) / 3600:.2f} hours")


main()
