import subprocess, shutil, wave, contextlib

class SpeechUnavailable(RuntimeError):
    pass

def available():
    return shutil.which("espeak-ng") is not None

def synth(text, path, voice="en-us", wpm=150):
    exe = shutil.which("espeak-ng")
    if not exe:
        raise SpeechUnavailable("espeak-ng not installed")
    # text goes through stdin so a line starting with '-' can never be read as an option
    subprocess.run([exe, "-v", voice, "-s", str(wpm), "-w", path, "--stdin"], input=text.encode("utf-8"),
                   check=True, capture_output=True)
    return duration(path)

def duration(path):
    with contextlib.closing(wave.open(path)) as w:
        return w.getnframes() / w.getframerate()
