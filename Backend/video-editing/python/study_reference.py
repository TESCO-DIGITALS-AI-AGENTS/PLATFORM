"""Measure how a reference video was edited. usage: study_reference.py <proxy.mp4> [sound.wav]

Shot lengths, how each shot begins, camera movement and zoom inside shots, colour, and how cuts relate to sudden sounds.
"""
import math, sys, wave
import cv2
import numpy as np
from common import emit

cv2.setNumThreads(4)
cap = cv2.VideoCapture(sys.argv[1]); fps = cap.get(cv2.CAP_PROP_FPS) or 30; total = max(1, int(cap.get(cv2.CAP_PROP_FRAME_COUNT)))
small, look, moves, prev, i = [], [], [], None, 0
while i < 60 * 60 * 10:
    ok, f = cap.read()
    if not ok: break
    k = 240 / max(f.shape[:2]); s = cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA); g = cv2.cvtColor(s, cv2.COLOR_BGR2GRAY); H, W = g.shape; h = cv2.calcHist([cv2.cvtColor(s, cv2.COLOR_BGR2HSV)], [0, 2], None, [16, 16], [0, 180, 0, 256]); cv2.normalize(h, h, 1, 0, cv2.NORM_L1)
    small.append((g.mean(), h.ravel(), cv2.resize(g, (32, 32)).astype(np.float32).ravel()))
    if i % max(1, round(fps / 3)) == 0: look.append((i, s.reshape(-1, 3)[::7].astype(np.float32) / 255))
    m = (0.0, 0.0, 1.0)
    if prev is not None:
        p = cv2.goodFeaturesToTrack(prev, 120, 0.01, 8)
        if p is not None and len(p) >= 8:
            q, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, p, None, winSize=(15, 15), maxLevel=3); ok2 = st.ravel() == 1; c = np.float32([W / 2, H / 2])
            if ok2.sum() >= 8:
                a, inl = cv2.estimateAffinePartial2D(p[ok2] - c, q[ok2] - c, ransacReprojThreshold=1.5)
                if a is not None and inl.mean() > 0.4: m = (float(a[0, 2]) / W, float(a[1, 2]) / H, math.hypot(a[0, 0], a[1, 0]))
    moves.append(m); prev = g; i += 1
    if i % 30 == 0: emit("progress", value=min(0.9, i / total * 0.9))
n = len(small)
if n < 4: emit("error", message="This video is too short to study."); sys.exit(0)
hist = np.array([s[1] for s in small]); tiny = np.array([s[2] for s in small]); lum = np.array([s[0] for s in small])
d = np.zeros(n); d[1:] = np.abs(np.diff(hist, axis=0)).sum(1) / 2; px = np.zeros(n); px[1:] = np.abs(np.diff(tiny, axis=0)).mean(1)
cuts = [(0, 0, "start")]                                               # (first frame of the shot, frames of overlap, kind)
hold = max(3, round(fps * 0.2)); j = 1
while j < n:
    lo, hi = max(1, j - 6), min(n, j + 7); around = np.median(np.concatenate([px[lo:j], px[j + 1:hi]])) if hi - lo > 2 else 0
    if j - cuts[-1][0] >= hold and px[j] > 14 and px[j] > around * 3 + 6 and d[j] > 0.18:
        blur = moves[j - 1]; cuts.append((j, 0, "fast" if max(abs(blur[0]), abs(blur[1])) > 0.05 or around > 11 else "cut")); j += hold; continue
    j += 1
# Slow changes: the picture a third of a second apart is quite different although no single step was.
span = max(4, round(fps * 0.5)); far = np.zeros(n); far[span:] = np.abs(hist[span:] - hist[:-span]).sum(1) / 2; gap = np.zeros(n); gap[span:] = np.abs(tiny[span:] - tiny[:-span]).mean(1); hard = [c[0] for c in cuts]
j = span
while j < n:
    if far[j] > 0.45 and gap[j] > 22 and not any(j - span - 2 <= c <= j + 2 for c in hard):
        e = j + int(np.argmax(far[j:min(n, j + span)])); mid = e - span // 2; dark = lum[max(0, mid - span):min(n, mid + span)].min()
        # In a dissolve the middle looks like the average of both ends.
        mix = np.abs(tiny[mid] - (tiny[max(0, mid - span)] + tiny[min(n - 1, mid + span)]) / 2).mean(); still = np.abs(np.array(moves[max(0, mid - span):mid + span])[:, :2]).max() < 0.02
        kind = "fade" if dark < 18 else "dissolve" if mix < gap[j] * 0.45 or still else None
        if kind and all(abs(mid - c[0]) > span for c in cuts): cuts.append((mid, span, kind))
        j = e + span; continue
    j += 1
for q, (a, o, kind) in enumerate(cuts):                                # a jump next to black is the end of a fade
    if kind in ("cut", "fast"):
        near = lum[max(0, a - round(fps * 0.45)):min(n, a + round(fps * 0.45))]; k = int(np.argmin(near)); low = near[k]
        if low < 16 and lum[max(0, a - round(fps * 0.7))] > low + 12 and lum[min(n - 1, a + round(fps * 0.7))] > low + 12 and np.abs(np.diff(near)).max() < (near.max() - low) * 0.75: cuts[q] = (a, round(fps * 0.5), "fade")
cuts.sort(); shots = []
for q, (a, _, kind) in enumerate(cuts):
    b = cuts[q + 1][0] if q + 1 < len(cuts) else n
    m = np.array(moves[a + 1:max(a + 2, b - 1)]); secs = max(1 / fps, (b - a) / fps); jit = m[:, :2] - np.array([np.convolve(m[:, c], np.ones(min(len(m), 9)) / min(len(m), 9), "same") for c in (0, 1)]).T if len(m) > 9 else m[:, :2] * 0
    shots.append(dict(start=round(a / fps, 3), end=round(b / fps, 3), into=kind, zoom=round(float(np.log(np.clip(m[:, 2], 0.9, 1.1)).sum()) / secs, 4), panX=round(float(m[:, 0].sum()) / secs, 4), panY=round(float(m[:, 1].sum()) / secs, 4), shake=round(float(jit.std()) * 100, 3)))
P = np.concatenate([p for _, p in look]); L = P @ np.float32([0.0722, 0.7152, 0.2126]); lo, hi = np.percentile(L, [5, 95]); mx, mn = P.max(1), P.min(1)


def tint(sel):
    if sel.sum() < 50: return "neutral"
    b, g, r = P[sel].mean(0); warm = r - b; green = g - (r + b) / 2
    return "warm" if warm > 0.035 else "cool blue" if warm < -0.035 else "green" if green > 0.02 else "magenta" if green < -0.02 else "neutral"


colour = dict(brightness=round(float(L.mean()), 3), contrast=round(float(hi - lo), 3), saturation=round(float(((mx - mn) / np.maximum(mx, 0.04)).mean()), 3), warmth=round(float((P[:, 2] - P[:, 0]).mean()), 3), shadows=tint(L < np.percentile(L, 30)), highlights=tint(L > np.percentile(L, 75)))
on = 0.0
if len(sys.argv) > 2:
    w = wave.open(sys.argv[2]); rate = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768; hop = rate // 100
    if len(x) > hop * 50:
        x = np.diff(x, prepend=0); e = np.sqrt(np.add.reduceat(x[:len(x) // hop * hop] ** 2, np.arange(0, len(x) // hop * hop, hop)) / hop); rise = np.maximum(0, e[3:] - e[:-3]); top = np.percentile(rise, 93)
        real = [c[0] / fps for c in cuts[1:]]; hit = [rise[max(0, int((t - 0.14) * 100)):int((t + 0.1) * 100)].max(initial=0) > top for t in real]; on = float(np.mean(hit)) if hit else 0.0
emit("result", shots=shots, colour=colour, soundOnCuts=round(on, 3), fps=fps, seconds=round(n / fps, 3))
