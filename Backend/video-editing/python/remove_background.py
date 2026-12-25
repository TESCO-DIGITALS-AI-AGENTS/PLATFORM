"""Write a grayscale matte video for a clip, using U2-Net.

usage: remove_background.py <model.onnx> <width> <height> <frames>
Raw RGB frames arrive on stdin and matte frames leave on stdout, so nothing large is held in memory or on disk.
"""
import sys
import cv2
import numpy as np
import onnxruntime as ort

model, w, h, total = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
opt = ort.SessionOptions(); opt.intra_op_num_threads = 6; opt.enable_cpu_mem_arena = False
net = ort.InferenceSession(model, opt, providers=["CPUExecutionProvider"])
name = net.get_inputs()[0].name
mean, std = np.array([0.485, 0.456, 0.406], np.float32), np.array([0.229, 0.224, 0.225], np.float32)
last, n = None, 0
while True:
    buf = sys.stdin.buffer.read(w * h * 3)
    if len(buf) < w * h * 3: break
    img = np.frombuffer(buf, np.uint8).reshape(h, w, 3)
    x = cv2.resize(img, (320, 320), interpolation=cv2.INTER_AREA).astype(np.float32)
    x = (x / max(1.0, x.max()) - mean) / std
    m = net.run(None, {name: x.transpose(2, 0, 1)[None]})[0][0, 0]
    m = (m - m.min()) / (m.max() - m.min() + 1e-6)
    last = m if last is None else 0.65 * m + 0.35 * last       # steadies the edge from frame to frame
    a = np.clip((last - 0.25) / 0.5, 0, 1)
    a = cv2.resize(a, (w, h), interpolation=cv2.INTER_CUBIC)
    sys.stdout.buffer.write((np.clip(a, 0, 1) * 255).astype(np.uint8).tobytes())
    n += 1
    if n % 10 == 0: sys.stderr.write(f"progress {n / max(1, total):.3f}\n"); sys.stderr.flush()
sys.stdout.buffer.flush()
