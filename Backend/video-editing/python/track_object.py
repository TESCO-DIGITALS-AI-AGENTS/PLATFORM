"""Follow one thing through a shot. usage: track_object.py <proxy.mp4> <from> <to> <at> <x> <y> <w> <h>

x, y, w and h are the centre and size of the thing at the time `at`, as fractions of the picture. It is followed
forwards and backwards from there. Returns [seconds, x, y, w, h, sure] for each frame, and the parts where it was lost.

Two methods check each other: many small points followed from frame to frame give smooth movement and size, and a
search for the way the thing looked (at the start, and recently) stops it from drifting away or jumping to something else.
"""
import sys
import cv2
import numpy as np
from common import emit

path = sys.argv[1]; start, end, at, cx, cy, bw, bh = map(float, sys.argv[2:9])
cv2.setNumThreads(4)
cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS) or 30
first = max(0, round(start * fps)); total = max(2, round((end - start) * fps) + 1); cap.set(cv2.CAP_PROP_POS_FRAMES, first)
frames = []
while len(frames) < total:
    ok, f = cap.read()
    if not ok: break
    k = 640 / max(f.shape[:2]); frames.append(cv2.cvtColor(cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY))
    if len(frames) > 60 * 90: break                                  # a minute and a half at 60 fps is plenty for one shot
if len(frames) < 2: emit("error", message="This part of the video could not be read."); sys.exit(0)
H, W = frames[0].shape; seed = min(len(frames) - 1, max(0, round((at - start) * fps)))
box0 = np.float64([cx * W, cy * H, max(12, bw * W), max(12, bh * H)])


def crop(g, b, pad=1.0):
    w, h = max(8, int(b[2] * pad)), max(8, int(b[3] * pad)); return cv2.getRectSubPix(g, (min(w, W), min(h, H)), (float(b[0]), float(b[1])))
def norm(p, s=(48, 48)): return cv2.resize(p, s, interpolation=cv2.INTER_AREA)
def alike(a, b): return float(cv2.matchTemplate(norm(a), norm(b), cv2.TM_CCOEFF_NORMED)[0, 0])


def search(g, b, tpl, reach):
    """Best place for the look `tpl` near the box b."""
    x0, y0 = int(max(0, b[0] - b[2] / 2 - reach)), int(max(0, b[1] - b[3] / 2 - reach)); x1, y1 = int(min(W, b[0] + b[2] / 2 + reach)), int(min(H, b[1] + b[3] / 2 + reach))
    area = g[y0:y1, x0:x1]; best = (-1, None)
    for s in (0.94, 1.0, 1.06):
        w, h = int(b[2] * s), int(b[3] * s)
        if w < 8 or h < 8 or area.shape[0] < h or area.shape[1] < w: continue
        r = cv2.matchTemplate(area, cv2.resize(tpl, (w, h), interpolation=cv2.INTER_AREA), cv2.TM_CCOEFF_NORMED); _, v, _, p = cv2.minMaxLoc(r)
        if v > best[0]: best = (v, np.float64([x0 + p[0] + w / 2, y0 + p[1] + h / 2, w, h]))
    return best


def follow(order, report):
    """Boxes for the frames in `order`, starting from the known box in the first of them."""
    out = {order[0]: (box0.copy(), 1.0)}; b = box0.copy(); look0 = crop(frames[order[0]], b); look = look0; lost = 0
    for n, (i, j) in enumerate(zip(order[:-1], order[1:])):
        g, q = frames[i], frames[j]
        if cv2.absdiff(g, q).mean() > 24 and alike(crop(g, b, 1.6), crop(q, b, 1.6)) < 0.5:   # another shot begins, and the thing is not in it
            for k in order[n + 1:]: out[k] = (b.copy(), 0.0)
            break
        mask = np.zeros_like(g); w, h = b[2] * 0.42, b[3] * 0.42
        cv2.ellipse(mask, (int(b[0]), int(b[1])), (max(3, int(w)), max(3, int(h))), 0, 0, 360, 255, -1); moved = None
        p = cv2.goodFeaturesToTrack(g, 80, 0.01, 3, mask=mask) if not lost else None
        if p is not None and len(p) >= 4:
            a, s1, _ = cv2.calcOpticalFlowPyrLK(g, q, p, None, winSize=(21, 21), maxLevel=3); z, s2, _ = cv2.calcOpticalFlowPyrLK(q, g, a, None, winSize=(21, 21), maxLevel=3)
            ok = (s1.ravel() == 1) & (s2.ravel() == 1) & (np.linalg.norm((p - z).reshape(-1, 2), axis=1) < 1.0); p1, p2 = p[ok].reshape(-1, 2), a[ok].reshape(-1, 2)
            if len(p1) >= 4:
                d = np.median(p2 - p1, 0); near = np.linalg.norm(p2 - p1 - d, axis=1) < max(2.0, 0.06 * b[2]); s = 1.0
                if near.sum() >= 6:
                    u, v = p1[near], p2[near]; du = np.linalg.norm(u[:, None] - u[None], axis=2); dv = np.linalg.norm(v[:, None] - v[None], axis=2); far = du > 6
                    if far.sum() > 10: s = float(np.clip(np.median(dv[far] / du[far]), 0.95, 1.05)); d = np.median(v, 0) - b[:2] - (np.median(u, 0) - b[:2]) * s
                if near.mean() > 0.4: moved = np.float64([b[0] + d[0], b[1] + d[1], b[2] * s, b[3] * s])
        guess = moved if moved is not None else b
        score = alike(crop(q, guess), look) if moved is not None else -1
        if score < 0.6:                                               # points are unsure: look for it
            v, f = search(q, guess, look, max(b[2], b[3]) * (0.6 + min(2.5, lost * 0.15)))
            v0, f0 = search(q, guess, look0, max(b[2], b[3]) * (0.6 + min(2.5, lost * 0.15)))
            if v0 > v: v, f = v0, f0
            if f is not None and v > max(0.62 if lost else 0.5, score): guess, score = f, v
        elif n % 6 == 0:                                              # take out slow drift with the first look
            v, f = search(q, guess, look0, max(4, b[2] * 0.12))
            if f is not None and v > 0.8: guess[:2] = guess[:2] * 0.6 + f[:2] * 0.4
        gone = guess[0] < -b[2] * 0.3 or guess[1] < -b[3] * 0.3 or guess[0] > W + b[2] * 0.3 or guess[1] > H + b[3] * 0.3
        if score < 0.42 or gone: lost += 1; out[j] = (b.copy(), 0.0)
        else:
            lost = 0; b = guess; b[2] = np.clip(b[2], 8, W * 1.5); b[3] = np.clip(b[3], 8, H * 1.5); out[j] = (b.copy(), float(score))
            if score > 0.7 and n % 4 == 0: look = crop(q, b)
        if n % 15 == 0: report(n + 1)
    return out


n = len(frames); done = follow(list(range(seed, n)), lambda k: emit("progress", value=k / n)); done.update(follow(list(range(seed, -1, -1)), lambda k: emit("progress", value=(n - seed + k) / n)))
raw = np.array([done[i][0] for i in range(n)]); sure = np.array([done[i][1] for i in range(n)]); good = np.flatnonzero(sure > 0)
for c in range(4): raw[:, c] = np.interp(np.arange(n), good, raw[good, c])   # glide across short gaps
sig = np.array([0.03, 0.03, 0.12, 0.12]) * fps
for c in range(4):
    r = int(max(1, sig[c] * 3)); w = np.exp(-0.5 * (np.arange(-r, r + 1) / max(0.5, sig[c])) ** 2); w /= w.sum(); raw[:, c] = np.convolve(np.concatenate([2 * raw[0, c] - raw[1:r + 1, c][::-1], raw[:, c], 2 * raw[-1, c] - raw[-r - 1:-1, c][::-1]]) if n > r + 1 else np.pad(raw[:, c], r, "edge"), w, "valid")
gaps, a = [], None
for i, v in enumerate([*sure, 1]):
    if v == 0 and a is None: a = i
    elif v > 0 and a is not None:
        if (i - a) / fps > 0.25: gaps.append([round(start + a / fps, 2), round(start + i / fps, 2)])
        a = None
emit("result", points=[[round((first + i) / fps, 4), *(round(float(v), 5) for v in (raw[i, 0] / W, raw[i, 1] / H, raw[i, 2] / W, raw[i, 3] / H)), round(float(sure[i]), 3)] for i in range(n)], lost=gaps, held=round(float((sure > 0).mean()), 3))
