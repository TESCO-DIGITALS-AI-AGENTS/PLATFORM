"""Measure how the camera moves and work out a steadier path. usage: track_motion.py <proxy.mp4> <from> <to> <strength 0..1>

Returns, for each frame, how to move the picture: [seconds, x, y, degrees, zoom]. x and y are fractions of the size.
"""
import math, sys
import cv2
import numpy as np
from common import emit

path, start, end, strength = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
cv2.setNumThreads(4)
cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS) or 30
cap.set(cv2.CAP_PROP_POS_FRAMES, round(start * fps)); total = max(1, round((end - start) * fps))
steps, cuts, prev, W, H = [], [0], None, 1, 1
while len(steps) < total:
    ok, f = cap.read()
    if not ok: break
    k = 480 / max(f.shape[:2]); g = cv2.cvtColor(cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY); H, W = g.shape
    d = (0.0, 0.0, 0.0)
    if prev is not None:
        if cv2.absdiff(g, prev).mean() > 35: cuts.append(len(steps))
        else:
            p = cv2.goodFeaturesToTrack(prev, 300, 0.01, 12)
            if p is not None and len(p) >= 8:
                q, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, p, None, winSize=(21, 21), maxLevel=3); keep = st.ravel() == 1; c = np.float32([W / 2, H / 2])
                if keep.sum() >= 8:
                    m, inl = cv2.estimateAffinePartial2D(p[keep] - c, q[keep] - c, ransacReprojThreshold=2)
                    if m is not None and inl.mean() > 0.35: d = (float(m[0, 2]), float(m[1, 2]), math.atan2(m[1, 0], m[0, 0]))
    steps.append(d); prev = g
    if len(steps) % 30 == 0: emit("progress", value=len(steps) / total)
n = len(steps); moves = np.array(steps or [(0, 0, 0)]); cuts.append(n)
out = np.zeros((n, 4)); out[:, 3] = 1
for a, b in zip(cuts[:-1], cuts[1:]):
    if b - a < 4: continue
    raw = np.cumsum(moves[a:b], 0); sig = max(1.0, fps * (0.15 + strength * 1.35)); r = min(b - a - 1, int(sig * 3)); w = np.exp(-0.5 * (np.arange(-r, r + 1) / sig) ** 2); w /= w.sum()
    # Reflect around the end points so that a steady pan keeps its speed at both ends.
    pad = np.concatenate([2 * raw[0] - raw[1:r + 1][::-1], raw, 2 * raw[-1] - raw[-r - 1:-1][::-1]]); smooth = np.stack([np.convolve(pad[:, i], w, "valid") for i in range(3)], 1)
    fix = smooth - raw; fix[:, 0] = np.clip(fix[:, 0], -W * 0.1, W * 0.1); fix[:, 1] = np.clip(fix[:, 1], -H * 0.1, H * 0.1); fix[:, 2] = np.clip(fix[:, 2], -0.1, 0.1)
    s = np.abs(np.sin(fix[:, 2])); need = np.maximum(np.cos(fix[:, 2]) + s * H / W + 2 * np.abs(fix[:, 0]) / W, np.cos(fix[:, 2]) + s * W / H + 2 * np.abs(fix[:, 1]) / H) + 2 * np.maximum(np.abs(fix[:, 0]) / W, np.abs(fix[:, 1]) / H) * s
    out[a:b, 0], out[a:b, 1], out[a:b, 2], out[a:b, 3] = fix[:, 0] / W, fix[:, 1] / H, np.degrees(fix[:, 2]), min(1.3, float(need.max()) + 0.004)
emit("result", fps=fps, frames=[[round(start + i / fps, 4), *(round(float(v), 6) for v in out[i])] for i in range(n)])
