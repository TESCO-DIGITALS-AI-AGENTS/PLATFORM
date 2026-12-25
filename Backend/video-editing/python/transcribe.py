"""Speech to text with word timings. usage: transcribe.py <audio.wav> <model_dir> [language]"""
import sys, wave
import numpy as np
from common import emit
from faster_whisper import WhisperModel

with wave.open(sys.argv[1], "rb") as w:            # 16 kHz mono, written by FFmpeg
    audio = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
model = WhisperModel(sys.argv[2], device="cpu", compute_type="int8", cpu_threads=4)
segments, info = model.transcribe(audio, language=sys.argv[3] if len(sys.argv) > 3 else None, word_timestamps=True, vad_filter=True, beam_size=5, condition_on_previous_text=False)
out = []
for s in segments:
    if s.no_speech_prob > 0.8 and s.avg_logprob < -1: continue
    out.append(dict(start=round(s.start, 3), end=round(s.end, 3), text=s.text.strip(), words=[dict(t=w.word.strip(), s=round(w.start, 3), e=round(w.end, 3)) for w in (s.words or [])]))
    emit("progress", value=min(0.99, s.end / max(0.1, info.duration)))
emit("result", language=info.language, segments=out)
