"""ClipWeek: run with `python app.py`, open http://localhost:8787"""
import os
import shutil
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

import engine as E

ROOT = Path(__file__).parent
_stop = threading.Event()


@asynccontextmanager
async def lifespan(_):
    E.init_db()
    # videos stuck mid-pipeline after a restart: mark them so the user can re-run
    E.ex("UPDATE videos SET status='error', error='Interrupted by restart: press Find again' "
         "WHERE status IN ('queued','transcribing','finding','rendering')")
    for c in E.q("SELECT id FROM clips WHERE status='rendering'"):
        E.jobs.submit(E.render_clip, c["id"])
    threading.Thread(target=E.scheduler_loop, args=(_stop,), daemon=True).start()
    yield
    _stop.set()


app = FastAPI(title="ClipWeek", lifespan=lifespan)
app.mount("/media", StaticFiles(directory=E.DATA), name="media")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


def _get(table, id_):
    row = E.q(f"SELECT * FROM {table} WHERE id=?", (id_,), one=True)
    if not row:
        raise HTTPException(404, f"{table[:-1]} not found")
    return row


def _save_upload(f: UploadFile, folder: str) -> Path:
    ext = Path(f.filename or "file").suffix.lower()[:8]
    dest = E.DATA / folder / f"{E.new_id()}{ext}"
    with dest.open("wb") as out:
        shutil.copyfileobj(f.file, out)
    return dest


# ------------------------------------------------------------ videos
@app.post("/api/videos")
def upload_video(file: UploadFile = File(...)):
    path = _save_upload(file, "videos")
    vid = path.stem
    E.ex("INSERT INTO videos(id,name,path,status,created_at) VALUES(?,?,?,?,?)",
         (vid, file.filename, str(path), "queued", E.now_iso()))
    E.jobs.submit(E.process_video, vid)
    return {"id": vid}


@app.get("/api/videos")
def list_videos():
    return [E.video_out(v) for v in E.q("SELECT * FROM videos ORDER BY created_at DESC")]


@app.get("/api/videos/{vid}")
def get_video(vid: str):
    v = _get("videos", vid)
    segs = [{k: s[k] for k in ("start", "end", "text")} for s in E.load_segments(vid)]
    clips = [E.clip_out(c) for c in E.q("SELECT * FROM clips WHERE video_id=? ORDER BY start", (vid,))]
    return E.video_out(v) | {"segments": segs, "clips": clips}


@app.post("/api/videos/{vid}/find")
def find_again(vid: str, body: dict = Body(default={})):
    _get("videos", vid)
    E.update("videos", vid, status="queued", progress=0, error=None)
    E.jobs.submit(E.process_video, vid, int(body.get("count", 6)), float(body.get("min_len", 15)),
                  float(body.get("max_len", 60)), False)
    return {"ok": True}


@app.delete("/api/videos/{vid}")
def delete_video(vid: str):
    v = _get("videos", vid)
    for c in E.q("SELECT id FROM clips WHERE video_id=?", (vid,)):
        delete_clip(c["id"])
    Path(v["path"]).unlink(missing_ok=True)
    E.transcript_path(vid).unlink(missing_ok=True)
    E.ex("DELETE FROM videos WHERE id=?", (vid,))
    return {"ok": True}


# ------------------------------------------------------------ clips
@app.get("/api/clips")
def list_clips(video_id: str | None = None):
    rows = E.q("SELECT * FROM clips WHERE video_id=? ORDER BY start", (video_id,)) if video_id \
        else E.q("SELECT * FROM clips ORDER BY created_at DESC")
    return [E.clip_out(c) for c in rows]


@app.post("/api/clips")
def add_clip(body: dict = Body(...)):
    v = _get("videos", body.get("video_id", ""))
    start, end = float(body.get("start", 0)), float(body.get("end", 30))
    end = min(end, v["duration"] or end)
    if end - start < 1:
        raise HTTPException(400, "Clip must be at least 1 second long.")
    text = E.clip_transcript(v["id"], start, end)
    cid = E.new_id()
    E.ex("INSERT INTO clips(id,video_id,title,start,end,score,reason,transcript,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
         (cid, v["id"], body.get("title") or E.make_title(text) or f"Clip at {E.fmt_ts(start)}", start, end, None,
          "added by you", text, "rendering", E.now_iso()))
    E.jobs.submit(E.render_clip, cid)
    return E.clip_out(_get("clips", cid))


@app.patch("/api/clips/{cid}")
def edit_clip(cid: str, body: dict = Body(...)):
    c = _get("clips", cid)
    fields = {k: body[k] for k in ("title", "start", "end", "caption_style", "aspect") if k in body}
    if "caption_style" in fields and fields["caption_style"] not in ("normal", "box", "highlight", "none"):
        raise HTTPException(400, "caption_style must be normal, box, highlight or none")
    if "aspect" in fields and fields["aspect"] not in E.ASPECTS:
        raise HTTPException(400, "aspect must be 9:16, 1:1 or 16:9")
    start, end = float(fields.get("start", c["start"])), float(fields.get("end", c["end"]))
    if end - start < 1:
        raise HTTPException(400, "Clip must be at least 1 second long.")
    needs_render = any(k in fields for k in ("start", "end", "caption_style", "aspect"))
    if "start" in fields or "end" in fields:
        fields["transcript"] = E.clip_transcript(c["video_id"], start, end)
    if needs_render:
        fields["status"] = "rendering"
    E.update("clips", cid, **fields)
    if needs_render:
        E.jobs.submit(E.render_clip, cid)
    return E.clip_out(_get("clips", cid))


@app.delete("/api/clips/{cid}")
def delete_clip(cid: str):
    _get("clips", cid)
    E.ex("DELETE FROM posts WHERE clip_id=? AND status IN ('draft','failed')", (cid,))
    if E.q("SELECT 1 FROM posts WHERE clip_id=?", (cid,)):
        raise HTTPException(400, "This clip has scheduled or published posts. Unapprove or delete them first.")
    shutil.rmtree(E.clip_dir(cid), ignore_errors=True)
    E.ex("DELETE FROM clips WHERE id=?", (cid,))
    return {"ok": True}


@app.post("/api/clips/{cid}/drafts")
def draft_posts(cid: str, body: dict = Body(...)):
    _get("clips", cid)
    posts = E.draft_for_clip(cid, body.get("platforms") or [], body.get("start_at"))
    return [E.post_out(p) for p in posts]


# ------------------------------------------------------------ posts
def _list_posts(frm, to):
    sql, args = "SELECT * FROM posts", []
    if frm and to:
        sql += " WHERE scheduled_at>=? AND scheduled_at<?"
        args = [E.norm_iso(frm), E.norm_iso(to)]
    return [E.post_out(p) for p in E.q(sql + " ORDER BY scheduled_at", args)]


@app.get("/api/posts")
def get_posts(request: Request):
    return _list_posts(request.query_params.get("from"), request.query_params.get("to"))


@app.post("/api/posts")
def new_post(body: dict = Body(...)):
    try:
        p = E.create_post(body.get("platform", ""), body.get("text", ""), body.get("scheduled_at"),
                          body.get("clip_id"), body.get("media_path"), body.get("title"), body.get("account_id"))
    except ValueError as e:
        raise HTTPException(400, str(e))
    return E.post_out(p)


@app.patch("/api/posts/{pid}")
def edit_post(pid: str, body: dict = Body(...)):
    p = _get("posts", pid)
    if p["status"] in ("publishing", "published"):
        raise HTTPException(400, "Published posts can't be edited here.")
    fields = {k: body[k] for k in ("text", "title", "platform", "account_id") if k in body}
    if "scheduled_at" in body:
        fields["scheduled_at"] = E.norm_iso(body["scheduled_at"])
    if "platform" in fields and fields["platform"] not in E.PLATFORMS:
        raise HTTPException(400, "Unknown platform")
    E.update("posts", pid, **fields)
    return E.post_out(_get("posts", pid))


@app.post("/api/posts/{pid}/approve")
def approve(pid: str):
    p = _get("posts", pid)
    issues = E.post_issues(p)
    if issues:
        raise HTTPException(400, "Fix first: " + " ".join(issues))
    E.update("posts", pid, status="scheduled", error=None)
    return E.post_out(_get("posts", pid))


@app.post("/api/posts/{pid}/unapprove")
def unapprove(pid: str):
    p = _get("posts", pid)
    if p["status"] in ("publishing", "published"):
        raise HTTPException(400, "Already published.")
    E.update("posts", pid, status="draft")
    return E.post_out(_get("posts", pid))


@app.post("/api/posts/{pid}/publish_now")
def publish_now(pid: str):
    _get("posts", pid)
    return E.post_out(E.publish(pid))


@app.delete("/api/posts/{pid}")
def delete_post(pid: str):
    _get("posts", pid)
    E.ex("DELETE FROM posts WHERE id=?", (pid,))
    return {"ok": True}


# ------------------------------------------------------------ misc
@app.post("/api/uploads")
def upload_media(file: UploadFile = File(...)):
    path = _save_upload(file, "uploads")
    rel = path.relative_to(E.DATA).as_posix()
    return {"media_path": rel, "url": E.media_url(path)}


@app.get("/api/platforms")
def platforms():
    return {k: {f: v[f] for f in ("name", "limit", "title_limit", "needs_media", "color")} for k, v in E.PLATFORMS.items()}


@app.get("/api/settings")
def settings():
    from datetime import datetime
    return {"llm": f"ollama:{E.OLLAMA_MODEL}" if E.OLLAMA_MODEL else "heuristic",
            "publisher": E.publisher_mode(), "accounts": E.accounts(),
            "timezone": str(datetime.now().astimezone().tzinfo)}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", 8787)))
