"""Draws pictures into a frame: position, scale, rotation, opacity, masks, blur, green screen, blend modes,
motion blur and transitions. Every number arrives worked out per frame by shared/src/fx.ts, the same code the
browser preview uses, so this file only draws.

usage: compose.py <job.json>
Frames stream through pipes from and to FFmpeg, so memory use does not grow with the length of the video.
"""
import json, math, queue, subprocess, sys, threading
import cv2
import numpy as np
from common import emit

cv2.setNumThreads(6)
job = json.load(open(sys.argv[1], encoding="utf8"))
W, H, N = job["w"], job["h"], job["frames"]
FF = job["ffmpeg"]
procs = []


class Source:
    """Raw frames from FFmpeg, read ahead on a thread. Holds its last frame when it runs out."""
    def __init__(self, d):
        self.w, self.h, self.c, self.still = d["w"], d["h"], 4 if d.get("alpha") else 3, d.get("still", False)
        self.p = subprocess.Popen([FF, "-hide_banner", "-nostdin", "-v", "error", *d["cmd"], "-f", "rawvideo", "-pix_fmt", "bgra" if self.c == 4 else "bgr24", "-"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0)
        procs.append(self.p); self.err = b""; self.last = None; self.q = queue.Queue(2); self.done = False
        threading.Thread(target=self._log, daemon=True).start(); threading.Thread(target=self._read, daemon=True).start()
    def _log(self):
        for line in self.p.stderr: self.err = (self.err + line)[-3000:]
    def _read(self):
        size = self.w * self.h * self.c
        while True:
            buf = bytearray(size); view = memoryview(buf); got = 0
            while got < size:
                n = self.p.stdout.readinto(view[got:])
                if not n: break
                got += n
            if got < size: break
            self.q.put(np.frombuffer(buf, np.uint8).reshape(self.h, self.w, self.c))
            if self.still: break
        self.q.put(None)
    def next(self):
        if not self.done:
            f = self.q.get()
            if f is None:
                self.done = True
                if self.last is None: self.p.wait(); raise RuntimeError("no frames: " + self.err.decode("utf8", "replace"))
            else: self.last = f
        return self.last
    def close(self):
        if self.p.poll() is None: self.p.kill()
        while not self.done:
            try:
                if self.q.get(timeout=1) is None: break
            except queue.Empty: break
        self.done = True


def gauss(img, sx, sy, border):
    """Gaussian blur. Large radii are done on a smaller copy, which looks the same and is far quicker."""
    k = max(1, min(16, int(min(s for s in (sx, sy) if s > 0) / 4))) if max(sx, sy) > 0 else 1
    if sx < 0.3 and sy < 0.3: return img
    sx, sy = max(sx, 0.01), max(sy, 0.01)
    if k == 1: return cv2.GaussianBlur(img, (0, 0), sx, sigmaY=sy, borderType=border)
    h, w = img.shape[:2]; kx, ky = (k if sx > 2 else 1), (k if sy > 2 else 1)
    px, py = (int(sx * 3) // kx + 1) * kx, (int(sy * 3) // ky + 1) * ky
    big = cv2.copyMakeBorder(img, py, py + (-h) % ky, px, px + (-w) % kx, border, value=0)
    small = cv2.resize(big, (big.shape[1] // kx, big.shape[0] // ky), interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (0, 0), sx / kx, sigmaY=max(0.01, sy / ky), borderType=cv2.BORDER_REPLICATE)
    return cv2.resize(small, (big.shape[1], big.shape[0]), interpolation=cv2.INTER_LINEAR)[py:py + h, px:px + w]


def grid(w, h):
    return (np.arange(w, dtype=np.float32)[None] + 0.5) / w, (np.arange(h, dtype=np.float32)[:, None] + 0.5) / h


def shape(s, w, h, invert):
    """Soft-edged rectangle or ellipse, 0..255. The same ramps as shapeCss in fx.ts."""
    x, y = grid(w, h); f = max(0.004, s["feather"])
    if s["shape"] == "ellipse":
        d = np.sqrt(((x - s["x"]) / (s["w"] / 2)) ** 2 + ((y - s["y"]) / (s["h"] / 2)) ** 2); a = np.clip((1 + f - d) / (2 * f), 0, 1)
    else:
        def ramp(v, c, half): return np.clip((half * (1 + f) - np.abs(v - c)) / (2 * half * f), 0, 1)
        a = ramp(x, s["x"], s["w"] / 2) * ramp(y, s["y"], s["h"] / 2)
    return ((1 - a if invert else a) * 255 + 0.5).astype(np.uint8)


def reveal(kind, p, w, h):
    m = np.zeros((h, w), np.uint8)
    if kind == "left": m[:, int(round((1 - p) * w)):] = 255
    elif kind == "wipe": m[:, :int(round(p * w))] = 255
    elif kind == "circle": cv2.circle(m, (int(w * 8), int(h * 8)), int(0.75 * p * math.sqrt((w * w + h * h) / 2) * 16), 255, -1, cv2.LINE_AA, 4)
    elif kind == "clock":
        if p >= 1: m[:] = 255
        elif p > 0:
            n = max(2, int(p * 90)); r = math.hypot(w, h)
            pts = [(w / 2, h / 2)] + [(w / 2 + r * math.sin(2 * math.pi * p * i / n), h / 2 - r * math.cos(2 * math.pi * p * i / n)) for i in range(n + 1)]
            cv2.fillPoly(m, [np.int32(np.array(pts) * 16)], 255, cv2.LINE_AA, 4)
    return m


def times(img, a):
    """img * a / 255 for a single-channel a."""
    return cv2.multiply(img, cv2.merge([a] * 3) if img.ndim == 3 else a, scale=1 / 255)


def lut_for(d):
    m = np.float32(d["matrix"])[::-1, ::-1]                     # the grade is written for RGB; frames are BGR
    xs = np.linspace(0, 1, len(d["curves"][0]))
    t = np.stack([np.interp(np.arange(256) / 255, xs, c) for c in d["curves"][::-1]], 1)
    return m, (t * 255 + 0.5).astype(np.uint8)[None]


def cover(hold, w, h):
    """Moves the picture so that it fills the frame, a tenth larger, for a blurred background."""
    x0, y0, x1, y1 = hold or (0, 0, w, h); s = 1.1 * max(w / (x1 - x0), h / (y1 - y0))
    return np.float64([[s, 0, w / 2 - s * (x0 + x1) / 2], [0, s, h / 2 - s * (y0 + y1) / 2]])


class Layer:
    def __init__(self, d):
        self.d, self.src = d, None
        self.fill = None; self.k = 0; self.cache = None; self.ahead = None
        self.flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_ULTRAFAST) if d.get("flow") else None
        self.lut = lut_for(d["lut"]) if d.get("lut") else None
        w, h = d["w"], d["h"]
        self.mask = shape(d["mask"], w, h, d["mask"]["invert"]) if d.get("mask") else None
        b = d.get("blur"); self.area = shape(b, w, h, b["where"] == "outside") if b and b["where"] != "all" else None
        self.vig = None
        if d.get("vignette"):
            bw, bh = d["bw"], d["bh"]; vw, vh = min(W, int(bw)), min(H, int(bh)); x, y = grid(vw, vh); r = np.sqrt(((x - 0.5) * math.sqrt(2)) ** 2 + ((y - 0.5) * math.sqrt(2)) ** 2)
            self.vig = (255 * (1 - np.clip((r - 0.45) / 0.7, 0, 1) * d["vignette"] * 0.75) + 0.5).astype(np.uint8); self.vs = (bw / vw, bh / vh)
        self.noise = np.random.default_rng(7).normal(0, d["grain"] * 9, (H + 64, W + 64)).astype(np.int16) if d.get("grain") else None

    def smear(self, a, b):
        """Motion blur for the footage itself: follow each pixel along its own movement."""
        if b is None or a is b: return a
        s = 4 if a.shape[1] > 900 else 2; g = [cv2.cvtColor(cv2.resize(x[:, :, :3], None, fx=1 / s, fy=1 / s, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for x in (a, b)]
        if cv2.absdiff(*g).mean() > 38: return a                     # a cut inside the shot, not movement
        fl = self.flow.calc(g[0], g[1], None); top = float(np.abs(fl).max()) * s * self.d["flow"]
        if top < 1.2: return a
        h, w = a.shape[:2]; fl = cv2.resize(cv2.GaussianBlur(fl, (0, 0), 2), (w, h)) * (s * self.d["flow"])
        base = np.dstack(np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))); n = int(min(9, max(3, top / 3)))
        acc = np.zeros(a.shape, np.float32)
        for i in range(n): acc += cv2.remap(a, base + fl * (i / (n - 1) - 0.5), None, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return cv2.convertScaleAbs(acc, alpha=1 / n)

    def frame(self):
        """The next source frame."""
        if self.src is None:
            self.src = Source(self.d); f = self.d.get("fill"); self.fill = Source(f) if f and "cmd" in f else None
            if self.flow is not None: self.ahead = self.src.next()
        if self.flow is None: return self.src.next()
        now = self.ahead; self.ahead = self.src.next(); return self.smear(now, None if self.src.done else self.ahead)

    def picture(self, sigma, spot=None):
        """Colour (already multiplied by alpha) and alpha, before it is moved. alpha None means solid."""
        d = self.d; still = d.get("still") and self.cache is not None and self.cache[0] == (sigma, spot)
        if still: return self.cache[1]
        img = self.frame(); a = None
        if img.shape[2] == 4: a = img[:, :, 3]; img = img[:, :, :3]
        k = d.get("key")
        if k:
            p = cv2.transform(img.astype(np.float32), np.float32([k["p"][::-1]])) / 255
            ka = (np.clip((k["hi"] - p) / (k["hi"] - k["lo"]), 0, 1) * 255 + 0.5).astype(np.uint8)
            if max(map(abs, k["spill"])) > 0.001:
                tint = np.clip(p, 0, 1)[:, :, None] * np.float32(k["spill"][::-1]) * 255; clean = np.clip(img - tint, 0, 255).astype(np.uint8)
            else: clean = img
            orig, img, a = img, clean, ka if a is None else cv2.multiply(a, ka, scale=1 / 255)
        else: orig = img
        hold = d.get("hold")
        if hold and a is not None: keep = np.zeros_like(a); x0, y0, x1, y1 = hold; keep[y0:y1, x0:x1] = a[y0:y1, x0:x1]; a = keep
        if a is not None: img = times(img, a)
        f = d.get("fill")
        if f and a is not None:
            if "cmd" in f: back = self.fill.next()[:, :, :3]
            elif "sigma" in f: h, w = orig.shape[:2]; back = gauss(cv2.warpAffine(orig, cover(hold, w, h), (w, h), borderMode=cv2.BORDER_REPLICATE), f["sigma"], f["sigma"], cv2.BORDER_REFLECT)
            else: back = np.full(img.shape, f["color"][::-1], np.uint8)
            img = cv2.add(img, times(back, 255 - a)); a = None
        if self.lut and d.get("lut"):
            m, t = self.lut
            if a is None: img = cv2.LUT(cv2.transform(img, m), t)
            else:                                                    # grade the straight colour, then multiply again
                s = np.clip(img.astype(np.float32) * (255 / np.maximum(a, 1).astype(np.float32))[:, :, None], 0, 255).astype(np.uint8)
                img = times(cv2.LUT(cv2.transform(s, m), t), a)
        if sigma > 0.3:
            if spot and self.area is not None:                       # the shape follows something, so it is drawn again
                b = d["blur"]; self.area = shape({**b, "x": spot[0], "y": spot[1], "w": spot[2], "h": spot[3]}, img.shape[1], img.shape[0], b["where"] == "outside")
            if self.area is not None: soft = gauss(img, sigma, sigma, cv2.BORDER_REFLECT); img = cv2.add(times(soft, self.area), times(img, 255 - self.area))
            elif a is None and not d.get("alpha"): img = gauss(img, sigma, sigma, cv2.BORDER_REFLECT)
            else:
                if a is None: a = np.full(img.shape[:2], 255, np.uint8)
                img, a = gauss(img, sigma, sigma, cv2.BORDER_CONSTANT), gauss(a, sigma, sigma, cv2.BORDER_CONSTANT)
        if self.mask is not None: img = times(img, self.mask); a = self.mask if a is None else cv2.multiply(a, self.mask, scale=1 / 255)
        if d.get("still"): self.cache = ((sigma, spot), (img, a))
        return img, a

    def warp(self, img, a, m, need_alpha):
        s = math.sqrt(abs(m[0] * m[3] - m[1] * m[2])); h, w = img.shape[:2]
        if s < 0.6 and min(w, h) * s > 2:
            nw, nh = max(1, round(w * max(s, 0.02) * 1.2)), max(1, round(h * max(s, 0.02) * 1.2)); img = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA)
            if a is not None: a = cv2.resize(a, (nw, nh), interpolation=cv2.INTER_AREA)
            m = [m[0] * w / nw, m[1] * w / nw, m[2] * h / nh, m[3] * h / nh, m[4], m[5]]; w, h = nw, nh
        A = np.float64([[m[0], m[2], m[4] + 0.5 * m[0] + 0.5 * m[2] - 0.5], [m[1], m[3], m[5] + 0.5 * m[1] + 0.5 * m[3] - 0.5]])
        if abs(m[0] - 1) + abs(m[3] - 1) + abs(m[1]) + abs(m[2]) < 1e-5 and abs(m[4]) + abs(m[5]) < 1e-3 and (w, h) == (W, H): return img, (a if a is not None or not need_alpha else np.full((H, W), 255, np.uint8))
        how = cv2.INTER_CUBIC if s > 0.98 else cv2.INTER_LINEAR
        full = False
        if a is None:                                                # does it cover the whole frame?
            inv = cv2.invertAffineTransform(A); c = inv @ np.float64([[0, W - 1, 0, W - 1], [0, 0, H - 1, H - 1], [1, 1, 1, 1]]); full = c.min() > -0.75 and c[0].max() < w - 0.25 and c[1].max() < h - 0.25
        out = cv2.warpAffine(img, A, (W, H), flags=how, borderMode=cv2.BORDER_REPLICATE if full else cv2.BORDER_CONSTANT)
        if full: return out, (np.full((H, W), 255, np.uint8) if need_alpha else None)
        a = cv2.warpAffine(a if a is not None else np.full((h, w), 255, np.uint8), A, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)
        return cv2.min(out, cv2.merge([a] * 3)) if how == cv2.INTER_CUBIC else out, a

    def draw(self, canvas, i):
        d = self.d; k = i - d["from"]
        if k < 0 or k >= d["frames"]: return canvas
        q = d["poses"][k]; m, opacity, sigma = q["m"], q["o"], q.get("s", 0)
        if opacity <= 0.001 and not d.get("still"): self.frame() if not d.get("fill") else self.picture(0); return canvas
        img, a = self.picture(sigma, tuple(q["a"]) if q.get("a") else None)
        bx, by, split = q.get("bx", 0), q.get("by", 0), q.get("split", 0)
        if q.get("r"):
            r = reveal(q["r"][0], q["r"][1], img.shape[1], img.shape[0]); img = times(img, r); a = r if a is None else cv2.multiply(a, r, scale=1 / 255)
        if split >= 0.5:
            n = int(round(split)); b, g, r = cv2.split(img); sh = lambda c, x: cv2.warpAffine(c, np.float64([[1, 0, x], [0, 1, 0]]), (c.shape[1], c.shape[0]), borderMode=cv2.BORDER_REPLICATE); img = cv2.merge([sh(b, -n), g, sh(r, n)])
        if bx > 0.3 or by > 0.3:
            if a is None: a = np.full(img.shape[:2], 255, np.uint8)
            px, py = int(bx * 3) + 1, int(by * 3) + 1                 # room for the blur to spread past the edges
            img, a = [gauss(cv2.copyMakeBorder(v, py, py, px, px, cv2.BORDER_CONSTANT, value=0), bx, by, cv2.BORDER_CONSTANT) for v in (img, a)]
            m = [*m[:4], m[4] - m[0] * px - m[2] * py, m[5] - m[1] * px - m[3] * py]
        nx = d["poses"][k + 1]["m"] if d.get("shutter") and k + 1 < len(d["poses"]) else None; steps = 1
        if nx:
            w, h = img.shape[1], img.shape[0]; far = max(math.hypot((nx[0] - m[0]) * x + (nx[2] - m[2]) * y + nx[4] - m[4], (nx[1] - m[1]) * x + (nx[3] - m[3]) * y + nx[5] - m[5]) for x in (0, w) for y in (0, h)) * d["shutter"]
            steps = int(min(16, max(1, math.ceil(far / 1.5))))
        if steps > 1:
            acc, aa = np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32)
            for j in range(steps):
                u = d["shutter"] * j / steps; o, oa = self.warp(img, a, [p + (z - p) * u for p, z in zip(m, nx)], True); cv2.accumulate(o, acc); cv2.accumulate(oa, aa)
            img, a = cv2.convertScaleAbs(acc, alpha=1 / steps), cv2.convertScaleAbs(aa, alpha=1 / steps)
        else: img, a = self.warp(img, a, m, False)
        if self.vig is not None:
            v = self.vig; o = q["v"]
            if o is None and v.shape == (H, W): img = times(img, v)
            else:
                o = o or [1, 0, 0, 1, 0, 0]; sx, sy = self.vs; o = [o[0] * sx, o[1] * sx, o[2] * sy, o[3] * sy, o[4], o[5]]
                img = times(img, cv2.warpAffine(v, np.float64([[o[0], o[2], o[4]], [o[1], o[3], o[5]]]), (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=255))
        if self.noise is not None:
            rx, ry = (i * 37) % 64, (i * 53) % 64; n = self.noise[ry:ry + H, rx:rx + W]
            if a is not None: n = (n * (a.astype(np.float32) / 255)).astype(np.int16)
            img = cv2.add(img, cv2.merge([n] * 3), dtype=cv2.CV_8U)
        mode = d.get("blend", "normal")
        if mode == "normal":
            if a is None:
                return img if opacity >= 0.999 else cv2.addWeighted(img, opacity, canvas, 1 - opacity, 0)
            x, y, w, h = cv2.boundingRect(a)
            if not w or not h: return canvas
            s = (slice(y, y + h), slice(x, x + w)); fg, al = img[s], a[s]
            if opacity < 0.999: fg, al = cv2.convertScaleAbs(fg, alpha=opacity), cv2.convertScaleAbs(al, alpha=opacity)
            canvas[s] = cv2.add(times(canvas[s], 255 - al), fg); return canvas
        if a is None: a = np.full((H, W), 255, np.uint8)
        x, y, w, h = cv2.boundingRect(a)
        if not w or not h: return canvas
        s = (slice(y, y + h), slice(x, x + w)); C, B, al = img[s].astype(np.float32) * (opacity / 255), canvas[s].astype(np.float32) / 255, (a[s].astype(np.float32) * (opacity / 255))[:, :, None]
        if mode == "screen": R = B + C - B * C
        elif mode == "multiply": R = (1 - al) * B + B * C
        elif mode == "add": R = B + C
        else: R = (1 - al) * B + np.where(B <= 0.5, 2 * B * C, al - 2 * (1 - B) * (al - C))
        canvas[s] = (np.clip(R, 0, 1) * 255 + 0.5).astype(np.uint8); return canvas


def flash(canvas, f):
    if not f or f["o"] <= 0: return canvas
    c = np.float32(f["c"][::-1])
    if f["x"] is None: return cv2.addWeighted(canvas, 1 - f["o"], np.full_like(canvas, c), f["o"], 0)
    x, y = grid(W, H); d = np.sqrt(((x - f["x"]) * W) ** 2 + ((y - 0.35) * H) ** 2) / (0.75 * W); a = (np.clip(1 - d, 0, 1) * f["o"])[:, :, None]
    B = canvas.astype(np.float32); return np.clip(B + a * c * (1 - B / 255), 0, 255).astype(np.uint8)


def main():
    base = Source(job["base"]) if job.get("base") else None
    layers = [Layer(d) for d in job["layers"]]; bar = job.get("letterbox", 0); flashes = job.get("flash")
    enc = subprocess.Popen([FF, "-hide_banner", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(job["fps"]), "-i", "-", *job["out"]], stdin=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0); procs.append(enc)
    log = []; threading.Thread(target=lambda: log.extend(enc.stderr), daemon=True).start()
    try:
        for i in range(N):
            canvas = base.next().copy() if base else np.zeros((H, W, 3), np.uint8)
            if bar: canvas[:bar] = 0; canvas[H - bar:] = 0
            for l in layers:
                canvas = l.draw(canvas, i)
                if l.src and i >= l.d["from"] + l.d["frames"] - 1: l.src.close(); l.fill and l.fill.close()
            if flashes: canvas = flash(canvas, flashes[i])
            mv = memoryview(np.ascontiguousarray(canvas)).cast("B"); at = 0
            while at < len(mv): at += enc.stdin.write(mv[at:])
            if i % 5 == 0: emit("progress", value=i / N)
        enc.stdin.close()
        if enc.wait(): raise RuntimeError(b"".join(log).decode("utf8", "replace"))
    except (BrokenPipeError, OSError) as e:
        enc.wait(5); raise RuntimeError(f"{e} {b''.join(log).decode('utf8', 'replace')}")
    finally:
        for p in procs:
            if p.poll() is None: p.kill()
    emit("result", frames=N)


try: main()
except Exception as e:
    import traceback; traceback.print_exc(); emit("error", message="The picture could not be put together."); sys.stdout.flush(); import os; os._exit(1)
