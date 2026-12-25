"""Compare beat detection on the built-in tracks with the tempo each was composed at."""
import json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ffmpeg = os.path.join(root, "node_modules/ffmpeg-static/ffmpeg.exe")

def run(x):
    wav = os.path.join(root, ".cache", x["id"] + ".wav")
    subprocess.run([ffmpeg, "-v", "error", "-y", "-i", os.path.join(root, "library", x["id"] + ".m4a"), "-ac", "1", "-ar", "22050", wav], check=True)
    t = time.time()
    out = subprocess.run([sys.executable, os.path.join(root, "python/analyze_audio.py"), wav, "--beats"], capture_output=True, text=True, check=True).stdout
    d = json.loads(out.splitlines()[-1]); p = 60 / x["bpm"]
    e = sorted(((b + p / 2) % p - p / 2) * 1000 for b in d["beats"])
    return f'{x["id"]:16} made at {x["bpm"]:4} found {d["bpm"]:6} beats {len(e):3} median {e[len(e)//2]:.0f} ms, worst {max(map(abs, e)):.0f} ms, {time.time()-t:.1f}s' if e else f'{x["id"]} no beats'

lib = [x for x in json.load(open(os.path.join(root, "library/library.json"))) if x["role"] == "music"]
with ThreadPoolExecutor(3) as pool:
    for line in pool.map(run, lib): print(line)
