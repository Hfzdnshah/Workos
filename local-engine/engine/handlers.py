import json, shutil
from pathlib import Path
from . import config, jobs, media, textproc as tp, llm, hardware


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
    path = _safe_media(p["path"]); info = media.probe(path); rec = hardware.recommend()
    model = p.get("model") or rec["whisper_model"]
    ctx.log(f"loading Whisper '{model}' on {rec['whisper_device']} ({rec['whisper_compute']}); cached={hardware.whisper_cached(model)}")
    try: wm = WhisperModel(model, device=p.get("device", rec["whisper_device"]), compute_type=rec["whisper_compute"])
    except Exception as e:
        raise RuntimeError(f"could not load Whisper model '{model}' ({'cached' if hardware.whisper_cached(model) else 'not downloaded yet; needs internet access to huggingface.co once'}): {e}")
    ctx.check()
    it, ti = wm.transcribe(str(path), language=p.get("language"), word_timestamps=True, vad_filter=True)
    ctx.log(f"language={ti.language} p={ti.language_probability:.2f}")
    segs = []
    for s in it:
        ctx.check()
        segs.append({"start": s.start, "end": s.end, "text": s.text.strip(), "word_timing": "aligned",
                     "words": [{"word": w.word.strip(), "start": w.start, "end": w.end} for w in (s.words or [])]})
        ctx.progress(100 * s.end / max(info["duration"], 0.1))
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


def _clip(ctx, p, preview=False):
    name = f"{Path(p['source']).stem}_{int(float(p['start']))}-{int(float(p['end']))}_{p.get('format', 'portrait')}{'_preview' if preview else ''}"
    out = config.OUT / f"{name}.mp4"
    r = media.render_clip(ctx, p, p.get("segments") or [], out, preview)
    if not preview:
        (config.OUT / f"{name}.srt").write_text(tp.to_srt(r["cues"]), encoding="utf-8")
        (config.OUT / f"{name}.vtt").write_text(tp.to_vtt(r["cues"]), encoding="utf-8")
        r["srt"], r["vtt"] = str(config.OUT / f"{name}.srt"), str(config.OUT / f"{name}.vtt")
    r.pop("cues"); r["probe"] = media.probe(out); return r


@jobs.handler("render")
def h_render(ctx, p): return _clip(ctx, p)


@jobs.handler("preview")
def h_preview(ctx, p): return _clip(ctx, p, True)


@jobs.handler("batch")
def h_batch(ctx, p):
    res, n = [], len(p["clips"])
    for i, c in enumerate(p["clips"]):
        ctx.check(); ctx.log(f"clip {i + 1}/{n}")
        sub = jobs.Ctx.__new__(jobs.Ctx); sub.__dict__.update(ctx.__dict__)
        sub.progress = lambda pct, i=i: ctx.progress((i + pct / 100) * 100 / n)
        try: res.append({"ok": True, **_clip(sub, {**p.get("defaults", {}), **c})})
        except jobs.Cancelled: raise
        except Exception as e: ctx.log(f"clip {i + 1} failed: {e}"); res.append({"ok": False, "error": str(e)})
    if not any(r["ok"] for r in res): raise RuntimeError("all clips failed")
    return {"results": res}
