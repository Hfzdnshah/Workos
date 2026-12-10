import tempfile, wave
from pathlib import Path
from . import config, jobs, media, textproc as tp, llm, hardware, montage


def _safe_media(p):
    p = Path(p).expanduser().resolve()
    if not p.is_file(): raise FileNotFoundError(f"file not found: {p}")
    return p


@jobs.handler("probe")
def h_probe(ctx, p):
    r = media.probe(_safe_media(p["path"])); ctx.progress(100); return r


@jobs.handler("scenes")
def h_scenes(ctx, p):
    return {"scenes": media.detect_scenes(ctx, _safe_media(p["path"]), p.get("threshold", 27.0))}


@jobs.handler("transcribe")
def h_transcribe(ctx, p):
    if not hardware._mod("faster_whisper"): raise RuntimeError("faster-whisper is not installed")
    from faster_whisper import WhisperModel
    import numpy as np
    path = _safe_media(p["path"])
    info = media.probe(path)
    if not info["has_audio"]:
        raise ValueError("This file has no audio track to transcribe. You can import SRT or VTT for it.")
    rec = hardware.recommend()
    model = p.get("model") or rec["whisper_model"]
    device = p.get("device", rec["whisper_device"])
    compute = "int8" if device == "cpu" else rec["whisper_compute"]
    ctx.log("extracting audio for Whisper")
    # Supplying PCM bypasses Faster Whisper's PyAV file decoder.
    with tempfile.TemporaryDirectory(dir=config.TMP) as tmp:
        audio_path = Path(tmp) / "audio.wav"
        ctx.ffmpeg(["-i", path, "-map", "0:a:0", "-vn", "-ac", 1, "-ar", 16000,
                    "-c:a", "pcm_s16le", audio_path], duration=info["duration"], span=15)
        with wave.open(str(audio_path), "rb") as audio:
            samples = np.frombuffer(audio.readframes(audio.getnframes()), dtype="<i2").astype(np.float32)
    if not samples.size:
        raise ValueError("The audio track contains no samples.")
    samples /= 32768.0
    ctx.check()
    ctx.log(f"loading Whisper '{model}' on {device} ({compute}); cached={hardware.whisper_cached(model)}")
    try:
        wm = WhisperModel(model, device=device, compute_type=compute)
    except Exception as exc:
        raise RuntimeError(f"Could not load Whisper model '{model}' on {device}: {exc}") from exc
    ctx.check()
    it, ti = wm.transcribe(samples, language=p.get("language"), word_timestamps=True, vad_filter=True)
    ctx.log(f"language={ti.language} p={ti.language_probability:.2f}")
    segs = []
    for s in it:
        ctx.check()
        segs.append({"start": s.start, "end": s.end, "text": s.text.strip(), "word_timing": "aligned",
                     "words": [{"word": w.word.strip(), "start": w.start, "end": w.end} for w in (s.words or [])]})
        ctx.progress(15 + 85 * s.end / max(info["duration"], 0.1))
    return {"language": ti.language, "model": model, "segments": segs}


@jobs.handler("highlights")
def h_highlights(ctx, p):
    segs = p["segments"]; ctx.progress(10)
    cands = tp.find_candidates(segs, p.get("count", 5), p.get("min_duration", 20), p.get("max_duration", 60))
    ctx.progress(50); method = "heuristic"
    if p.get("use_llm", True) and hardware.services()["ollama"]["state"] == "connected":
        try: llm.rerank_clips(cands, p.get("model")); method = "heuristic + local LLM annotations"
        except Exception as e: ctx.log(f"LLM annotate failed, heuristic only: {e}")
    else: ctx.log("Ollama not connected; heuristic ranking only")
    return {"method": method, "clips": cands}


def _clip(ctx, p, preview=False, clip_index=None):
    stem = Path(p["source"]).stem[:80]
    suffix = "-preview" if preview else ""
    index = f"-{clip_index}" if clip_index is not None else ""
    name = f"{stem}-{p.get('format', 'portrait')}-{ctx.id}{index}{suffix}"
    with tempfile.TemporaryDirectory(dir=config.OUT) as tmp:
        staging = Path(tmp)
        video = staging / f"{name}.mp4"
        result = media.render_clip(ctx, p, p.get("segments") or [], video, preview)
        result["probe"] = media.probe(video)
        cues = result.pop("cues")
        if not preview and cues:
            for ext, content in (("srt", tp.to_srt(cues)), ("vtt", tp.to_vtt(cues))):
                sidecar = staging / f"{name}.{ext}"
                sidecar.write_text(content, encoding="utf-8")
                result[ext] = str(config.OUT / sidecar.name)
        ctx.check()
        for artifact in staging.iterdir():
            artifact.replace(config.OUT / artifact.name)
    result["output"] = str(config.OUT / video.name)
    return result


@jobs.handler("render")
def h_render(ctx, p): return _clip(ctx, p)


@jobs.handler("preview")
def h_preview(ctx, p): return _clip(ctx, p, True)


@jobs.handler("batch")
def h_batch(ctx, p):
    res, n = [], len(p["clips"])
    for i, c in enumerate(p["clips"]):
        ctx.check(); ctx.log(f"clip {i + 1}/{n}")
        ctx.progress_range = (i * 100 / n, 1 / n)
        try:
            res.append({"ok": True, **_clip(ctx, {**p.get("defaults", {}), **c}, clip_index=i + 1)})
        except jobs.Cancelled:
            raise
        except Exception as exc:
            ctx.log(f"clip {i + 1} failed: {exc}")
            res.append({"ok": False, "error": str(exc)})
        finally:
            ctx.progress_range = (0, 1)
    if not any(r["ok"] for r in res):
        raise RuntimeError("All clips failed. " + res[0]["error"])
    return {"results": res}


@jobs.handler("gameplay_scan")
def h_gameplay_scan(ctx, p):
    return montage.scan(ctx, p["source"], p.get("target", 45))


@jobs.handler("montage_preview")
def h_montage_preview(ctx, p):
    return montage.render(ctx, p["source"], p, preview=True)


@jobs.handler("montage_render")
def h_montage_render(ctx, p):
    return montage.render(ctx, p["source"], p)
