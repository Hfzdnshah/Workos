"""ClipWeek engine: storage, transcription, moment finding, clip rendering, drafting, publishing."""
from __future__ import annotations

import json
import math
import os
import re
import shutil
import sqlite3
import subprocess
import threading
import time
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import numpy as np

ROOT = Path(__file__).parent
DATA = Path(os.environ.get("CLIPWEEK_DATA", ROOT / "data"))
for sub in ("videos", "clips", "uploads"):
    (DATA / sub).mkdir(parents=True, exist_ok=True)
DB_PATH = DATA / "clipweek.db"

WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "base")
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "")
ZERNIO_KEY = os.environ.get("ZERNIO_API_KEY", "")
ZERNIO_BASE = os.environ.get("ZERNIO_BASE", "https://zernio.com/api/v1").rstrip("/")

PLATFORMS = {
    "youtube":   {"name": "YouTube Shorts", "limit": 5000, "title_limit": 100, "needs_media": True,  "color": "#ff0033", "hour": (17, 0), "zernio": "youtube"},
    "tiktok":    {"name": "TikTok",         "limit": 2200, "title_limit": None, "needs_media": True,  "color": "#111111", "hour": (19, 0), "zernio": "tiktok"},
    "instagram": {"name": "Instagram Reels","limit": 2200, "title_limit": None, "needs_media": True,  "color": "#e1306c", "hour": (18, 0), "zernio": "instagram"},
    "facebook":  {"name": "Facebook",       "limit": 63206,"title_limit": None, "needs_media": False, "color": "#1877f2", "hour": (13, 0), "zernio": "facebook"},
    "linkedin":  {"name": "LinkedIn",       "limit": 3000, "title_limit": None, "needs_media": False, "color": "#0a66c2", "hour": (8, 30), "zernio": "linkedin"},
    "x":         {"name": "X",              "limit": 280,  "title_limit": None, "needs_media": False, "color": "#000000", "hour": (12, 30), "zernio": "twitter"},
    "threads":   {"name": "Threads",        "limit": 500,  "title_limit": None, "needs_media": False, "color": "#6b7280", "hour": (12, 0), "zernio": "threads"},
}

jobs = ThreadPoolExecutor(max_workers=1)  # ffmpeg/whisper are heavy: one at a time
_db_lock = threading.Lock()


# ---------------------------------------------------------------- storage
def db() -> sqlite3.Connection:
    con = sqlite3.connect(DB_PATH, check_same_thread=False)
    con.row_factory = sqlite3.Row
    return con


def init_db() -> None:
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS videos(id TEXT PRIMARY KEY, name TEXT, path TEXT, status TEXT, progress INT DEFAULT 0,
            duration REAL DEFAULT 0, error TEXT, created_at TEXT);
        CREATE TABLE IF NOT EXISTS clips(id TEXT PRIMARY KEY, video_id TEXT, title TEXT, start REAL, end REAL, score REAL,
            reason TEXT, transcript TEXT, caption_style TEXT DEFAULT 'highlight', aspect TEXT DEFAULT '9:16',
            status TEXT, version INT DEFAULT 0, created_at TEXT);
        CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, clip_id TEXT, platform TEXT, account_id TEXT, title TEXT,
            text TEXT, status TEXT, scheduled_at TEXT, published_at TEXT, error TEXT, media_path TEXT,
            external_url TEXT, created_at TEXT);
        """)


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def q(sql: str, args=(), one=False):
    with _db_lock, db() as c:
        rows = [dict(r) for r in c.execute(sql, args).fetchall()]
    return (rows[0] if rows else None) if one else rows


def ex(sql: str, args=()) -> None:
    with _db_lock, db() as c:
        c.execute(sql, args)


def update(table: str, id_: str, **fields) -> None:
    if fields:
        cols = ", ".join(f"{k}=?" for k in fields)
        ex(f"UPDATE {table} SET {cols} WHERE id=?", (*fields.values(), id_))


def media_url(path: str | Path | None) -> str | None:
    if not path:
        return None
    rel = Path(path).resolve().relative_to(DATA.resolve())
    return "/media/" + rel.as_posix()


# ---------------------------------------------------------------- serializers
def transcript_path(vid: str) -> Path:
    return DATA / "videos" / f"{vid}.json"


def load_segments(vid: str) -> list[dict]:
    p = transcript_path(vid)
    return json.loads(p.read_text())["segments"] if p.exists() else []


def video_out(v: dict) -> dict:
    n = q("SELECT COUNT(*) n FROM clips WHERE video_id=?", (v["id"],), one=True)["n"]
    return {k: v[k] for k in ("id", "name", "status", "progress", "duration", "error", "created_at")} | {
        "clip_count": n, "source_url": media_url(v["path"])}


def clip_dir(cid: str) -> Path:
    return DATA / "clips" / cid


def clip_out(c: dict) -> dict:
    d = clip_dir(c["id"])
    v = c.get("version", 0)
    out = {k: c[k] for k in ("id", "video_id", "title", "start", "end", "score", "reason", "transcript",
                             "caption_style", "aspect", "status")}
    ready = c["status"] == "ready"
    out["file_url"] = f"{media_url(d / 'clip.mp4')}?v={v}" if ready else None
    out["thumb_url"] = f"{media_url(d / 'thumb.jpg')}?v={v}" if ready else None
    return out


def post_media(p: dict) -> Path | None:
    if p.get("clip_id"):
        f = clip_dir(p["clip_id"]) / "clip.mp4"
        return f if f.exists() else None
    if p.get("media_path"):
        f = DATA / p["media_path"]
        return f if f.exists() else None
    return None


def post_issues(p: dict) -> list[str]:
    spec = PLATFORMS.get(p["platform"])
    if not spec:
        return [f"Unknown platform {p['platform']}"]
    issues = []
    text = p.get("text") or ""
    if len(text) > spec["limit"]:
        issues.append(f"Text is {len(text)} characters; {spec['name']} allows {spec['limit']}.")
    if not text.strip() and not spec["needs_media"]:
        issues.append("Text is empty.")
    if spec["needs_media"] and not post_media(p):
        issues.append(f"{spec['name']} needs a video or image.")
    if spec["title_limit"]:
        t = p.get("title") or ""
        if not t.strip():
            issues.append(f"{spec['name']} needs a title.")
        elif len(t) > spec["title_limit"]:
            issues.append(f"Title is {len(t)} characters; limit is {spec['title_limit']}.")
    if p.get("status") in ("draft", "scheduled") and not p.get("scheduled_at"):
        issues.append("No time set.")
    return issues


def post_out(p: dict) -> dict:
    m = post_media(p)
    thumb = None
    if p.get("clip_id") and (clip_dir(p["clip_id"]) / "thumb.jpg").exists():
        thumb = media_url(clip_dir(p["clip_id"]) / "thumb.jpg")
    elif m and m.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
        thumb = media_url(m)
    return {k: p.get(k) for k in ("id", "clip_id", "platform", "account_id", "title", "text", "status",
                                  "scheduled_at", "published_at", "error", "external_url")} | {
        "media_url": media_url(m), "thumb_url": thumb, "issues": post_issues(p)}


# ---------------------------------------------------------------- media helpers
def run(cmd: list[str], cwd: Path | None = None) -> subprocess.CompletedProcess:
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd[0]} failed: {r.stderr.strip()[-600:]}")
    return r


def probe_duration(path: Path) -> float:
    r = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)])
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def has_video_stream(path: Path) -> bool:
    r = run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)])
    return bool(r.stdout.strip())


def loudness_per_second(path: Path) -> np.ndarray:
    """RMS loudness per second (0..1 normalised). Empty if no audio."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", "8000", "-f", "s16le", "-"],
                       capture_output=True)
    pcm = np.frombuffer(r.stdout, dtype=np.int16).astype(np.float32)
    if pcm.size < 8000:
        return np.zeros(0)
    secs = pcm[: pcm.size // 8000 * 8000].reshape(-1, 8000)
    rms = np.sqrt((secs ** 2).mean(axis=1))
    return rms / (rms.max() or 1)


# ---------------------------------------------------------------- transcription
_whisper = None


def transcribe(path: Path, on_progress) -> list[dict]:
    global _whisper
    from faster_whisper import WhisperModel
    if _whisper is None:
        _whisper = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    segs, info = _whisper.transcribe(str(path), word_timestamps=True, vad_filter=True)
    out = []
    for s in segs:
        out.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip(),
                    "words": [{"s": round(w.start, 2), "e": round(w.end, 2), "w": w.word.strip()} for w in (s.words or [])]})
        if info.duration:
            on_progress(min(99, int(s.end / info.duration * 100)))
    return out


# ---------------------------------------------------------------- moment finding
HOOKS = {"secret", "never", "always", "why", "how", "mistake", "best", "worst", "actually", "crazy", "insane",
         "truth", "nobody", "everyone", "wrong", "stop", "first", "biggest", "realised", "realized", "wait",
         "surprise", "surprising", "honestly", "problem", "lesson", "money", "free", "hack", "tip"}
STOP = set("""a an the and or but if then so to of in on at for with from by is are was were be been being it its this
that these those i you he she we they me my your our their them his her as not no yes do does did have has had just
like really very can could would should will what when where which who whom there here about into over than too also
okay yeah well gonna going know think thing things get got make made said say one some all any more most much
honestly until because about would there their which really actually right going wanna kinda maybe something everything anything nothing changed little pretty people""".split())


def _text_score(text: str) -> tuple[float, list[str]]:
    words = re.findall(r"[a-zA-Z']+", text.lower())
    reasons, s = [], 0.0
    hooks = [w for w in words if w in HOOKS]
    if hooks:
        s += min(1.0, 0.25 * len(hooks)); reasons.append("hook words: " + ", ".join(sorted(set(hooks))[:4]))
    if "?" in text:
        s += 0.4; reasons.append("asks a question")
    if "!" in text:
        s += 0.3; reasons.append("exclamation")
    if re.search(r"\d", text):
        s += 0.3; reasons.append("specific numbers")
    return s, reasons


def find_moments_heuristic(segs: list[dict], loud: np.ndarray, duration: float,
                           count: int, min_len: float, max_len: float) -> list[dict]:
    cands = []
    if segs:
        for i in range(len(segs)):
            j, start = i, segs[i]["start"]
            while j < len(segs) and segs[j]["end"] - start < max_len:
                length = segs[j]["end"] - start
                if length >= min_len:
                    text = " ".join(s["text"] for s in segs[i:j + 1])
                    ts, reasons = _text_score(text)
                    words = len(text.split())
                    density = words / length  # ~2.5 wps is lively speech
                    lo = float(loud[int(start):int(segs[j]["end"]) + 1].mean()) if loud.size else 0.0
                    ends_clean = text.rstrip()[-1:] in ".!?"
                    score = ts + 0.8 * lo + 0.3 * min(1.0, density / 3) + (0.3 if ends_clean else 0)
                    if segs[i]["text"][:1].isupper():
                        score += 0.1
                    r = reasons + ([f"loud, energetic delivery ({lo:.0%})"] if lo > 0.5 else [])
                    cands.append({"start": start, "end": segs[j]["end"], "score": score, "reason": "; ".join(r) or "steady speech",
                                  "transcript": text})
                j += 1
    else:  # no speech: loudest windows
        L = (min_len + max_len) / 2
        for st in np.arange(0, max(0.0, duration - L) + 0.01, 2.0):
            lo = loud[int(st):int(st + L)].mean() if loud.size else 0
            cands.append({"start": float(st), "end": float(min(duration, st + L)), "score": float(lo),
                          "reason": f"loudest section (energy {lo:.0%})", "transcript": ""})
    cands.sort(key=lambda c: -c["score"])
    picked = []
    for c in cands:
        if all(c["end"] <= p["start"] or c["start"] >= p["end"] for p in picked):
            picked.append(c)
        if len(picked) >= count:
            break
    top = max((p["score"] for p in picked), default=1) or 1
    for p in picked:
        p["score"] = float(round(min(99.0, 100 * float(p["score"]) / float(top) * 0.95)))
        p["title"] = make_title(p["transcript"]) or f"Moment at {fmt_ts(p['start'])}"
    return sorted(picked, key=lambda p: p["start"])


def find_moments_ollama(segs, count, min_len, max_len) -> list[dict] | None:
    if not OLLAMA_MODEL or not segs:
        return None
    lines = "\n".join(f"[{s['start']:.1f}-{s['end']:.1f}] {s['text']}" for s in segs)[:24000]
    prompt = (f"You pick the best short-form clips from a video transcript. Choose {count} non-overlapping moments, "
              f"each {min_len:.0f}-{max_len:.0f} seconds, that work standalone: strong hook in the first line, a clear "
              f"payoff, ends on a complete sentence. Use only the timestamps given.\nReturn JSON: "
              '{"clips":[{"start":float,"end":float,"title":"<=60 chars","reason":"why it works","score":0-100}]}\n\n' + lines)
    try:
        r = httpx.post(f"{OLLAMA_URL}/api/generate", timeout=600,
                       json={"model": OLLAMA_MODEL, "prompt": prompt, "format": "json", "stream": False})
        clips = json.loads(r.json()["response"])["clips"]
    except Exception:
        return None
    out = []
    for c in clips:
        try:
            st, en = float(c["start"]), float(c["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if en - st < 3:
            continue
        text = " ".join(s["text"] for s in segs if s["end"] > st and s["start"] < en)
        out.append({"start": st, "end": en, "title": str(c.get("title") or make_title(text))[:80],
                    "reason": str(c.get("reason", "picked by local AI")), "score": float(c.get("score", 80)), "transcript": text})
    return out or None


def make_title(text: str) -> str:
    first = re.split(r"(?<=[.!?])\s", text.strip(), maxsplit=1)[0] if text else ""
    return (first[:57] + "...") if len(first) > 60 else first


def fmt_ts(s: float) -> str:
    return f"{int(s // 60)}:{int(s % 60):02d}"


def clip_transcript(vid: str, start: float, end: float) -> str:
    return " ".join(s["text"] for s in load_segments(vid) if s["end"] > start and s["start"] < end)


# ---------------------------------------------------------------- captions + render
ASPECTS = {"9:16": (1080, 1920), "1:1": (1080, 1080), "16:9": (1920, 1080)}


def _ass_time(t: float) -> str:
    t = max(0.0, t)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def _ass_escape(s: str) -> str:
    return s.replace("\\", "").replace("{", "(").replace("}", ")")


def build_ass(words: list[dict], start: float, end: float, style: str, W: int, H: int) -> str:
    size = int(min(W, H) * 0.075)
    margin = int(H * (0.2 if H > W else 0.08))
    if style == "box":
        st = f"Style: D,Arial,{size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,1,0,0,0,100,100,0,0,3,{size // 5},0,2,60,60,{margin},1"
    else:
        st = f"Style: D,Arial,{size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,{max(3, size // 14)},2,2,60,60,{margin},1"
    head = (f"[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\nWrapStyle: 0\n\n[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
            "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
            f"MarginR, MarginV, Encoding\n{st}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    ws = [w for w in words if w["e"] > start and w["s"] < end and w["w"]]
    chunks, cur = [], []
    for w in ws:
        if cur and (len(cur) >= 3 or w["s"] - cur[-1]["e"] > 0.6 or cur[-1]["w"][-1:] in ".!?,"):
            chunks.append(cur); cur = []
        cur.append(w)
    if cur:
        chunks.append(cur)
    lines = []
    for ch in chunks:
        c0, c1 = max(ch[0]["s"], start) - start, min(ch[-1]["e"], end) - start
        if style == "highlight":
            for k, w in enumerate(ch):
                ws_ = max(w["s"], start) - start
                we = (max(ch[k + 1]["s"], start) - start) if k + 1 < len(ch) else c1
                txt = " ".join(("{\\c&H00E5FF&}" + _ass_escape(x["w"].upper()) + "{\\c&HFFFFFF&}") if x is w
                               else _ass_escape(x["w"].upper()) for x in ch)
                lines.append(f"Dialogue: 0,{_ass_time(ws_)},{_ass_time(we)},D,,0,0,0,,{txt}")
        else:
            txt = " ".join(_ass_escape(x["w"]) for x in ch)
            lines.append(f"Dialogue: 0,{_ass_time(c0)},{_ass_time(c1)},D,,0,0,0,,{txt}")
    return head + "\n".join(lines) + "\n"


def render_clip(cid: str) -> None:
    c = q("SELECT * FROM clips WHERE id=?", (cid,), one=True)
    if not c:
        return
    v = q("SELECT * FROM videos WHERE id=?", (c["video_id"],), one=True)
    d = clip_dir(cid); d.mkdir(parents=True, exist_ok=True)
    try:
        src = Path(v["path"])
        W, H = ASPECTS.get(c["aspect"], ASPECTS["9:16"])
        dur = max(0.5, c["end"] - c["start"])
        tmp = d / "render.mp4"
        if has_video_stream(src):
            vf = (f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1")
            src_args = ["-ss", f"{c['start']:.2f}", "-t", f"{dur:.2f}", "-i", str(src)]
            maps = []
        else:  # audio-only source: dark background
            vf = "setsar=1"
            src_args = ["-f", "lavfi", "-t", f"{dur:.2f}", "-i", f"color=c=0x111827:s={W}x{H}:r=30",
                        "-ss", f"{c['start']:.2f}", "-t", f"{dur:.2f}", "-i", str(src)]
            maps = ["-map", "0:v", "-map", "1:a"]
        words = [w for s in load_segments(v["id"]) for w in s.get("words", [])]
        if c["caption_style"] != "none" and words:
            (d / "captions.ass").write_text(build_ass(words, c["start"], c["end"], c["caption_style"], W, H))
            vf += ",subtitles=captions.ass"
        run(["ffmpeg", "-y", "-v", "error", *src_args, *maps, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast",
             "-crf", "23", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
             "-shortest", tmp.name], cwd=d)
        tmp.replace(d / "clip.mp4")
        run(["ffmpeg", "-y", "-v", "error", "-ss", str(min(1.0, dur / 2)), "-i", "clip.mp4", "-frames:v", "1",
             "-vf", "scale=360:-2", "thumb.jpg"], cwd=d)
        update("clips", cid, status="ready", version=(c.get("version") or 0) + 1)
    except Exception as e:  # keep the error visible on the clip
        update("clips", cid, status="error", reason=f"Render failed: {e}"[:500])


# ---------------------------------------------------------------- pipeline
def process_video(vid: str, count: int = 6, min_len: float = 15, max_len: float = 60, retranscribe: bool = True) -> None:
    v = q("SELECT * FROM videos WHERE id=?", (vid,), one=True)
    if not v:
        return
    path = Path(v["path"])
    try:
        duration = probe_duration(path)
        update("videos", vid, duration=duration, status="transcribing", progress=0, error=None)
        warning = None
        if retranscribe or not transcript_path(vid).exists():
            try:
                segs = transcribe(path, lambda p: update("videos", vid, progress=p))
                transcript_path(vid).write_text(json.dumps({"segments": segs}))
            except Exception as e:  # keep going on loudness alone, but say why captions are missing
                warning = f"Transcription failed, clips picked by loudness and have no captions: {e}"[:500]
        segs = load_segments(vid)
        update("videos", vid, status="finding", progress=0)
        min_len, max_len = min(min_len, duration), min(max_len, duration)
        moments = find_moments_ollama(segs, count, min_len, max_len) or \
            find_moments_heuristic(segs, loudness_per_second(path), duration, count, min_len, max_len)
        # replace auto clips that have no posts attached
        for c in q("SELECT id FROM clips WHERE video_id=?", (vid,)):
            if not q("SELECT 1 FROM posts WHERE clip_id=?", (c["id"],)):
                ex("DELETE FROM clips WHERE id=?", (c["id"],))
                shutil.rmtree(clip_dir(c["id"]), ignore_errors=True)
        ids = []
        for m in moments:
            cid = new_id()
            ex("INSERT INTO clips(id,video_id,title,start,end,score,reason,transcript,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
               (cid, vid, m["title"], m["start"], m["end"], m["score"], m["reason"], m["transcript"], "rendering", now_iso()))
            ids.append(cid)
        update("videos", vid, status="rendering", progress=0)
        for i, cid in enumerate(ids):
            render_clip(cid)
            update("videos", vid, progress=int((i + 1) / len(ids) * 100))
        update("videos", vid, status="ready", progress=100, error=warning)
    except Exception as e:
        update("videos", vid, status="error", error=str(e)[:800])


# ---------------------------------------------------------------- drafting
def hashtags(text: str, n: int) -> list[str]:
    words = [w.lower() for w in re.findall(r"[A-Za-z]{5,}", text) if w.lower() not in STOP]
    return ["#" + w for w, _ in Counter(words).most_common(n)]


def fit(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    cut = cut[: cut.rfind(" ")] if " " in cut[-30:] else cut
    return cut.rstrip(" ,.;:") + "…"


def draft_template(platform: str, title: str, transcript: str) -> dict:
    spec = PLATFORMS[platform]
    hook = title.strip() or make_title(transcript)
    body = transcript.strip()
    if hook and body.startswith(hook.rstrip(".…")):  # don't repeat the hook line
        body = body[len(hook.rstrip(".…")):].lstrip(" .!?…")
    if platform == "x":
        tags = " ".join(hashtags(body, 2))
        room = 280 - len(hook) - len(tags) - 4
        text = f"{hook}\n\n{fit(body, max(0, room))}\n{tags}" if room > 40 else fit(hook, 280)
        return {"text": text.strip(), "title": None}
    if platform == "threads":
        return {"text": fit(f"{hook}\n\n{body}", 500), "title": None}
    if platform == "linkedin":
        return {"text": fit(f"{hook}\n\n{fit(body, 1200)}\n\nWhat's your take?\n\n{' '.join(hashtags(body, 3))}", 3000), "title": None}
    if platform in ("instagram", "tiktok"):
        return {"text": fit(f"{hook}\n\n{fit(body, 300)}\n\n{' '.join(hashtags(body, 5))}", spec["limit"]), "title": None}
    if platform == "youtube":
        return {"text": fit(f"{fit(body, 400)}\n\n#shorts {' '.join(hashtags(body, 3))}", 5000), "title": fit(hook, 100)}
    return {"text": fit(f"{hook}\n\n{fit(body, 600)}", spec["limit"]), "title": None}


def draft_ollama(platform: str, title: str, transcript: str) -> dict | None:
    if not OLLAMA_MODEL:
        return None
    spec = PLATFORMS[platform]
    prompt = (f"Write a {spec['name']} post for a short video clip. Max {spec['limit']} characters"
              + (f", plus a title of max {spec['title_limit']} characters" if spec["title_limit"] else "")
              + ". Match the platform's tone, open with a hook, no made-up facts. Return JSON {\"text\":..., \"title\":...}.\n\n"
              f"Clip title: {title}\nTranscript: {transcript[:3000]}")
    try:
        r = httpx.post(f"{OLLAMA_URL}/api/generate", timeout=300,
                       json={"model": OLLAMA_MODEL, "prompt": prompt, "format": "json", "stream": False})
        d = json.loads(r.json()["response"])
        return {"text": str(d.get("text", "")), "title": d.get("title")} if d.get("text") else None
    except Exception:
        return None


def local_tz():
    return datetime.now().astimezone().tzinfo


def next_slot(platform: str, after: datetime | None = None) -> str:
    """First day from `after` (default: tomorrow) with no post on this platform, at the platform's usual hour."""
    tz = local_tz()
    day = (after or datetime.now(tz) + timedelta(days=1)).astimezone(tz).date()
    h, m = PLATFORMS[platform]["hour"]
    taken = {p["scheduled_at"][:10] for p in q("SELECT scheduled_at FROM posts WHERE platform=? AND scheduled_at IS NOT NULL", (platform,))}
    for i in range(365):
        dt = datetime(day.year, day.month, day.day, h, m, tzinfo=tz) + timedelta(days=i)
        iso = dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        if iso[:10] not in taken:
            return iso
    return iso


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def norm_iso(s: str | None) -> str | None:
    if not s:
        return None
    dt = parse_iso(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=local_tz())
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def create_post(platform: str, text: str, scheduled_at=None, clip_id=None, media_path=None, title=None, account_id=None) -> dict:
    if platform not in PLATFORMS:
        raise ValueError(f"Unknown platform {platform}")
    pid = new_id()
    ex("INSERT INTO posts(id,clip_id,platform,account_id,title,text,status,scheduled_at,media_path,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
       (pid, clip_id, platform, account_id, title, text, "draft", norm_iso(scheduled_at), media_path, now_iso()))
    return get_post(pid)


def get_post(pid: str) -> dict | None:
    return q("SELECT * FROM posts WHERE id=?", (pid,), one=True)


def draft_for_clip(cid: str, platforms: list[str], start_at: str | None = None) -> list[dict]:
    c = q("SELECT * FROM clips WHERE id=?", (cid,), one=True)
    if not c:
        raise KeyError("clip not found")
    after = parse_iso(norm_iso(start_at)) if start_at else None
    out = []
    for p in platforms:
        if p not in PLATFORMS:
            continue
        d = draft_ollama(p, c["title"], c["transcript"] or "") or draft_template(p, c["title"], c["transcript"] or "")
        out.append(create_post(p, d["text"], next_slot(p, after), clip_id=cid, title=d.get("title")))
    return out


# ---------------------------------------------------------------- publishing
_acct_cache: tuple[float, list] = (0.0, [])


def publisher_mode() -> str:
    return "zernio" if ZERNIO_KEY else "manual"


def zernio_headers() -> dict:
    return {"Authorization": f"Bearer {ZERNIO_KEY}"}


def accounts() -> list[dict]:
    global _acct_cache
    if not ZERNIO_KEY:
        return []
    if time.time() - _acct_cache[0] < 300:
        return _acct_cache[1]
    back = {v["zernio"]: k for k, v in PLATFORMS.items()}
    try:
        r = httpx.get(f"{ZERNIO_BASE}/accounts", headers=zernio_headers(), timeout=20)
        r.raise_for_status()
        raw = r.json().get("accounts", [])
        acc = [{"id": a.get("_id") or a.get("id"), "platform": back.get(a.get("platform"), a.get("platform")),
                "name": a.get("displayName") or a.get("username") or a.get("name") or ""} for a in raw]
    except Exception:
        acc = []
    _acct_cache = (time.time(), acc)
    return acc


def _zernio_upload(f: Path) -> dict:
    ctype = {".mp4": "video/mp4", ".mov": "video/quicktime", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
             ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif"}.get(f.suffix.lower(), "application/octet-stream")
    r = httpx.post(f"{ZERNIO_BASE}/media/presign", headers=zernio_headers(), timeout=30,
                   json={"filename": f.name, "contentType": ctype})
    r.raise_for_status()
    up = r.json()
    with f.open("rb") as fh:
        httpx.put(up["uploadUrl"], content=fh.read(), headers={"Content-Type": ctype}, timeout=600).raise_for_status()
    return {"type": "video" if ctype.startswith("video") else "image", "url": up["publicUrl"]}


def publish(pid: str) -> dict:
    p = get_post(pid)
    if not p:
        raise KeyError("post not found")
    issues = post_issues(p | {"status": "x"})
    if issues:
        update("posts", pid, status="failed", error="; ".join(issues))
        return get_post(pid)
    if publisher_mode() == "manual":
        update("posts", pid, status="published", published_at=now_iso(), error=None)
        return get_post(pid)
    update("posts", pid, status="publishing", error=None)
    try:
        spec = PLATFORMS[p["platform"]]
        acct = p["account_id"] or next((a["id"] for a in accounts() if a["platform"] == p["platform"]), None)
        if not acct:
            raise RuntimeError(f"No connected {spec['name']} account in Zernio.")
        body = {"content": p["text"], "publishNow": True,
                "platforms": [{"platform": spec["zernio"], "accountId": acct}]}
        if p["title"]:
            body["platforms"][0]["platformSpecificData"] = {"title": p["title"]}
        m = post_media(p)
        if m:
            body["mediaItems"] = [_zernio_upload(m)]
        r = httpx.post(f"{ZERNIO_BASE}/posts", headers=zernio_headers() | {"Idempotency-Key": pid}, json=body, timeout=120)
        if r.status_code >= 400:
            raise RuntimeError(f"Zernio {r.status_code}: {r.text[:300]}")
        plats = (r.json().get("post") or {}).get("platforms") or [{}]
        update("posts", pid, status="published", published_at=now_iso(), account_id=acct,
               external_url=plats[0].get("platformPostUrl"))
    except Exception as e:
        update("posts", pid, status="failed", error=str(e)[:500])
    return get_post(pid)


def scheduler_loop(stop: threading.Event) -> None:
    """Publishes approved posts when due. In manual mode they stay 'scheduled' for you to post by hand."""
    while not stop.wait(30):
        if publisher_mode() != "zernio":
            continue
        for p in q("SELECT id FROM posts WHERE status='scheduled' AND scheduled_at<=?", (now_iso(),)):
            publish(p["id"])
