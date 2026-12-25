"""Find when someone is speaking, without transcribing. usage: find_speech.py <16kHz mono wav>"""
import sys, wave
import numpy as np
from common import emit
from faster_whisper.vad import VadOptions, get_speech_timestamps

out, RATE, PART = [], 16000, 16000 * 600
with wave.open(sys.argv[1], "rb") as w:
    total, at = w.getnframes(), 0
    while at < total:                       # ten minutes at a time keeps memory use flat
        audio = np.frombuffer(w.readframes(PART), np.int16).astype(np.float32) / 32768
        for s in get_speech_timestamps(audio, VadOptions(threshold=0.5, min_speech_duration_ms=180, min_silence_duration_ms=350, speech_pad_ms=60)):
            a, b = (at + s["start"]) / RATE, (at + s["end"]) / RATE
            if out and a - out[-1][1] < 0.25: out[-1][1] = round(b, 3)
            else: out.append([round(a, 3), round(b, 3)])
        at += PART; emit("progress", value=min(1, at / total))
emit("result", speech=out)
