"""Hardware + service detection. States: connected / disconnected / unavailable."""
import importlib.util, shutil, subprocess, platform
from pathlib import Path
import httpx, psutil
from . import config


def _run(cmd, timeout=8):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except Exception:
        return ""


def gpus():
    out = _run(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"])
    res = []
    for line in out.strip().splitlines():
        p = [x.strip() for x in line.split(",")]
        if len(p) >= 3:
            res.append({"name": p[0], "vram_gb": round(float(p[1]) / 1024, 1), "driver": p[2]})
    return res


def encoders():
    out = _run(["ffmpeg", "-hide_banner", "-encoders"]) if shutil.which("ffmpeg") else ""
    return [e for e in ("h264_nvenc", "h264_qsv", "h264_amf", "libx264") if e in out]  # compiled-in; hw ones need matching hardware


def hardware():
    g = gpus()
    ram = round(psutil.virtual_memory().total / 2**30, 1)
    return {"os": platform.platform(), "cpu_threads": psutil.cpu_count(), "ram_gb": ram,
            "gpus": g, "mode": "gpu" if g else "cpu", "encoders": encoders()}


def recommend(hw=None):
    hw = hw or hardware()
    ram, vram = hw["ram_gb"], max([x["vram_gb"] for x in hw["gpus"]] or [0])
    if vram >= 10: whisper, dev, ct = "large-v3", "cuda", "float16"
    elif vram >= 5: whisper, dev, ct = "medium", "cuda", "float16"
    elif vram > 0: whisper, dev, ct = "small", "cuda", "int8_float16"
    elif ram >= 16: whisper, dev, ct = "small", "cpu", "int8"
    elif ram >= 8: whisper, dev, ct = "base", "cpu", "int8"
    else: whisper, dev, ct = "tiny", "cpu", "int8"
    if ram >= 32: llm = "qwen2.5:14b"
    elif ram >= 16: llm = "qwen2.5:7b"
    elif ram >= 8: llm = "llama3.2:3b"
    else: llm = "llama3.2:1b"
    return {"whisper_model": whisper, "whisper_device": dev, "whisper_compute": ct, "ollama_model": llm,
            "basis": f"RAM {ram} GB, VRAM {vram} GB"}


def _mod(name):
    return importlib.util.find_spec(name) is not None


def _http(url, path="", timeout=2.0):
    try:
        r = httpx.get(url.rstrip("/") + path, timeout=timeout)
        return r.status_code < 500, r
    except Exception:
        return False, None


def whisper_cached(model):
    base = Path.home() / ".cache/huggingface/hub"
    return any(base.glob(f"models--*faster-whisper-{model}*")) if base.exists() else False


def services():
    s = {}
    for b in ("ffmpeg", "ffprobe"):
        p = shutil.which(b)
        s[b] = {"state": "connected" if p else "unavailable", "detail": p or "not on PATH (install FFmpeg)"}
    for name, mod in (("faster_whisper", "faster_whisper"), ("opencv", "cv2"), ("pyscenedetect", "scenedetect")):
        s[name] = {"state": "connected" if _mod(mod) else "unavailable",
                   "detail": "python module present" if _mod(mod) else f"pip install {mod}"}
    rec = recommend()["whisper_model"]
    if s["faster_whisper"]["state"] == "connected":
        s["faster_whisper"]["detail"] += f"; model '{rec}' " + ("cached" if whisper_cached(rec) else "NOT cached (downloads on first use)")
    ok, r = _http(config.OLLAMA_URL, "/api/tags")
    if ok and r is not None and r.status_code == 200:
        models = [m["name"] for m in r.json().get("models", [])]
        s["ollama"] = {"state": "connected", "detail": f"{len(models)} model(s)", "models": models}
    elif shutil.which("ollama"):
        s["ollama"] = {"state": "disconnected", "detail": "installed but server not running (ollama serve)", "models": []}
    else:
        s["ollama"] = {"state": "unavailable", "detail": "Ollama not installed", "models": []}
    ok, _ = _http(config.COMFYUI_URL, "/system_stats")
    s["comfyui"] = {"state": "connected" if ok else "disconnected", "detail": config.COMFYUI_URL}
    s["voicebox"] = ({"state": "connected" if _http(config.VOICEBOX_URL)[0] else "disconnected", "detail": config.VOICEBOX_URL}
                     if config.VOICEBOX_URL else {"state": "unavailable", "detail": "VOICEBOX_URL not configured"})
    s["remotion"] = ({"state": "connected", "detail": config.REMOTION_DIR} if config.REMOTION_DIR and Path(config.REMOTION_DIR).exists()
                     else {"state": "unavailable", "detail": f"no Remotion project at {config.REMOTION_DIR} (run Install-Video-Stack.ps1 or set REMOTION_DIR)"})
    s["hyperframes"] = ({"state": "connected", "detail": config.HYPERFRAMES_CMD + " (fetched on first use; needs Node + Chrome)"}
                        if shutil.which("npx") and shutil.which("node") else {"state": "unavailable", "detail": "Node.js/npx not found"})
    s["filmcraft"] = {"state": "unavailable", "detail": "desktop app; no local API integrated (manual hand-off only)"}
    return s
