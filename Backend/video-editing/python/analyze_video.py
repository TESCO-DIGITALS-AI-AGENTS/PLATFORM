"""Scene detection and footage quality, in one pass over a small decoded copy of the video.

usage: analyze_video.py <proxy.mp4> <thumb_dir>
"""
import os, sys
import cv2
import numpy as np
from common import emit

path, out_dir = sys.argv[1], sys.argv[2]
cv2.setNumThreads(3)
cap = cv2.VideoCapture(path)
if not cap.isOpened():
    emit("error", message="The video could not be decoded for analysis."); sys.exit(1)
fps = cap.get(cv2.CAP_PROP_FPS) or 30
total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
step = max(1, round(fps / 12))          # about 12 measurements per second
face = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml"))

T, DIFF, MOTION, SHARP, BRIGHT, CLIP, FX, FY, SHAKE = ([] for _ in range(9))
prev_hsv = prev_gray = prev_hist = None
window = None
i = 0
while True:
    if not cap.grab(): break
    if i % step == 0:
        ok, frame = cap.retrieve()
        if not ok: break
        h, w = frame.shape[:2]
        small = cv2.resize(frame, (192, max(2, int(192 * h / w))), interpolation=cv2.INTER_AREA)
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        hist = cv2.calcHist([hsv], [0, 1, 2], None, [12, 6, 6], [0, 180, 0, 256, 0, 256]); cv2.normalize(hist, hist, 1, 0, cv2.NORM_L1)
        full_gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        SHARP.append(float(cv2.Laplacian(cv2.resize(full_gray, (480, max(2, int(480 * h / w)))), cv2.CV_32F).var()))
        BRIGHT.append(float(gray.mean() / 255)); CLIP.append(float((gray > 250).mean()))
        fx = fy = None
        if prev_gray is not None:
            pix = np.abs(hsv.astype(np.int16) - prev_hsv.astype(np.int16)).mean()
            hd = float(np.abs(hist - prev_hist).sum() / 2)
            DIFF.append(float(pix) / 60 + hd)
            if window is None: window = cv2.createHanningWindow((gray.shape[1], gray.shape[0]), cv2.CV_32F)
            (dx, dy), _ = cv2.phaseCorrelate(prev_gray.astype(np.float32), gray.astype(np.float32), window)
            SHAKE.append((dx, dy))
            d = cv2.absdiff(gray, prev_gray).astype(np.float32)
            MOTION.append(float(d.mean() / 255))
            m = np.where(d > 18, d, 0); s = m.sum()
            if s > 500:
                fx = float((m.sum(0) * np.arange(m.shape[1])).sum() / s / m.shape[1]); fy = float((m.sum(1) * np.arange(m.shape[0])).sum() / s / m.shape[0])
        else:
            DIFF.append(0.0); MOTION.append(0.0); SHAKE.append((0.0, 0.0))
        if len(T) % 12 == 0:            # a face, when there is one, is what the crop should keep
            fg = cv2.resize(full_gray, (320, max(2, int(320 * h / w))))
            faces = face.detectMultiScale(fg, 1.15, 5, minSize=(24, 24))
            if len(faces):
                x, y, fw, fh = max(faces, key=lambda f: f[2] * f[3]); FX.append(((x + fw / 2) / fg.shape[1], 5.0)); FY.append((y + fh / 2) / fg.shape[0])
            else: FX.append((fx if fx is not None else 0.5, 1.0 if fx is not None else 0.2)); FY.append(fy if fy is not None else 0.5)
        else: FX.append((fx if fx is not None else 0.5, 1.0 if fx is not None else 0.2)); FY.append(fy if fy is not None else 0.5)
        prev_hsv, prev_gray, prev_hist = hsv, gray, hist
        T.append(i / fps)
        if len(T) % 60 == 0: emit("progress", value=min(0.95, i / total))
    i += 1
cap.release()
if not T:
    emit("error", message="The video has no readable frames."); sys.exit(1)
duration = i / fps
T, DIFF, MOTION, SHARP, BRIGHT, CLIP = map(np.array, (T, DIFF, MOTION, SHARP, BRIGHT, CLIP))
SHAKE = np.array(SHAKE)

# A cut is a jump that towers over its neighbourhood, not merely fast movement.
cuts = [0.0]
for k in range(1, len(T)):
    lo, hi = max(1, k - 8), min(len(T), k + 9)
    around = np.delete(DIFF[lo:hi], k - lo)
    ref = float(np.median(around)) if len(around) else 0
    if DIFF[k] > max(0.32, ref * 3.2 + 0.08) and DIFF[k] >= DIFF[lo:hi].max() and T[k] - cuts[-1] > 0.3:
        cuts.append(float(T[k]))

# Cuts were found on sampled frames; pin each one to the exact frame.
if step > 1 and len(cuts) > 1:
    cap = cv2.VideoCapture(path)
    for n, c in enumerate(cuts[1:], 1):
        first = max(0, round(c * fps) - step); cap.set(cv2.CAP_PROP_POS_FRAMES, first)
        last, best = None, (-1, c)
        for j in range(step + 1):
            ok, f = cap.read()
            if not ok: break
            g = cv2.cvtColor(cv2.resize(f, (96, 54)), cv2.COLOR_BGR2HSV).astype(np.int16)
            if last is not None: best = max(best, (float(np.abs(g - last).mean()), (first + j) / fps))
            last = g
        cuts[n] = best[1]
    cap.release()
edges = cuts + [duration]

sharp_n = np.clip(np.log1p(SHARP) / np.log1p(1500), 0, 1)
light = 1 - np.clip(np.abs(BRIGHT - 0.48) / 0.48, 0, 1) ** 1.5
move = np.clip(MOTION / 0.06, 0, 1)
interest = np.where(move < 0.6, move / 0.6, 1 - (move - 0.6) * 0.5)      # some movement is good, chaos is not
score = np.clip(0.4 * sharp_n + 0.25 * light + 0.35 * interest, 0, 1)

os.makedirs(out_dir, exist_ok=True)
cap = cv2.VideoCapture(path)
scenes = []
for n in range(len(edges) - 1):
    a, b = edges[n], edges[n + 1]
    sel = (T >= a) & (T < b)
    if not sel.any(): sel[np.argmin(np.abs(T - a))] = True
    idx = np.where(sel)[0]
    inner = idx[1:] if len(idx) > 1 else idx      # the first sample carries the cut itself
    br, sh, mo = float(BRIGHT[idx].mean()), float(np.median(sharp_n[idx])), float(np.median(move[inner]))
    jitter = float(np.abs(np.diff(SHAKE[inner], axis=0)).mean()) if len(inner) > 3 else 0.0
    flags = []
    if br < 0.03: flags.append("black")
    elif br < 0.13: flags.append("dark")
    if float(CLIP[idx].mean()) > 0.45: flags.append("overexposed")
    if sh < 0.33 and br >= 0.03: flags.append("blurry")
    if float(MOTION[inner].mean()) < 0.0008: flags.append("static")
    if jitter > 2.2: flags.append("shaky")
    if b - a < 0.4: flags.append("too_short")
    w = np.array([FX[j][1] for j in idx]); fx = float((np.array([FX[j][0] for j in idx]) * w).sum() / w.sum()); fy = float(np.mean([FY[j] for j in idx]))
    best = idx[int(np.argmax(score[idx]))]
    cap.set(cv2.CAP_PROP_POS_FRAMES, round(T[best] * fps)); ok, frame = cap.read()
    name = f"scene_{n:04d}.jpg"
    if ok:
        s = 480 / max(frame.shape[:2])
        cv2.imwrite(os.path.join(out_dir, name), cv2.resize(frame, None, fx=min(1, s), fy=min(1, s), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 82])
    sig = []                                       # fingerprints of three moments, to spot repeated shots
    for part in (0.2, 0.5, 0.8):
        cap.set(cv2.CAP_PROP_POS_FRAMES, min(i - 1, round((a + (b - a) * part) * fps))); good_read, f = cap.read()
        if good_read:
            g = cv2.resize(cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (0, 0), 3), (9, 8), interpolation=cv2.INTER_AREA).astype(np.int16)
            v = cv2.resize(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (8, 9), interpolation=cv2.INTER_AREA).astype(np.int16)
            sig.append(np.packbits(np.concatenate([(g[:, 1:] > g[:, :-1] + 1).ravel(), (v[1:] > v[:-1] + 1).ravel()])).tobytes().hex())
    scenes.append(dict(sig=sig, index=n, start=round(a, 3), end=round(b, 3), thumb=name if ok else "", motion=round(mo, 3), sharpness=round(sh, 3), brightness=round(br, 3), loudness=0,
                       score=round(float(score[idx].mean()), 3), flags=flags, highlight=False, focusX=round(min(.95, max(.05, fx)), 3), focusY=round(min(.95, max(.05, fy)), 3)))
cap.release()

good = [s for s in scenes if not s["flags"]] or scenes
bar = np.quantile([s["score"] for s in good], 0.7)
for s in good:
    if s["score"] >= bar and not s["flags"]: s["highlight"] = True

samples = []
for t0 in np.arange(0, duration, 0.5):
    sel = (T >= t0) & (T < t0 + 0.5)
    if sel.any(): samples.append(dict(t=round(float(t0), 2), motion=round(float(move[sel].mean()), 3), sharpness=round(float(sharp_n[sel].mean()), 3), brightness=round(float(BRIGHT[sel].mean()), 3), score=round(float(score[sel].mean()), 3)))
emit("result", scenes=scenes, samples=samples[:8000], duration=round(duration, 3))
