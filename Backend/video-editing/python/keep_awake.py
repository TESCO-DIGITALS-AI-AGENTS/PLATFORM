"""Holds off automatic sleep for as long as the app keeps this process's input open. Changes no Windows settings."""
import ctypes
import sys

ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001

if sys.platform == "win32":
    hold = ctypes.windll.kernel32.SetThreadExecutionState
    hold.argtypes, hold.restype = [ctypes.c_uint], ctypes.c_uint
    print("awake" if hold(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) else "refused", flush=True)
    sys.stdin.read()
    hold(ES_CONTINUOUS)
