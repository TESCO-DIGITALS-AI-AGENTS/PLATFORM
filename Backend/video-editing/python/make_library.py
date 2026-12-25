"""Compose the built-in music and sound effects. Every sound is synthesised here, so there is nothing to license.

usage: make_library.py <out_dir>    writes WAV files and library.json
"""
import json, os, sys, wave
import numpy as np

SR = 44100
rng = np.random.default_rng(7)
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)

def env(n, a, d, s, r):
    a, d, r = (max(1, int(x * SR)) for x in (a, d, r)); hold = max(0, n - a - d - r)
    return np.concatenate([np.linspace(0, 1, a), np.linspace(1, s, d), np.full(hold, s), np.linspace(s, 0, r)])[:n]
def lowpass(x, cut):
    f = np.fft.rfft(x); w = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(f / (1 + (w / cut) ** 4), len(x))
def highpass(x, cut):
    f = np.fft.rfft(x); w = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(f * (1 - 1 / (1 + (w / cut) ** 4)), len(x))
def saw(f, n, det=0.0, parts=14):
    t = np.arange(n) / SR; ph = rng.random() * 6
    return sum(np.sin(2 * np.pi * f * (1 + det) * k * t + ph * k) / k for k in range(1, parts) if f * k < 16000) * 0.5
def pad(m, n, cut=1400):
    x = sum(saw(hz(m), n, d, 9) for d in (-0.004, 0.0, 0.005)); return lowpass(x, cut) * env(n, 0.5, 0.3, 0.8, 0.6) * 0.3
def pluck(m, n, decay=3.5, bright=6):
    t = np.arange(n) / SR; return sum(np.sin(2 * np.pi * hz(m) * k * t) * np.exp(-t * decay * (1 + 0.6 * k)) / k ** 1.2 for k in range(1, bright)) * np.minimum(1, t * 400)
def epiano(m, n):
    t = np.arange(n) / SR; f = hz(m); return np.sin(2 * np.pi * f * t + 1.4 * np.exp(-t * 4) * np.sin(2 * np.pi * f * 2 * t)) * np.exp(-t * 1.6) * np.minimum(1, t * 200)
def bass(m, n, growl=0.0):
    t = np.arange(n) / SR; x = np.sin(2 * np.pi * hz(m) * t) + 0.3 * np.sin(4 * np.pi * hz(m) * t); return np.tanh(x * (1 + growl)) * env(n, 0.005, 0.05, 0.8, 0.05)
def kick(v=1.0, long=0.35):
    n = int(long * SR); t = np.arange(n) / SR; return v * np.sin(2 * np.pi * (45 * t + 90 / 28 * (1 - np.exp(-28 * t)))) * np.exp(-t * 9 * 0.35 / long)
def snare():
    n = int(0.22 * SR); t = np.arange(n) / SR; return 0.5 * highpass(rng.normal(0, 1, n), 1200) * np.exp(-t * 20) * 0.6 + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 26)
def clap():
    n = int(0.25 * SR); t = np.arange(n) / SR; e = sum(np.where(t >= d, np.exp(-(t - d) * (90 if d < 0.02 else 18)), 0) for d in (0, 0.011, 0.022)); return highpass(rng.normal(0, 1, n), 900) * e * 0.22
def hat(open_=False):
    n = int((0.25 if open_ else 0.06) * SR); t = np.arange(n) / SR; return highpass(rng.normal(0, 1, n), 7000) * np.exp(-t * (14 if open_ else 75)) * 0.22

class Track:
    def __init__(s, bpm, bars): s.b = 60 / bpm; s.n = int(bars * 4 * s.b * SR); s.L = np.zeros(s.n + SR * 3); s.R = np.zeros(s.n + SR * 3)
    def add(s, x, beat, g=1.0, p=0.0):
        i = int(beat * s.b * SR)
        if i >= s.n: return
        x = x[: len(s.L) - i]; s.L[i:i + len(x)] += x * g * min(1, 1 - p); s.R[i:i + len(x)] += x * g * min(1, 1 + p)
    def ln(s, beats): return int(beats * s.b * SR)
    def done(s, wet=0.25, size=1.6, tail=1.5):
        n = int(size * SR); d = np.exp(-np.arange(n) / SR * 4 / size); res = []
        for ch in (s.L, s.R):
            ir = lowpass(rng.normal(0, 1, n), 5000) * d; ir /= np.sqrt((ir ** 2).sum()); m = len(ch) + n
            res.append(ch + wet * np.fft.irfft(np.fft.rfft(ch, m) * np.fft.rfft(ir, m), m)[: len(ch)])
        x = np.stack(res, 1)[: s.n + int(tail * SR)]; f = int(tail * SR); x[-f:] *= np.linspace(1, 0, f)[:, None]
        return np.tanh(x / np.abs(x).max() * 1.6) * 0.8

def save(name, x):
    if x.ndim == 1: x = np.stack([x, x], 1)
    x = np.clip(x, -1, 1)
    with wave.open(os.path.join(out, name + ".wav"), "wb") as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32000).astype("<i2").tobytes())

lib = []
def music(id, name, mood, bpm, x): save(id, x); lib.append(dict(id=id, name=name, role="music", tags=[mood], bpm=bpm)); print(id, flush=True)
def sfx(id, name, tags, x): x = x / np.abs(x).max() * 0.85; save(id, x); lib.append(dict(id=id, name=name, role="sfx", tags=tags)); print(id, flush=True)

# --- Music ---
t = Track(72, 20); ch = [[45, 57, 60, 64], [41, 53, 57, 60], [48, 55, 60, 64], [43, 55, 59, 62]]
for bar in range(20):
    c = ch[bar % 4]; lift = min(1, bar / 10)
    for k, m in enumerate(c): t.add(pad(m, t.ln(4.4), 700 + 1400 * lift), bar * 4, 0.55, (k - 1.5) * 0.3)
    t.add(bass(c[0] - 12, t.ln(3.8)), bar * 4, 0.35)
    if bar >= 4:
        for i in range(8): t.add(pluck(c[1 + i % 3] + 12, t.ln(2), 2.2), bar * 4 + i * 0.5, 0.16 * lift, 0.5 * (-1) ** i)
    if bar >= 8:
        t.add(kick(1, 0.9), bar * 4, 0.8); t.add(kick(0.7, 0.7), bar * 4 + 2.5, 0.6)
    if bar >= 12: t.add(lowpass(snare(), 2500), bar * 4 + 2, 0.7)
music("rising-horizon", "Rising Horizon", "cinematic", 72, t.done(0.5, 3))

t = Track(84, 20); ch = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]]
for bar in range(20):
    c = ch[bar % 4]
    for i, k in enumerate([0, 2, 1, 3, 2, 1, 3, 2]): t.add(pluck(c[k] + 12, t.ln(3), 1.6, 5), bar * 4 + i * 0.5, 0.32 if i % 4 == 0 else 0.22, 0.35 * (-1) ** i)
    if bar >= 2:
        for m in c: t.add(pad(m, t.ln(4.3), 900), bar * 4, 0.28)
    if bar >= 4: t.add(bass(c[0] - 12, t.ln(3.5)), bar * 4, 0.4); t.add(kick(0.8), bar * 4, 0.5); t.add(kick(0.5), bar * 4 + 2, 0.45)
    if bar >= 8:
        for i in range(4): t.add(hat(), bar * 4 + i + 0.5, 0.5, 0.3)
music("silk-and-gold", "Silk and Gold", "elegant", 84, t.done(0.4, 2.2))

t = Track(122, 32); ch = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 65]]
for bar in range(32):
    c = ch[(bar // 2) % 4]; full = bar >= 4
    for i in range(4):
        if full: t.add(kick(), bar * 4 + i, 0.95)
        t.add(hat(True), bar * 4 + i + 0.5, 0.55, 0.15)
        if full and i % 2: t.add(clap(), bar * 4 + i, 1.1)
    for s in (0.5, 1.25, 2.5, 3.25):
        for k, m in enumerate(c): t.add(lowpass(saw(hz(m), t.ln(0.45), 0.003), 1000 + 80 * bar) * env(t.ln(0.45), 0.004, 0.1, 0.3, 0.08), bar * 4 + s, 0.17, (k - 1.5) * 0.35)
    if full:
        for i in range(8):
            if i % 2: t.add(bass(c[0] - 24 + (12 if i % 4 == 3 else 0), t.ln(0.42), 0.5), bar * 4 + i * 0.5, 0.5)
music("runway-122", "Runway 122", "house", 122, t.done(0.18, 1.2))

t = Track(140, 36)
roots = [33, 33, 36, 31]
for bar in range(36):
    r = roots[(bar // 2) % 4]; full = bar >= 4
    for i, m in enumerate([r + 36, r + 39, r + 43, r + 39, r + 46, r + 43, r + 39, r + 36]): t.add(pluck(m, t.ln(1), 6, 4), bar * 4 + i * 0.5, 0.2, 0.4 * (-1) ** i)
    if full:
        for b in ((0, 1.75, 2.5) if bar % 2 else (0, 0.75, 2.75)): t.add(kick(1, 0.3), bar * 4 + b, 0.9); t.add(bass(r, t.ln(1.4), 1.5), bar * 4 + b, 0.6)
        t.add(snare(), bar * 4 + 2, 1.2); t.add(clap(), bar * 4 + 2, 0.8)
        for i in range(8): t.add(hat(), bar * 4 + i * 0.5, 0.6, 0.2)
        if bar % 4 == 3:
            for i in range(6): t.add(hat(), bar * 4 + 3 + i / 6, 0.4 + i * 0.05, -0.3 + i * 0.1)
music("concrete-140", "Concrete 140", "street", 140, t.done(0.14, 0.9))

t = Track(78, 20); ch = [[50, 60, 65, 69], [55, 59, 65, 69], [48, 59, 64, 67], [45, 57, 60, 67]]
for bar in range(20):
    c = ch[bar % 4]
    for m in c[1:]: t.add(epiano(m, t.ln(2.6)), bar * 4 + 0.02, 0.22); t.add(epiano(m, t.ln(1.2)), bar * 4 + 2.6, 0.13)
    t.add(bass(c[0] - 12, t.ln(1.6)), bar * 4, 0.45); t.add(bass(c[0] - 12, t.ln(0.8)), bar * 4 + 2.6, 0.35)
    if bar >= 2:
        for b in (0, 2.6): t.add(lowpass(kick(), 1800), bar * 4 + b, 0.8)
        for b in (1, 3): t.add(lowpass(snare(), 3500), bar * 4 + b, 0.7)
        for i in range(8): t.add(hat(), bar * 4 + i * 0.5 + (0.09 if i % 2 else 0), 0.3)
x = t.done(0.25, 1.4); x += lowpass(rng.normal(0, 1, len(x)), 6000)[:, None] * 0.006
music("late-window", "Late Window", "lofi", 78, x)

t = Track(116, 32); ch = [[48, 60, 64, 67], [55, 59, 62, 67], [57, 60, 64, 69], [53, 60, 65, 69]]
for bar in range(32):
    c = ch[bar % 4]; full = bar >= 4
    for i, k in enumerate([1, 2, 3, 2, 1, 3, 2, 3]): t.add(pluck(c[k] + 12, t.ln(1.2), 4.5), bar * 4 + i * 0.5, 0.3, 0.3 * (-1) ** i)
    for m in c[1:]: t.add(pluck(m, t.ln(1.5), 3), bar * 4, 0.25)
    if full:
        for i in range(4): t.add(kick(0.9), bar * 4 + i, 0.75)
        for b in (1, 3): t.add(clap(), bar * 4 + b, 1.2)
        for i in range(4): t.add(bass(c[0] - 12, t.ln(0.8)), bar * 4 + i, 0.4); t.add(hat(), bar * 4 + i + 0.5, 0.6)
music("bright-side", "Bright Side", "upbeat", 116, t.done(0.2, 1.1))

t = Track(104, 28); ch = [[48, 55, 64, 67], [50, 57, 62, 66], [52, 59, 64, 67], [48, 55, 64, 67]]
for bar in range(28):
    c = ch[bar % 4]
    for i in range(8): t.add(pluck(c[1 + i % 3], t.ln(0.6), 9), bar * 4 + i * 0.5, 0.3, 0.2 * (-1) ** i)
    for m in c: t.add(pad(m, t.ln(4.2), 1500), bar * 4, 0.2 + 0.2 * min(1, bar / 12))
    if bar >= 4: t.add(kick(0.8), bar * 4, 0.7); t.add(kick(0.8), bar * 4 + 2, 0.7); t.add(bass(c[0] - 12, t.ln(3.6)), bar * 4, 0.35)
    if bar >= 8: t.add(clap(), bar * 4 + 1, 0.7); t.add(clap(), bar * 4 + 3, 0.7)
music("clear-signal", "Clear Signal", "corporate", 104, t.done(0.3, 1.6))

# --- Sound effects ---
def sweep(sec, f0, f1, peak):
    n = int(sec * SR); s = rng.normal(0, 1, n); res = np.zeros(n); size = 2048; w = np.hanning(size)
    for i in range(0, n - size, size // 4):
        c = f0 * (f1 / f0) ** (i / n); f = np.fft.rfft(s[i:i + size] * w); q = np.fft.rfftfreq(size, 1 / SR); res[i:i + size] += np.fft.irfft(f * np.exp(-0.5 * (np.log2((q + 1) / c) / 0.5) ** 2)) * w
    u = np.arange(n) / n; return res * np.where(u < peak, (u / peak) ** 2, ((1 - u) / (1 - peak)) ** 1.5)
sfx("whoosh", "Whoosh", ["transition", "movement"], sweep(0.7, 300, 5000, 0.55))
sfx("whoosh-low", "Deep Whoosh", ["transition"], sweep(1.1, 90, 1200, 0.6))
sfx("riser", "Riser", ["build", "tension"], sweep(3.0, 200, 9000, 0.97))
n = int(2.2 * SR); tt = np.arange(n) / SR
sfx("impact", "Cinematic Impact", ["hit", "reveal"], np.sin(2 * np.pi * (34 * tt + 5 * (1 - np.exp(-10 * tt)))) * np.exp(-tt * 2.2) + 0.5 * lowpass(rng.normal(0, 1, n), 900) * np.exp(-tt * 7))
sfx("sub-drop", "Sub Drop", ["bass", "drop"], np.sin(2 * np.pi * np.cumsum(90 * np.exp(-tt * 1.3) + 25) / SR) * np.exp(-tt * 1.4))
n = int(1.8 * SR); tt = np.arange(n) / SR
sfx("shimmer", "Logo Shimmer", ["logo", "reveal", "sparkle"], sum(np.where(tt > i * 0.05, np.sin(2 * np.pi * hz(m) * tt) * np.exp(-(tt - i * 0.05).clip(0) * 3.5), 0) for i, m in enumerate([76, 79, 83, 88, 91])))
n = int(0.12 * SR); tt = np.arange(n) / SR
sfx("click", "Interface Click", ["ui"], np.sin(2 * np.pi * 1800 * tt) * np.exp(-tt * 90) + 0.4 * highpass(rng.normal(0, 1, n), 3000) * np.exp(-tt * 200))
n = int(0.28 * SR); tt = np.arange(n) / SR
sfx("shutter", "Camera Shutter", ["photo", "flash"], highpass(rng.normal(0, 1, n), 1800) * (np.exp(-tt * 110) + np.where(tt > 0.09, np.exp(-(tt - 0.09).clip(0) * 80), 0)))
n = int(0.5 * SR); g = np.sign(np.sin(2 * np.pi * np.repeat(rng.uniform(80, 2400, 25), n // 25 + 1)[:n] * np.arange(n) / SR)) * np.repeat(rng.random(25) > 0.3, n // 25 + 1)[:n]
sfx("glitch", "Glitch", ["digital", "streetwear"], lowpass(g.astype(float), 7000) * np.linspace(1, 0.3, n))
json.dump(lib, open(os.path.join(out, "library.json"), "w"), indent=1)
