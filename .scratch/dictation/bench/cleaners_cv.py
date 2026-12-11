"""ClearerVoice's two 16 kHz noise removers, for cleaners.py (the bench folder's
m-venv-cv, and no graphics card: its torch is the processor-only one)."""
import os
from functools import lru_cache

import numpy as np


@lru_cache(None)
def _model(name, where):
    import torch

    torch.set_num_threads(1)
    os.chdir(where)  # it keeps its downloads under the current folder
    from clearvoice import ClearVoice

    return ClearVoice(task="speech_enhancement", model_names=[name])


def clean(name, x, where):
    loud = np.sqrt(np.mean(x**2)) + 1e-9
    y = np.asarray(_model(name, where)(x[None].astype(np.float32))).reshape(-1)
    # It gives the sound back at a loudness of its own: at the one it came in,
    # going by the part they share.
    n = min(len(x), len(y))
    scale = np.dot(x[:n], y[:n]) / (np.dot(y[:n], y[:n]) + 1e-9)
    return y * (scale if 0.05 < scale < 20 else loud / (np.sqrt(np.mean(y**2)) + 1e-9))
