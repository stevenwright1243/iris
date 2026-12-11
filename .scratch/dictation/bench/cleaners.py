"""The cleaners clean.py can run: each takes the sound and the manifest's line
about it, and gives the cleaned sound back. Those but `ours` need the packages
of the bench folder's m-venv."""
import os
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np
import soundfile as sf

DATA = Path(os.environ["LOCALAPPDATA"]) / "Iris" / "bench"
MODELS = DATA / "m-models"
ONE_AT_A_TIME = set()


def _read(path):
    return sf.read(str(path), dtype="float32")[0]


def _copy(about):
    """The copy of the music; for a recording with none in it, a song it isn't in."""
    return _read(DATA / "ref" / f"{about.get('ref') or about['id'] + '__song'}.wav")


def _voice(about):
    """Another recording of the same speaker."""
    return _read(DATA / "m-voices" / f"{about['id']}.wav")


# --- With the copy of the music -----------------------------------------------


def ours(x, about, **settings):
    """1a: our own canceller."""
    import cancel

    return cancel.cancel(x, _copy(about), **settings)[0]


def aec3(x, about, twice=False, ns=False):
    """1b: WebRTC's AEC3. `twice`: hears the recording through once first, to
    have settled (it can't live, but Iris's dictation could)."""
    from pywebrtc_audio import AudioProcessor

    ap = AudioProcessor(sample_rate=16000, echo_cancellation=True, noise_suppression=ns)
    ref = _copy(about)[: len(x)]
    ref = np.pad(ref, (0, len(x) - len(ref)))
    n = len(x) // 160 * 160
    if twice:
        ap.process(x[:n].copy(), ref[:n].copy())
    return ap.process(x[:n].copy(), ref[:n].copy())


def aec3_best(x, about):
    """AEC3 given every help: the copy lined up for it, only its canceller, and
    the recording heard through once already."""
    import cancel
    from pywebrtc_audio import EchoCanceller

    ref = _copy(about)
    lag, _drift, sure = cancel.find(x, ref)
    if sure > 8:
        at = np.arange(len(x)) - (lag - 160)
        ref = np.where((at >= 0) & (at < len(ref)), ref[np.clip(at, 0, len(ref) - 1)], 0).astype(np.float32)
    ref = np.pad(ref[: len(x)], (0, max(0, len(x) - len(ref))))
    n = len(x) // 160 * 160
    ec = EchoCanceller(sample_rate=16000)
    ec.process(x[:n].copy(), ref[:n].copy())
    return ec.process(x[:n].copy(), ref[:n].copy())


# --- With no copy ----------------------------------------------------------------


@lru_cache(None)
def _sherpa(model):
    import sherpa_onnx as so

    kind = so.OfflineSpeechDenoiserModelConfig(num_threads=1)
    path = str(MODELS / f"{model}.onnx")
    if "gtcrn" in model:
        kind.gtcrn = so.OfflineSpeechDenoiserGtcrnModelConfig(model=path)
    else:
        kind.dpdfnet = so.OfflineSpeechDenoiserDpdfNetModelConfig(model=path)
    return so.OfflineSpeechDenoiser(so.OfflineSpeechDenoiserConfig(model=kind))


def _blend(x, y, keep):
    """`keep` of the cleaned, the rest the sound as it was."""
    y = np.asarray(y, np.float32)[: len(x)]
    y = np.pad(y, (0, len(x) - len(y)))
    return keep * y + (1 - keep) * x


def gtcrn(x, about, keep=1.0):
    return _blend(x, _sherpa("gtcrn_simple").run(x, 16000).samples, keep)


def dpdf2(x, about, keep=1.0):
    return _blend(x, _sherpa("dpdfnet2").run(x, 16000).samples, keep)


def dpdf4(x, about, keep=1.0):
    return _blend(x, _sherpa("dpdfnet4").run(x, 16000).samples, keep)


def ours_dpdf8(x, about, keep=1.0):
    """1c: DPDFNet on what our own canceller left (made already, in ours-all)."""
    return dpdf8(_read(DATA / "m-wav" / "ours-all" / f"{about['name']}.wav"), about, keep)


def loud(x, about):
    """The loudest moment at just under full."""
    return x * 0.95 / (np.abs(x).max() + 1e-9)


def dpdf8(x, about, keep=1.0):
    return _blend(x, _sherpa("dpdfnet8").run(x, 16000).samples, keep)


def df3(x, about, keep=1.0, lim=100):
    """DeepFilterNet3 (its own program, which wants 48 kHz)."""
    import soxr

    with tempfile.TemporaryDirectory() as d:
        sf.write(f"{d}/x.wav", soxr.resample(x, 16000, 48000), 48000, subtype="PCM_16")
        os.mkdir(f"{d}/out")
        subprocess.run([str(MODELS / "deep-filter.exe"), "-D", "-a", str(lim), "-o", f"{d}/out", f"{d}/x.wav"], check=True, capture_output=True)
        y = soxr.resample(_read(f"{d}/out/x.wav"), 48000, 16000)
    return _blend(x, y, keep)


def rnnoise(x, about, keep=1.0):
    import soxr
    from pyrnnoise import RNNoise

    r = RNNoise(sample_rate=48000)
    up = (np.clip(soxr.resample(x, 16000, 48000), -1, 1) * 32767).astype(np.int16)
    out = np.concatenate([f.reshape(-1) for _p, f in r.denoise_chunk(up[None])])
    return _blend(x, soxr.resample(out.astype(np.float32) / 32768, 48000, 16000), keep)


def frcrn(x, about, keep=1.0):
    import cleaners_cv

    return _blend(x, cleaners_cv.clean("FRCRN_SE_16K", x, MODELS), keep)


def mossgan(x, about, keep=1.0):
    import cleaners_cv

    return _blend(x, cleaners_cv.clean("MossFormerGAN_SE_16K", x, MODELS), keep)


@lru_cache(None)
def _uvr():
    import sherpa_onnx as so

    return so.OfflineSourceSeparation(
        so.OfflineSourceSeparationConfig(
            model=so.OfflineSourceSeparationModelConfig(
                uvr=so.OfflineSourceSeparationUvrModelConfig(model=str(MODELS / "UVR-MDX-NET-Voc_FT.onnx")),
                num_threads=1,
            )
        )
    )


def uvr(x, about, keep=1.0):
    """The singing and talking out of the music, by a bigger model."""
    import soxr

    up = soxr.resample(x, 16000, 44100).astype(np.float32)
    got = _uvr().process(sample_rate=44100, samples=np.stack([up, up]))
    y = np.asarray(got.stems[0].data).mean(0)
    return _blend(x, soxr.resample(y, got.sample_rate, 16000), keep)


@lru_cache(None)
def _alkove():
    import alkove

    return alkove, alkove.Models.load(["focus", "cue", "timbre"], cache=str(MODELS / "alkove"))


def focus(x, about, keep=1.0, voice=True):
    """Alkove Focus; `voice`: with a saved voice, else it learns one."""
    alkove, models = _alkove()
    if voice:
        out = alkove.process(models, x, rate=16000, voiceprint=_voice(about), cue=False, strength=keep)
    else:
        out = alkove.process(models, x, rate=16000, focus=True, cue=False, strength=keep)
    return out.audio


@lru_cache(None)
def _voxlock():
    import voxlock

    return voxlock.VoxLock(threads=1)


def voxlock(x, about, keep=1.0, voice=True):
    vl = _voxlock()
    y = vl.isolate(x, sample=_voice(about)) if voice else vl.isolate(x)
    return _blend(x, y, keep)


@lru_cache(None)
def _spleeter():
    import sherpa_onnx as so

    d = MODELS / "sherpa-onnx-spleeter-2stems-fp16"
    return so.OfflineSourceSeparation(
        so.OfflineSourceSeparationConfig(
            model=so.OfflineSourceSeparationModelConfig(
                spleeter=so.OfflineSourceSeparationSpleeterModelConfig(
                    vocals=str(d / "vocals.fp16.onnx"), accompaniment=str(d / "accompaniment.fp16.onnx")
                ),
                num_threads=1,
            )
        )
    )


def spleeter(x, about, keep=1.0):
    """The singing and talking out of the music (it can't tell one from the other)."""
    import soxr

    up = soxr.resample(x, 16000, 44100).astype(np.float32)
    got = _spleeter().process(sample_rate=44100, samples=np.stack([up, up]))
    y = np.asarray(got.stems[0].data).mean(0)
    return _blend(x, soxr.resample(y, got.sample_rate, 16000), keep)
