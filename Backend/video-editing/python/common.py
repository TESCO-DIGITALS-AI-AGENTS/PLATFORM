import json, sys

def emit(kind, **data):
    """One JSON object per line on stdout; the Node side reads these as they arrive."""
    sys.stdout.write(json.dumps({"type": kind, **data}) + "\n")
    sys.stdout.flush()
