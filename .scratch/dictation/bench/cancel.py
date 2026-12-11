"""Takes the music out of a recording, given a copy of the music as its player
had it: an echo canceller that works on the whole recording at once, after the
talking has stopped, so it has no settling time.

1. When the copy is heard in the recording (the lag, whether it jumps, and how
   far the two clocks drift apart), by cross-correlation. Not heard at all: the
   recording is left alone.
2. How the loudspeaker and the room changed it: a filter per frequency, over
   the last quarter of a second, by least squares. Moments and frequencies
   where the voice is loud count for less (they say little about the music),
   which needs the voice, which needs the filter: so it goes round a few times.
3. The same again for each few seconds, held close to the whole recording's
   filter: the phone moves in the hand.
4. The recording less the filtered copy.

    cleaned, told = cancel(recording, copy)    # both 16 kHz, numpy float32
"""
import numpy as np
from scipy.fft import irfft, next_fast_len, rfft
from scipy.ndimage import maximum_filter1d, uniform_filter

RATE = 16_000
WIN, HOP = 1024, 256
_window = np.sqrt(0.5 - 0.5 * np.cos(2 * np.pi * np.arange(WIN) / WIN)).astype(np.float32)


def moments(n):
    """How many windows `n` samples take; the first starts at HOP - WIN."""
    return -(-(n + WIN - HOP) // HOP) + 1


def stft(x):
    """(frequencies, moments)"""
    padded = np.zeros((moments(len(x)) - 1) * HOP + WIN, np.float32)
    padded[WIN - HOP : WIN - HOP + len(x)] = x
    frames = np.lib.stride_tricks.sliding_window_view(padded, WIN)[::HOP]
    return rfft(frames * _window, axis=1).astype(np.complex64).T


def stft_late(x, late, bins=np.arange(WIN // 2 + 1)):
    """The same of `x` heard `late` samples late, a number for each moment;
    only these frequencies."""
    whole = np.round(late).astype(np.int64)
    starts = np.arange(len(late)) * HOP + HOP - WIN - whole
    pad = int(max(0, -starts.min(), starts.max() + WIN - len(x))) + 1
    padded = np.pad(x, pad)
    frames = np.lib.stride_tricks.sliding_window_view(padded, WIN)[starts + pad]
    X = rfft(frames * _window, axis=1)[:, bins]
    turn = np.exp(-2j * np.pi / WIN * np.outer(late - whole, bins))
    return (X * turn).astype(np.complex64).T


def istft(X, n):
    frames = irfft(X.T, WIN, axis=1).astype(np.float32) * _window * (2 * HOP / WIN)
    out = np.zeros(len(frames) * HOP + WIN, np.float32)
    for k in range(WIN // HOP):
        piece = frames[:, k * HOP : (k + 1) * HOP].reshape(-1)
        out[k * HOP : k * HOP + len(piece)] += piece
    return out[WIN - HOP : WIN - HOP + n]


# --- 1. When the copy is heard ------------------------------------------------

EARLY, LATE = int(0.05 * RATE), int(0.6 * RATE)


def correlations(mic, ref, seg, step, early=EARLY, late=LATE):
    """(where each stretch of the recording starts, how well it matches the
    copy at lags from -early to late: how many times the usual)"""
    seg = min(seg, len(mic))
    starts = list(range(0, len(mic) - seg + 1, step))
    size = next_fast_len(seg + early + late, real=True)
    at = np.fft.rfftfreq(size, 1 / RATE)
    band = (at > 150) & (at < 6000)
    out = []
    for s in starts:
        M = rfft(mic[s : s + seg], size)
        a, b = s - late, s + seg + early
        piece = np.zeros(b - a, np.float32)
        lo, hi = max(a, 0), min(b, len(ref))
        if hi > lo:
            piece[lo - a : hi - a] = ref[lo:hi]
        G = M * np.conj(rfft(piece, size))
        G = np.where(band, G / (np.abs(G) + 1e-12) ** 0.9, 0)
        c = irfft(G, size)
        c = np.concatenate([c[-(early + late) :], c[:1]])
        out.append(c / (np.std(c) + 1e-12))
    return np.array(starts), np.array(out)


def find(mic, ref):
    """(lag, drift, how sure): mic[t] is heard from ref[t - lag - drift * t].
    How sure is how far the best match stands over the usual one: 4 to 8 for
    music that isn't there, 14 to 250 for music that is (m-sure.py)."""
    starts, c = correlations(mic, ref, 4 * RATE, 2 * RATE)
    mids = starts + min(2 * RATE, len(mic) / 2)
    wide = maximum_filter1d(c, 3, axis=1)
    best = (-1, 0, 0.0)
    for drift in np.arange(-60, 61, 2) * 1e-6 if len(mids) > 1 else [0.0]:
        total = np.zeros(c.shape[1])
        for row, by in zip(wide, np.round(drift * mids).astype(int)):
            total += np.roll(row, -by)
        total /= np.sqrt(len(c))
        j = int(total.argmax())
        if total[j] > best[0] + 1e-6:
            best = (total[j], j - EARLY, drift)
    return best[1], best[2], float(best[0])


def track(mic, ref, switch=12.0):
    """[(from which moment, lag)]: where the lag jumps, the likeliest path
    through the matches of each 2 s, a jump costing `switch`."""
    seg, step = 2 * RATE, RATE // 2
    starts, c = correlations(mic, ref, seg, step)
    if len(starts) < 5:
        return []
    c = maximum_filter1d(c, 3, axis=1) / 2  # each sound is in four stretches
    best, came = c[0].copy(), []
    for row in c[1:]:
        # The lag before: one less, the same, one more, or a jump.
        near = np.stack([np.roll(best, 1), best, np.roll(best, -1)])
        k = near.argmax(0)
        stay = near.max(0)
        top = int(best.argmax())
        jump = best[top] - switch
        n = np.arange(len(best))
        came.append(np.where(stay >= jump, n + k - 1, top))
        best = np.maximum(stay, jump) + row
    path = [int(best.argmax())]
    for back in reversed(came):
        path.append(int(np.clip(back[path[-1]], 0, c.shape[1] - 1)))
    path = np.array(path[::-1]) - EARLY
    pieces = [(0, path[:1].tolist())]
    for i in range(1, len(path)):
        if abs(path[i] - path[i - 1]) > 24:
            pieces.append((i, []))
        pieces[-1][1].append(int(path[i]))
    # A jump between stretches i-1 and i is heard about the middle of theirs.
    return [((starts[i] + seg // 2 - step // 2) // HOP if i else 0, float(np.median(lags))) for i, lags in pieces]


# --- 2. What the loudspeaker and the room did to it ------------------------------


def regressors(U, taps, ahead):
    """(frequencies, moments, taps): the copy `ahead` moments on, back to `taps` ago."""
    F, T = U.shape
    out = np.zeros((F, T, taps), np.complex64)
    for k in range(taps):
        by = k - ahead
        if by >= 0:
            out[:, by:, k] = U[:, : T - by]
        else:
            out[:, :by, k] = U[:, -by:]
    return out


def weights(S):
    """How much each moment and frequency counts: less where the voice is loud."""
    power = uniform_filter(np.abs(S) ** 2, (3, 3), mode="nearest")
    return (1 / (power + 1e-3 * power.mean(1, keepdims=True) + 1e-9)).astype(np.float32)


def fit(X, A, w, ridge):
    """The filter: (frequencies, taps)"""
    AH = np.conj(A.transpose(0, 2, 1)) * w[:, None, :]
    R = AH @ A
    n = np.arange(A.shape[2])
    R[:, n, n] += ridge
    return np.linalg.solve(R, AH @ X[:, :, None])


def less(X, A, h):
    return X - (A @ h)[:, :, 0]


def ridges(X, U, taps, t60=0.4):
    """How big each tap may be, as 1 / its likely power: a room dying away."""
    fade = 10 ** (-6 * np.arange(taps) * HOP / RATE / t60)
    gain = (np.mean(np.abs(X) ** 2, 1) + 1e-12) / (np.mean(np.abs(U) ** 2, 1) + 1e-12)
    return (1 / (gain[:, None] * fade / fade.sum() + 1e-12)).astype(np.float32)


def rounds_of(X, U, taps, ahead, rounds):
    # U: one copy, or two (a stereo copy's middle and its side).
    A = np.concatenate([regressors(u, taps, ahead) for u in U], axis=2)
    ridge = np.concatenate([ridges(X, U[0], taps)] * len(U), axis=1)
    S, h = X, None
    w = (1 / (np.mean(np.abs(X) ** 2, 1, keepdims=True) + 1e-9) * np.ones(X.shape)).astype(np.float32)
    for r in range(rounds):
        h = fit(X, A, w, ridge)
        S = less(X, A, h)
        w = weights(S)
    return A, h, S, w, ridge


# --- The whole of it ---------------------------------------------------------------

# The frequencies the lag and the drift are tuned on.
TUNE = np.arange(12, 280, 9)


class Lags:
    """The lag at each moment: pieces, each with its own, one drift for all."""

    def __init__(self, T, pieces, drift):
        self.at = np.arange(T) * HOP - WIN // 2
        self.cuts = [m for m, _ in pieces]
        self.lags = [lag for _, lag in pieces]
        self.drift = drift

    def all(self):
        out = np.zeros(len(self.at))
        for m, lag in zip(self.cuts, self.lags):
            out[m:] = lag
        return out + self.drift * self.at


def tune(X, ref, lags, taps, ahead):
    """Betters the drift, and each jump, by how little is left over."""
    Xs = X[TUNE]

    def left(w):
        U = stft_late(ref, lags.all(), TUNE)
        A = regressors(U, taps, ahead)
        S = less(Xs, A, fit(Xs, A, w, ridges(Xs, U, taps)))
        return float(np.sum(np.abs(S) ** 2 * w)), S

    flat = (1 / (np.mean(np.abs(Xs) ** 2, 1, keepdims=True) + 1e-9) * np.ones(Xs.shape)).astype(np.float32)
    w = flat
    for go, steps in enumerate(((16, 8), (4, 2), (1,))):
        _, S = left(w)
        w = weights(S)
        for step in steps:
            for what in range(len(lags.lags)):
                # 0 is the drift; after it each piece's lag but the first's.
                def move(by):
                    if what == 0:
                        lags.drift += by * 1e-6
                    else:
                        lags.lags[what] += by / 8

                if what == 0 and len(lags.at) * HOP < 3 * RATE:
                    continue
                now = left(w)[0]
                for way in (step, -step):
                    won = False
                    for _ in range(4):
                        move(way)
                        then = left(w)[0]
                        if then >= now:
                            move(-way)
                            break
                        now, won = then, True
                    if won:
                        break


def place(X, ref, lags, taps, ahead):
    """Where each jump is, to the moment: where one lag stops fitting and the
    next one starts."""
    Xs = X[TUNE]
    for p in range(1, len(lags.cuts)):
        cut = lags.cuts[p]
        a, b = max(0, cut - 80), min(len(lags.at), cut + 80)
        U = stft_late(ref, lags.all(), TUNE)
        A = regressors(U, taps, ahead)
        w = np.broadcast_to(1 / (np.mean(np.abs(Xs) ** 2, 1, keepdims=True) + 1e-9), Xs.shape).astype(np.float32).copy()
        inside = w[:, a:b].copy()
        w[:, a:b] = 0
        h = fit(Xs, A, w, ridges(Xs, U, taps))
        cost = []
        for lag in (lags.lags[p - 1], lags.lags[p]):
            U = stft_late(ref, lag + lags.drift * lags.at, TUNE)
            S = less(Xs, regressors(U, taps, ahead), h)[:, a:b]
            cost.append(np.sum(np.abs(S) ** 2 * inside, 0))
        # Before the cut the first one's, after it the second's.
        total = np.concatenate([[0], np.cumsum(cost[0])]) + np.concatenate([np.cumsum(cost[1][::-1])[::-1], [0]])
        lags.cuts[p] = a + int(total.argmin())


def cancel(mic, ref, taps=16, ahead=1, rounds=3, sure=10.0, tuned=True, jumps=True, local=0.03, every=3.0):
    mic = np.asarray(mic, np.float32)
    ref = np.asarray(ref, np.float32)
    if len(mic) < RATE or np.max(np.abs(ref), initial=0) < 1e-5:
        return mic, {"sure": 0.0}
    ref = ref / (np.sqrt(np.mean(ref**2)) + 1e-9) * 0.1
    side = None
    if ref.ndim > 1:
        ref, side = ref.mean(1), (ref[:, 0] - ref[:, 1]) / 2
    lag, drift, how = find(mic, ref)
    pieces = track(mic, ref) if jumps else []
    if len(pieces) < 2:
        pieces = [(0, lag)]
    told = {"lag": lag, "drift": drift, "sure": how, "pieces": pieces}
    if how < sure:
        return mic, told
    X = stft(mic)
    T = X.shape[1]
    lags = Lags(T, pieces, drift if len(pieces) < 2 else 0.0)
    if len(pieces) > 1:
        place(X, ref, lags, taps, ahead)
    if tuned:
        tune(X, ref, lags, taps, ahead)
        if len(pieces) > 1:
            place(X, ref, lags, taps, ahead)
            tune(X, ref, lags, taps, ahead)
    told |= {"drift": lags.drift, "pieces": list(zip(lags.cuts, lags.lags))}
    U = [stft_late(r, lags.all()) for r in (ref, side) if r is not None]
    S = np.empty_like(X)
    # A few frequencies at a time: it's quicker, and takes little memory.
    for f in range(0, len(X), 27):
        g = slice(f, f + 27)
        A, _h, s, w, ridge = rounds_of(X[g], [u[g] for u in U], taps, ahead, rounds)
        if local:
            s = nearby(s, A, w, ridge / local, every)
        S[g] = s
    return istft(S, len(mic)), told


def nearby(S, A, w, ridge, every):
    """What's left once each few seconds have their own small change to the
    filter (the phone moves), each stretch fading into the next."""
    T = S.shape[1]
    half = max(8, int(every * RATE / HOP / 2))
    if T < 3 * half:
        return S
    out, sure = np.zeros_like(S), np.zeros(T, np.float32)
    for mid in range(half, T, half):
        a, b = mid - half, min(T, mid + half)
        if T - mid < half:
            b = T
        fade = 1 - np.abs(np.arange(a, b) - mid + 0.5) / (half + 1)
        fade = np.maximum(fade, 1e-3).astype(np.float32)
        a_ = A[:, a:b]
        h = fit(S[:, a:b], a_, w[:, a:b], ridge)
        out[:, a:b] += less(S[:, a:b], a_, h) * fade
        sure[a:b] += fade
    return out / sure
