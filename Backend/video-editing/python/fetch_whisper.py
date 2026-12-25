"""Download the Whisper model into the project's models folder."""
import os, sys
from faster_whisper import download_model
name = os.environ.get("WHISPER_MODEL", "base")
target = os.path.join(sys.argv[1], f"whisper-{name}")
if not os.path.exists(os.path.join(target, "model.bin")):
    download_model(name, output_dir=target)
print("whisper model ready:", target)
