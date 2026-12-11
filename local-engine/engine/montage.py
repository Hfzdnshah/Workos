"""Motion-ranked gameplay moments and vertical montage rendering."""
import math
import tempfile
from pathlib import Path

import numpy as np

from . import config, media, textproc

SAMPLE_RATE = 3
SAMPLE_WIDTH, SAMPLE_HEIGHT = 96, 54
LAYOUTS = ("fit", "stacked")


def _number(value, label):
    try:
        n = float(value)
    except (ValueError, TypeError, OverflowError):
        raise ValueError(f"{label} must be a number.") from None
    if not math.isfinite(n):
        raise ValueError(f"{label} must be a number.")
    return n


def validate_job(kind, params):
    if kind == "gameplay_scan":
        if params.get("target", 45) not in (15, 30, 45, 60):
            raise ValueError("Choose a montage limit of 15, 30, 45 or 60 seconds.")
        return
    cuts = params.get("moments")
    if not isinstance(cuts, list) or not 1 <= len(cuts) <= 10:
        raise ValueError("Choose between one and ten moments.")
    total = 0
    for index, cut in enumerate(cuts, 1):
        if not isinstance(cut, dict):
            raise ValueError(f"Moment {index} needs a start and an end.")
        start = _number(cut.get("start"), f"Moment {index} start")
        end = _number(cut.get("end"), f"Moment {index} end")
        if start < 0 or end - start < 0.5:
            raise ValueError(f"Moment {index} must start at or after 0 and last at least 0.5 seconds.")
        total += end - start
        cut.update(start=start, end=end)
    if total > 60.001:
        raise ValueError("Keep the combined montage at 60 seconds or less.")
    layout = params.get("layout", "fit")
    if layout not in LAYOUTS:
        raise ValueError("Choose Fit full gameplay or Facecam + gameplay.")
    if layout == "stacked":
        crop = params.get("facecam")
        if not isinstance(crop, dict):
            raise ValueError("Enter the position and size of your facecam.")
        for key in ("x", "y", "width", "height"):
            crop[key] = _number(crop.get(key), f"Facecam {key}")
        if not (0 <= crop["x"] <= 90 and 0 <= crop["y"] <= 90 and
                5 <= crop["width"] <= 100 - crop["x"] and
                5 <= crop["height"] <= 100 - crop["y"]):
            raise ValueError("The facecam crop must fit within the source and be at least 5% wide and high.")
    focus = _number(params.get("focus", 50), "Gameplay crop position")
    if not 0 <= focus <= 100:
        raise ValueError("Gameplay crop position must be between 0 and 100.")
    params["focus"] = focus
    if not isinstance(params.get("segments", []), list):
        raise ValueError("Montage subtitles must be a list of segments.")


def _video_info(source):
    info = media.probe(source)
    if not info["has_video"] or not math.isfinite(info["duration"]) or info["duration"] < 0.5:
        raise ValueError("Choose a video with at least 0.5 seconds of gameplay.")
    return info


def pick_moments(deltas, duration, target):
    """Rank by local motion; prefer sustained activity over an isolated cut."""
    if not len(deltas) or float(np.max(deltas)) < 0.7:
        return []
    floor = np.median(deltas)
    smoothed = np.convolve(deltas, np.full(3, 1 / 3), mode="same") if len(deltas) >= 3 else deltas
    ranked = np.argsort(-smoothed, kind="stable")
    limit = max(1, min(8, round(target / 7.5)))
    cut_length = min(duration, target / limit)
    chosen = []
    for i in ranked:
        if smoothed[i] < max(0.7, float(floor) * 1.08):
            break
        peak = (int(i) + 1) / SAMPLE_RATE
        start = min(max(0, peak - cut_length * 0.4), duration - cut_length)
        end = start + cut_length
        if any(start < cut["end"] - 0.0001 and end > cut["start"] + 0.0001 for cut in chosen):
            continue
        chosen.append({"start": round(start, 3), "end": round(end, 3), "peak": round(peak, 2)})
        if len(chosen) >= limit:
            break
    # Open with the strongest burst, then put the other cuts in match order.
    return chosen[:1] + sorted(chosen[1:], key=lambda cut: cut["start"])


def scan(ctx, source, target):
    info = _video_info(source)
    duration = info["duration"]
    with tempfile.TemporaryDirectory(dir=config.TMP) as directory:
        raw = Path(directory) / "samples.gray"
        ctx.ffmpeg(["-i", source, "-map", "0:v:0", "-an",
                    "-vf", f"fps={SAMPLE_RATE},scale={SAMPLE_WIDTH}:{SAMPLE_HEIGHT},format=gray",
                    "-threads:v", 1, "-f", "rawvideo", raw], duration=duration, span=85)
        deltas = []
        with raw.open("rb") as stream:
            previous = None
            while data := stream.read(SAMPLE_WIDTH * SAMPLE_HEIGHT):
                ctx.check()
                frame = np.frombuffer(data, dtype=np.uint8).reshape(SAMPLE_HEIGHT, SAMPLE_WIDTH)
                # Focus on the playfield. Leave HUD and webcam edges mostly out of the score.
                frame = frame[7:-7, 12:-12].astype(np.int16)
                if previous is not None:
                    deltas.append(float(np.mean(np.abs(frame - previous))))
                previous = frame
    return {"moments": pick_moments(np.asarray(deltas), duration, target), "duration": duration}


def _layout_filter(layout, facecam, focus, width, height):
    if layout == "stacked":
        top = (height * 2 // 5) & ~1
        bottom = height - top
        x, y, w, h = (facecam[k] / 100 for k in ("x", "y", "width", "height"))
        return (
            f"[0:v]setsar=1,split[cam][game];"
            f"[cam]crop=iw*{w}:ih*{h}:iw*{x}:ih*{y},"
            f"scale={width}:{top}:force_original_aspect_ratio=increase,crop={width}:{top},setsar=1[top];"
            f"[game]scale={width}:{bottom}:force_original_aspect_ratio=increase,"
            f"crop={width}:{bottom}:(iw-ow)*{focus / 100}:(ih-oh)/2,setsar=1[bottom];"
            "[top][bottom]vstack[vertical]"
        )
    # Fit the entire HUD over a soft version of the same frame.
    return (
        f"[0:v]setsar=1,split[bg][game];"
        f"[bg]scale={width // 3}:{height // 3}:force_original_aspect_ratio=increase,"
        f"crop={width // 3}:{height // 3},gblur=sigma=16,scale={width}:{height},setsar=1[back];"
        f"[game]scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[front];"
        "[back][front]overlay=(W-w)/2:(H-h)/2[vertical]"
    )


def _render_part(ctx, source, start, end, info, params, width, height, work, part, preset):
    duration = end - start
    inputs = ["-ss", start, "-i", source]
    if not info["has_audio"]:
        inputs += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
    graph = _layout_filter(params.get("layout", "fit"), params.get("facecam"), params["focus"], width, height)
    words = [
        {**w, "start": max(start, w["start"]) - start, "end": min(end, w["end"]) - start}
        for w in textproc.words_in(params.get("segments", []), start, end)
    ]
    captions = ""
    if words:
        (work / "caption.ass").write_text(textproc.to_ass(words, width, height, style={
            "size": round(height * 0.039),
            "margin_v": round(height * (0.54 if params.get("layout") == "stacked" else 0.22)),
            "accent": "&H00FFFFFF&",
        }), encoding="utf-8")
        captions = "ass=caption.ass,"
    audio_source = "[0:a:0]" if info["has_audio"] else "[1:a:0]"
    graph += (f";[vertical]fps=30,tpad=stop_mode=clone:stop_duration=0.5,{captions}format=yuv420p[v];"
              f"{audio_source}aresample=48000,asetpts=PTS-STARTPTS,apad[a]")
    ctx.ffmpeg([*inputs, "-filter_complex_threads", 2, "-filter_complex", graph,
                "-map", "[v]", "-map", "[a]", "-t", duration, "-c:v", "libx264", "-preset", preset,
                "-crf", 22 if width == 1080 else 28, "-c:a", "aac", "-b:a", "160k", "-ar", 48000,
                "-ac", 2, part], duration=duration, cwd=str(work))


def render(ctx, source, params, preview=False):
    info = _video_info(source)
    cuts = params["moments"]
    for index, cut in enumerate(cuts, 1):
        if cut["start"] >= info["duration"] or cut["end"] > info["duration"] + 0.001:
            raise ValueError(f"Moment {index} extends past the {info['duration']:.3f}s source.")
    width, height = (540, 960) if preview else (1080, 1920)
    preset = "ultrafast" if preview else "veryfast"
    suffix = "-preview" if preview else ""
    name = f"{Path(source).stem[:74]}-montage-{ctx.id}{suffix}.mp4"
    output = config.OUT / name
    with tempfile.TemporaryDirectory(dir=config.OUT) as directory:
        work = Path(directory)
        parts = []
        for i, cut in enumerate(cuts):
            ctx.progress_range = (i * 95 / len(cuts), .95 / len(cuts))
            part = work / f"part-{i:02}.mp4"
            try:
                _render_part(ctx, source, cut["start"], min(cut["end"], info["duration"]),
                             info, params, width, height, work, part, preset)
            finally:
                ctx.progress_range = (0, 1)
            parts.append(part.name)
        (work / "parts.txt").write_text("".join(f"file '{part}'\n" for part in parts), encoding="ascii")
        staged = work / "montage.mp4"
        ctx.ffmpeg(["-f", "concat", "-i", "parts.txt", "-map", "0:v:0", "-map", "0:a:0",
                    "-c", "copy", "-movflags", "+faststart", staged], cwd=str(work), base=95, span=5)
        check = media.probe(staged)
        ctx.check()
        staged.replace(output)
    return {"output": str(output), "duration": round(check["duration"], 2), "size": [width, height], "notes": {}}
