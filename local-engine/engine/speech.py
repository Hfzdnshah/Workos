import subprocess, shutil, wave, contextlib, os

class SpeechUnavailable(RuntimeError):
    pass

def synth(text, path, voice="en-us", wpm=150):
    exe = shutil.which("espeak-ng")
    if not exe:
        raise SpeechUnavailable("espeak-ng not installed")
    subprocess.run([exe, "-v", voice, "-s", str(wpm), "-w", path, text], check=True, capture_output=True)
    return duration(path)

def duration(path):
    with contextlib.closing(wave.open(path)) as w:
        return w.getnframes() / w.getframerate()
