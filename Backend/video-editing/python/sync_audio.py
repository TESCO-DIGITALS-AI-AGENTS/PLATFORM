"""Line up two recordings of the same moment. usage: sync_audio.py <a 8kHz mono wav> <b 8kHz mono wav>
offset is the time in b that matches time 0 in a. confidence compares the best match with the next best one."""
import sys, wave
import numpy as np
from common import emit

RATE, HOP = 8000, 80                                     # 100 steps a second first, single samples after


def read(p):
    with wave.open(p, "rb") as w: return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768


def shape(x):
    """How much energy starts in each of a few bands, which survives different microphones and levels."""
    n = 256; pad = np.pad(x, (n // 2, n)); count = max(1, (len(pad) - n) // HOP); win = np.hanning(n).astype(np.float32); out = np.zeros((count, 8), np.float32)
    for i in range(0, count, 4000):
        idx = np.arange(i, min(count, i + 4000))[:, None] * HOP + np.arange(n); s = np.abs(np.fft.rfft(pad[idx] * win, axis=1))[:, 3:123]
        out[idx[:, 0] // HOP] = np.log(1e-3 + s.reshape(len(idx), 8, 15).mean(2))
    d = np.maximum(0, np.diff(out, axis=0, prepend=out[:1])); return (d - d.mean(0)) / (d.std(0) + 1e-6)


def cross(a, b):
    """score[k] for b shifted by k - (len(a) - 1) steps against a."""
    size = 1 << int(np.ceil(np.log2(len(a) + len(b)))); total = 0
    a, b = np.atleast_2d(a.T).T, np.atleast_2d(b.T).T
    for i in range(a.shape[1]): total = total + np.fft.irfft(np.fft.rfft(b[:, i], size) * np.conj(np.fft.rfft(a[:, i], size)), size)
    return np.concatenate([total[size - len(a) + 1:], total[:len(b)]])


a, b = read(sys.argv[1]), read(sys.argv[2])
sa, sb = shape(a), shape(b); c = cross(sa, sb); k = int(np.argmax(c)); best = c[k]
near = np.ones(len(c), bool); near[max(0, k - 30):k + 31] = False
rest = c[near]; second = float(rest.max()) if rest.size else 0
sharp = (best - rest.mean()) / (rest.std() + 1e-6) if rest.size else 0
lag = (k - (len(sa) - 1)) * HOP
# Fine position from the sound itself, within a few hundredths of a second, on the loudest matching stretch.
lo, hi = max(0, -lag), min(len(a), len(b) - lag)
if hi - lo > RATE // 2:
    size = min(hi - lo, RATE * 20); power = np.convolve(a[lo:hi] ** 2, np.ones(1), "same"); steps = range(lo, hi - size + 1, RATE) or [lo]
    at = max(steps, key=lambda s: float(power[s - lo:s - lo + size].sum())); m = 400
    x = a[at:at + size]; y = np.zeros(size + 2 * m, np.float32); s0 = at + lag - m; p0, p1 = max(0, s0), min(len(b), s0 + len(y)); y[p0 - s0:p1 - s0] = b[p0:p1]
    n = 1 << int(np.ceil(np.log2(len(y) + size))); r = np.fft.irfft(np.fft.rfft(y, n) * np.conj(np.fft.rfft(x, n)), n)[:2 * m + 1]; lag += int(np.argmax(np.abs(r))) - m
emit("result", offset=round(lag / RATE, 4), confidence=round(float(sharp), 2), margin=round(float(best / max(1e-6, second)), 3))
