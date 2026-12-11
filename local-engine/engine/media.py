"""FFmpeg/OpenCV/PySceneDetect processing. Every function either does real work or raises."""
import json, math, re, subprocess
from pathlib import Path
from . import config, textproc as tp

SIZES = {"portrait": (1080, 1920), "landscape": (1920, 1080), "square": (1080, 1080)}


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                         capture_output=True, text=True, timeout=60)
    if out.returncode: raise RuntimeError("ffprobe failed: " + out.stderr[-400:])
    j = json.loads(out.stdout); v = next((s for s in j["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in j["streams"] if s["codec_type"] == "audio"), None)
    fr = (lambda x: float(x.split("/")[0]) / float(x.split("/")[1]) if "/" in x and float(x.split("/")[1]) else 0)(v["avg_frame_rate"]) if v else 0
    return {"duration": float(j["format"].get("duration", 0)), "size_bytes": int(j["format"].get("size", 0)),
            "width": v and v["width"], "height": v and v["height"], "fps": round(fr, 2), "vcodec": v and v["codec_name"],
            "acodec": a and a["codec_name"], "has_audio": bool(a), "has_video": bool(v)}


def detect_scenes(ctx, path, threshold=27.0):
    from scenedetect import SceneManager, open_video, ContentDetector
    vid = open_video(str(path)); sm = SceneManager(); sm.add_detector(ContentDetector(threshold=threshold))
    total = max(1, vid.duration.get_frames()); sm.auto_downscale = True

    def cb(_img, n): ctx.check(); ctx.progress(100 * n / total)
    sm.detect_scenes(vid, callback=cb)
    return [{"start": round(a.get_seconds(), 2), "end": round(b.get_seconds(), 2)} for a, b in sm.get_scene_list()]


def silences(ctx, path, a, b, db=-35, min_len=0.6):
    err = ctx.ffmpeg(["-ss", a, "-t", b - a, "-i", path, "-vn", "-af", f"silencedetect=n={db}dB:d={min_len}", "-f", "null", "-"],
                     duration=b - a, span=100)
    st = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", err)]
    en = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", err)]
    if len(st) > len(en): en.append(b - a)
    return [(max(0, s), e) for s, e in zip(st, en)]


def keep_segments(sil, dur, pad=0.12):
    """Invert silences -> keep intervals (clip-relative), leaving `pad` of silence at each cut."""
    keep, cur = [], 0.0
    for s, e in sil:
        if s + pad > cur: keep.append((cur, s + pad))
        cur = max(cur, e - pad)
    if cur < dur: keep.append((cur, dur))
    return [(a, b) for a, b in keep if b - a > 0.05] or [(0, dur)]


def remap(t, keep):
    acc = 0.0
    for a, b in keep:
        if t < a: return acc
        if t <= b: return acc + (t - a)
        acc += b - a
    return acc


def face_track(ctx, path, a, b, step=0.25):
    """Sample frames, detect faces (OpenCV Haar), pick active speaker by mouth-region motion.
    Returns [(t_rel, cx_norm or None)]. 'Speaker-aware' = heuristic motion in lower-face region, not diarization."""
    import cv2
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened(): raise RuntimeError("OpenCV cannot open video")
    try:
        casc = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        if casc.empty(): raise RuntimeError("cascade file missing")
    except Exception as e:      # broken/partial OpenCV install: fall back to centre crop instead of failing the render
        cap.release(); ctx.log(f"face detection unavailable ({e}); using centre crop. Fix: pip uninstall -y opencv-python opencv-contrib-python && pip install --force-reinstall opencv-python-headless")
        return [(0, None), (b - a, None)]
    pts, prev, t = [], None, a
    n = max(1, int((b - a) / step))
    while t < b:
        ctx.check(); cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, fr = cap.read()
        if not ok: break
        h, w = fr.shape[:2]; sc = 480 / w if w > 480 else 1
        g = cv2.cvtColor(cv2.resize(fr, None, fx=sc, fy=sc) if sc != 1 else fr, cv2.COLOR_BGR2GRAY)
        faces = casc.detectMultiScale(g, 1.2, 5, minSize=(30, 30))
        cx = None
        if len(faces):
            best, bs = None, -1
            for (x, y, fw, fh) in faces:
                mo = 0.0
                if prev is not None and prev.shape == g.shape:
                    r = (slice(y + fh // 2, y + fh), slice(x, x + fw))
                    mo = float(cv2.absdiff(g[r], prev[r]).mean())
                s = mo * 10 + fw * fh / 1e4          # motion first, size as tie-break
                if s > bs: best, bs = (x + fw / 2) / g.shape[1], s
            cx = best
        prev = g
        pts.append((t - a, cx)); ctx.progress(100 * (t - a) / (b - a)); t += step
    cap.release()
    return pts


def smooth_path(pts, dur, keys=12):
    """Fill gaps, smooth, reduce to <=keys keyframes of normalised centre x."""
    known = [(t, c) for t, c in pts if c is not None]
    if not known: return [(0, 0.5), (dur, 0.5)], False
    ks, last, ema = [], known[0][1], None
    for t, c in pts:
        last = c if c is not None else last
        ema = last if ema is None else ema + 0.25 * (last - ema)
        ks.append((t, ema))
    step = max(1, len(ks) // keys)
    ks = ks[::step]
    if ks[-1][0] < dur: ks.append((dur, ks[-1][1]))
    return ks, True


def crop_expr(ks, W, cw):
    """Piecewise-linear crop x(t) expression, clamped to frame."""
    def x(c): return max(0, min(W - cw, c * W - cw / 2))
    e = f"{x(ks[-1][1]):.1f}"
    for (t0, c0), (t1, c1) in reversed(list(zip(ks, ks[1:]))):
        if t1 - t0 <= 0: continue
        e = f"if(lt(t,{t1:.3f}),{x(c0):.1f}+({x(c1):.1f}-{x(c0):.1f})*(t-{t0:.3f})/{t1 - t0:.3f},{e})"
    return e


def render_clip(ctx, p, segs, out_mp4, preview=False):
    """p: source,start,end,format,captions,keywords,remove_silence,audio_enhance,reframe,broll[],srt/vtt flags."""
    src, a, b = p["source"], float(p["start"]), float(p["end"]); dur = b - a
    info = probe(src); W0, H0 = info["width"], info["height"]
    if not info["has_video"]: raise RuntimeError("source has no video stream")
    if not (math.isfinite(a) and math.isfinite(b) and 0 <= a < b):
        raise ValueError("Enter an end time greater than the start time, both in seconds.")
    if a >= info["duration"] or b > info["duration"] + 0.05:
        raise ValueError(f"Trim range must fit within the source duration ({info['duration']:.3f}s).")
    b = min(b, info["duration"])
    dur = b - a
    OW, OH = SIZES[p.get("format", "portrait")]
    if preview: OW, OH = OW // 2, OH // 2
    A = OW / OH; notes = {}
    if W0 / H0 > A + 0.01:   # need narrower crop -> horizontal tracking
        cw, ch = int(H0 * A) // 2 * 2, H0
        if p.get("reframe", "face") == "face":
            ctx.log("tracking faces"); ks, found = smooth_path(face_track(ctx, src, a, b), dur)
            notes["reframe"] = "face-tracked" if found else "no face found; centre crop"
        else: ks, notes["reframe"] = [(0, .5), (dur, .5)], "centre crop"
        vf = f"crop={cw}:{ch}:'{crop_expr(ks, W0, cw)}':0"
    elif W0 / H0 < A - 0.01:
        cw, ch = W0, int(W0 / A) // 2 * 2; vf = f"crop={cw}:{ch}:0:{(H0 - ch) // 2}"; notes["reframe"] = "centre crop (vertical)"
    else: vf = "null"; notes["reframe"] = "none needed"
    vf += f",scale={OW}:{OH}:flags=lanczos,setsar=1"
    keep = [(0.0, dur)]
    if p.get("remove_silence") and info["has_audio"]:
        sil = silences(ctx, src, a, b); keep = keep_segments(sil, dur)
        notes["silence_removed_s"] = round(dur - sum(y - x for x, y in keep), 2)
    new_dur = sum(y - x for x, y in keep)
    n = len(keep); chains, vl = [], []
    for i, (x, y) in enumerate(keep):
        chains.append(f"[cv{i}]trim={x:.3f}:{y:.3f},setpts=PTS-STARTPTS[v{i}];[as{i}]atrim={x:.3f}:{y:.3f},asetpts=PTS-STARTPTS[a{i}]")
        vl.append(f"[v{i}][a{i}]")
    # crop first (t is clip-relative because -ss precedes -i), then split the stream per kept segment and cut
    outs_v = "".join(f"[cv{i}]" for i in range(n)); outs_a = "".join(f"[as{i}]" for i in range(n))
    if info["has_audio"]: a_in = "[0:a]"
    else:   # silent source: synthesise silence so the audio graph still works
        a_in = "[asil]"; notes["audio"] = "source has no audio track; output is silent"
    g = (("" if info["has_audio"] else f"anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:{dur:.3f}[asil];")
         + f"[0:v]{vf},split={n}{outs_v};{a_in}asplit={n}{outs_a};" + ";".join(chains))
    g += f";{''.join(vl)}concat=n={n}:v=1:a=1[vc][ac]"
    last = "vc"
    inputs = ["-ss", a, "-t", dur, "-i", src]
    for k, br in enumerate(p.get("broll") or []):
        if not Path(br["path"]).is_file(): raise FileNotFoundError(f"B-roll file not found: {br['path']}")
        start, end = float(br["start"]), float(br["end"])
        if not (0 <= start < end <= new_dur + 0.005):
            raise ValueError(f"B-roll {k + 1} must fit inside the {new_dur:.2f}s output after any silence removal.")
        end = min(end, new_dur)
        ip = ["-loop", "1", "-t", end - start] if Path(br["path"]).suffix.lower() in (".png", ".jpg", ".jpeg") else ["-stream_loop", "-1", "-t", end - start]
        inputs += [*ip, "-i", br["path"]]; n = k + 1
        g += (f";[{n}:v]scale={OW}:{OH}:force_original_aspect_ratio=increase,crop={OW}:{OH},setpts=PTS-STARTPTS+{start}/TB[b{k}]"
              f";[{last}][b{k}]overlay=eof_action=pass:enable='between(t,{start},{end})'[o{k}]"); last = f"o{k}"
        notes.setdefault("broll", []).append(br["path"])
    words = [w for w in tp.words_in(segs, a, b)]
    mapped = []
    for word in words:
        start = remap(max(0, word["start"] - a), keep)
        end = remap(min(dur, word["end"] - a), keep)
        if end > start:
            mapped.append({**word, "start": start, "end": end})
    if p.get("captions", True) and mapped:
        tmp = config.TMP / f"cap_{ctx.id}.ass"
        kws = p.get("keywords") or tp.keywords(" ".join(w["word"] for w in mapped))
        tmp.write_text(tp.to_ass(mapped, OW, OH, kws), encoding="utf-8")
        g += f";[{last}]ass={tmp.name}[vo]"; last = "vo"; notes["keywords"] = kws
        if words and words[0].get("start") is not None and segs and segs[0].get("word_timing") == "estimated":
            notes["caption_timing"] = "estimated (imported subtitles; not word-aligned)"
    elif p.get("captions", True): notes["captions"] = "skipped: no transcript in this range"
    af = []
    if p.get("audio_enhance", True) and info["has_audio"]: af = ["highpass=f=80", "afftdn=nf=-25", "loudnorm=I=-16:TP=-1.5:LRA=11"]
    g += f";[ac]{','.join(af) if af else 'anull'}[ao]"
    gf = config.TMP / f"graph_{ctx.id}.txt"; gf.write_text(g)
    enc = ["-c:v", "libx264", "-preset", "ultrafast" if preview else "medium", "-crf", "30" if preview else "20", "-pix_fmt", "yuv420p"]
    output_args = [gf.name, "-map", f"[{last}]", "-map", "[ao]", *enc,
                   "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-movflags", "+faststart", "-t", new_dur, str(out_mp4)]
    progress = dict(duration=new_dur, base=30, span=70, cwd=str(config.TMP))
    try:
        try:
            ctx.ffmpeg([*inputs, "-/filter_complex", *output_args], **progress)
        except RuntimeError as exc:
            # Older FFmpeg builds require the legacy spelling for a graph file.
            if "Unrecognized option '/filter_complex'" not in str(exc):
                raise
            ctx.ffmpeg([*inputs, "-filter_complex_script", *output_args], **progress)
    finally:
        gf.unlink(missing_ok=True)
        if p.get("captions", True) and mapped:
            tmp.unlink(missing_ok=True)
    cues = tp.build_cues(mapped)
    return {"output": str(out_mp4), "duration": round(new_dur, 2), "size": [OW, OH], "notes": notes, "cues": cues}
