"""Waveform, per-second loudness and beats from a mono 16-bit WAV at 22050 Hz.

usage: analyze_audio.py <audio.wav> [--beats]
"""
import sys, wave
import numpy as np
from common import emit

with wave.open(sys.argv[1], "rb") as w:
    sr, n = w.getframerate(), w.getnframes()
    x = np.frombuffer(w.readframes(n), np.int16).astype(np.float32) / 32768
if not len(x):
    emit("result", peaks=[], loud=[], beats=[], bpm=0); sys.exit(0)
dur = len(x) / sr

count = int(min(4000, max(200, dur * 20)))
edges = np.linspace(0, len(x), count + 1).astype(int)
peaks = [round(float(np.abs(x[a:b]).max()) if b > a else 0, 3) for a, b in zip(edges[:-1], edges[1:])]
half = sr // 2
loud = [round(float(np.sqrt((x[i:i + half] ** 2).mean())), 4) for i in range(0, len(x), half)]


def beat_track(x, sr):
    """Spectral-flux onsets, tempo by autocorrelation, then dynamic programming (Ellis 2007)."""
    hop, size = 256, 1024
    if len(x) < sr * 3: return [], 0
    x = x[: sr * 900]
    win = np.hanning(size).astype(np.float32)
    frames = (len(x) - size) // hop
    bands = np.unique(np.geomspace(2, size // 2, 40).astype(int))
    mel = np.empty((frames, len(bands) - 1), np.float32)
    for s in range(0, frames, 2048):
        idx = np.arange(s, min(frames, s + 2048))[:, None] * hop + np.arange(size)[None]
        spec = np.abs(np.fft.rfft(x[idx] * win, axis=1))
        mel[s:s + len(idx)] = np.log1p(20 * np.add.reduceat(spec, bands[:-1], axis=1) / np.diff(bands))
    flux = np.maximum(0, np.diff(mel, axis=0, prepend=mel[:1])).sum(1)
    rate = sr / hop
    k = int(rate * 0.5) | 1
    flux = np.maximum(0, flux - np.convolve(np.pad(flux, k // 2, mode="edge"), np.ones(k) / k, "valid")[: len(flux)])
    if flux.std() < 1e-6: return [], 0
    o = flux / flux.std()
    # Tempo
    f = np.fft.rfft(o, 2 * len(o)); ac = np.fft.irfft(f * np.conj(f))[: len(o)]
    lags = np.arange(int(rate * 60 / 200), min(len(o) - 1, int(rate * 60 / 55)))
    if len(lags) < 3: return [], 0
    prior = np.exp(-0.5 * (np.log2(60 * rate / lags / 118) / 0.7) ** 2)
    sc = ac[lags] * prior
    two = lags * 2; sc = sc + 0.5 * np.where(two < len(ac), ac[np.minimum(two, len(ac) - 1)], 0) * prior
    if ac[lags].max() < 0.04 * ac[0]: return [], 0
    p = int(np.argmax(sc)); period = float(lags[p])
    if 0 < p < len(sc) - 1:
        a, b, c = sc[p - 1:p + 2]; period += 0.5 * (a - c) / (a - 2 * b + c + 1e-9)
    # Beats
    g = np.exp(-0.5 * (np.arange(-int(period), int(period) + 1) * 32 / period) ** 2)
    local = np.convolve(o, g, "same")
    look = np.arange(-int(2 * period), -int(period / 2))
    cost = -100 * np.log(-look / period) ** 2
    cum, back = local.copy(), np.full(len(o), -1)
    for i in range(int(2 * period), len(o)):
        cand = cum[i + look] + cost
        j = int(np.argmax(cand)); cum[i] = local[i] + cand[j]; back[i] = i + look[j]
    i = len(o) - int(period) + int(np.argmax(cum[-int(period):]))
    out = []
    while i >= 0: out.append(i); i = back[i]
    beat_idx = np.array(out[::-1])
    # Most music holds one tempo. If a steady grid explains the track about as well, prefer it: it stays right through
    # quiet intros and off-beat patterns, where following each onset drifts.
    base = float(np.median(np.diff(beat_idx))) if len(beat_idx) > 2 else period
    top = (0.0, base, 0.0)
    for per in np.arange(base * 0.985, base * 1.015, base / len(o) * 0.8 + 1e-4):
        for ph in np.arange(0, per, 1.0):
            v = float(local[np.round(np.arange(ph, len(o) - 1, per)).astype(int)].sum())
            if v > top[0]: top = (v, per, ph)
    if top[0] > 0.72 * local[beat_idx].sum(): out = list(np.round(np.arange(top[2], len(o) - 1, top[1])).astype(int)[::-1]); steady = 60 * rate / top[1]
    else: steady = 0
    # A frame's energy arrives around its centre.
    beats = (np.array(out[::-1]) * hop + size / 2) / sr
    strong = np.array([local[b] for b in out[::-1]]) > 0.1 * local.max()
    keep = np.where(strong)[0]
    if len(keep) < 4: return [], 0
    beats = beats[keep[0]: keep[-1] + 1]
    return [round(float(b), 3) for b in beats], round(steady or 60 / float(np.median(np.diff(beats))), 1)


beats, bpm = beat_track(x, sr) if "--beats" in sys.argv else ([], 0)
emit("result", peaks=peaks, loud=loud, beats=beats, bpm=bpm)
