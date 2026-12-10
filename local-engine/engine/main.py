"""AI Command Office Local Engine. Binds 127.0.0.1 only; every /api route needs the bearer token."""
import math, re, secrets, shutil, tempfile
from functools import lru_cache
from pathlib import Path
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel
from . import config, content, handlers, hardware, jobs, montage, product, publisher, textproc as tp

VERSION = "0.3.0"
TOKEN = config.get_token()
app = FastAPI(title="AI Command Office Local Engine", version=VERSION, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(CORSMiddleware, allow_origins=config.ALLOWED_ORIGINS, allow_origin_regex=r"^http://(127\.0\.0\.1|localhost)(:\d+)?$",
                   allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def private_network(request: Request, call_next):
    # Chrome Private Network Access: public HTTPS page -> localhost needs this on the preflight.
    resp = await call_next(request)
    if request.method == "OPTIONS" and request.headers.get("access-control-request-private-network"):
        resp.headers["Access-Control-Allow-Private-Network"] = "true"
    return resp


def auth(request: Request):
    h = request.headers.get("authorization", "")
    tok = h[7:] if h.lower().startswith("bearer ") else request.query_params.get("token", "")
    if not secrets.compare_digest(tok, TOKEN): raise HTTPException(401, "invalid or missing engine token")


@app.on_event("startup")
def _start():
    _build()  # Capture the running revision before subsequent pulls change HEAD.
    config.ensure_dirs(); jobs.start_worker(); publisher.init()


@app.get("/health")
def health(): return {"ok": True, "service": "ai-command-office-engine", "version": VERSION, "build": _build()}


@app.get("/api/status", dependencies=[Depends(auth)])
def status():
    hw = hardware.hardware(); return {"version": VERSION, "hardware": hw, "recommended": hardware.recommend(hw), "services": hardware.services()}


def _name(n):
    n = re.sub(r"[^\w.\- ]", "_", Path(n).name).strip(" .")
    if not n or Path(n).suffix.lower() not in config.MEDIA_EXT: raise HTTPException(400, "unsupported file type")
    return n


def _media_destination(name):
    dst = config.MEDIA / _name(name)
    if dst.exists() or dst.is_symlink():
        dst = dst.with_name(f"{dst.stem[:100]}-{secrets.token_hex(5)}{dst.suffix}")
    return dst


@app.post("/api/files/upload", dependencies=[Depends(auth)])
def upload(file: UploadFile = File(...)):
    dst = _media_destination(file.filename)
    with tempfile.TemporaryDirectory(dir=config.MEDIA) as tmp:
        staged = Path(tmp) / dst.name
        with staged.open("wb") as out:
            shutil.copyfileobj(file.file, out, 1 << 20)
        staged.replace(dst)
    return {"name": dst.name, "size": dst.stat().st_size}


class ImportReq(BaseModel): path: str; copy_file: bool = False


@app.post("/api/files/import", dependencies=[Depends(auth)])
def import_path(r: ImportReq):
    raw = r.path.strip().strip('"\'').strip()   # Windows "Copy as path" wraps in quotes
    if not raw: raise HTTPException(400, "No file path given. Paste the full path of a video on this computer, e.g. C:\\Videos\\clip.mp4")
    src = Path(raw).expanduser()
    if src.is_dir(): raise HTTPException(400, "That path is a folder. Give the full path of a video file.")
    if not src.is_file(): raise HTTPException(404, "file not found on this computer")
    current = config.MEDIA / _name(src.name)
    if current.exists() and src.resolve() == current.resolve() and not r.copy_file:
        return {"name": current.name, "size": current.stat().st_size}
    dst = _media_destination(src.name)
    with tempfile.TemporaryDirectory(dir=config.MEDIA) as tmp:
        staged = Path(tmp) / dst.name
        if r.copy_file:
            shutil.copy2(src, staged)
        else:
            try:
                staged.symlink_to(src.resolve())
            except OSError:
                shutil.copy2(src, staged)   # Windows without symlink privilege
        staged.replace(dst)
    return {"name": dst.name, "size": dst.stat().st_size}


@app.get("/api/files", dependencies=[Depends(auth)])
def files():
    f = lambda d, k: [{"name": p.name, "kind": k, "size": p.stat().st_size, "mtime": p.stat().st_mtime} for p in sorted(d.iterdir()) if p.is_file()]
    return {"media": f(config.MEDIA, "media"), "outputs": f(config.OUT, "outputs"), "workspace": str(config.WORK)}


def _file(kind, name):
    d = {"media": config.MEDIA, "outputs": config.OUT}.get(kind)
    p = (d / Path(name).name) if d else None
    if not p or not p.exists(): raise HTTPException(404, "no such file")
    return p


@app.get("/api/files/{kind}/{name}", dependencies=[Depends(auth)])
def download(kind: str, name: str): return FileResponse(_file(kind, name))


@app.delete("/api/files/{kind}/{name}", dependencies=[Depends(auth)])
def delete(kind: str, name: str): _file(kind, name).unlink(); return {"deleted": name}


class JobReq(BaseModel): type: str; params: dict = {}


NO_VIDEO = "Choose a source file or add one using Add media."
MONTAGE_JOBS = {"gameplay_scan", "montage_preview", "montage_render"}
NEEDS = {"probe": "path", "scenes": "path", "transcribe": "path", "render": "source", "preview": "source",
         **dict.fromkeys(MONTAGE_JOBS, "source")}


def _resolve(params, need=None, top=True):
    if not isinstance(params, dict): raise HTTPException(400, "params must be an object")
    if need and not params.get(need): raise HTTPException(400, NO_VIDEO)
    for k in ("path", "source"):
        v = params.get(k)
        if v is not None and (not isinstance(v, str) or not v.strip()): raise HTTPException(400, NO_VIDEO)
        if isinstance(v, str) and not Path(v).is_absolute(): params[k] = str(config.MEDIA / Path(v).name)
    for b in params.get("broll") or []:
        if not isinstance(b, dict) or not b.get("path") or "start" not in b or "end" not in b:
            raise HTTPException(400, "each B-roll item needs path, start and end")
        if not Path(b["path"]).is_absolute(): b["path"] = str(config.MEDIA / Path(b["path"]).name)
    if isinstance(params.get("defaults"), dict): _resolve(params["defaults"], top=False)
    for c in params.get("clips") or []:
        _resolve(c, top=False)
    return params


def _validate(jtype, params):
    _resolve(params, NEEDS.get(jtype))
    if jtype in MONTAGE_JOBS:
        try:
            montage.validate_job(jtype, params)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
    if jtype in ("render", "preview", "batch"):
        for c in ([params] if jtype != "batch" else [{**(params.get("defaults") or {}), **c} for c in params.get("clips") or []]):
            if not c.get("source"): raise HTTPException(400, NO_VIDEO)
            try:
                start, end = float(c["start"]), float(c["end"])
                if not (math.isfinite(start) and math.isfinite(end) and 0 <= start < end):
                    raise HTTPException(400, "Trim end must be after a non-negative start.")
            except (KeyError, TypeError, ValueError): raise HTTPException(400, "clip needs numeric start and end (seconds)")
            if c.get("format", "portrait") not in ("portrait", "landscape", "square"): raise HTTPException(400, "format must be portrait, landscape or square")
    if jtype == "batch" and not params.get("clips"): raise HTTPException(400, "batch needs at least one clip")
    if jtype == "highlights" and not isinstance(params.get("segments"), list): raise HTTPException(400, "highlights needs a segments list (transcribe or import subtitles first)")
    for k in ({NEEDS[jtype]} if jtype in NEEDS else set()):
        if not Path(params[k]).is_file(): raise HTTPException(404, f"{Path(params[k]).name} is not in the engine media library. Import or upload it first.")
    return params


@app.post("/api/jobs", dependencies=[Depends(auth)])
def new_job(r: JobReq):
    if r.type not in jobs.HANDLERS: raise HTTPException(400, f"unknown job type; have {sorted(jobs.HANDLERS)}")
    return {"id": jobs.submit(r.type, _validate(r.type, r.params))}


@app.get("/api/jobs", dependencies=[Depends(auth)])
def list_jobs():
    return [{k: v for k, v in j.items() if k != "params"} | {"result": None if j["result"] is None else "available"} for j in jobs.list_jobs()]


@app.get("/api/jobs/{jid}", dependencies=[Depends(auth)])
def get_job(jid: str):
    j = jobs.get(jid)
    if not j: raise HTTPException(404, "no such job")
    return j


@app.get("/api/jobs/{jid}/logs", dependencies=[Depends(auth)])
def job_logs(jid: str, after: int = 0): return jobs.logs(jid, after)


@app.post("/api/jobs/{jid}/{action}", dependencies=[Depends(auth)])
def job_action(jid: str, action: str):
    if action not in ("pause", "resume", "cancel", "retry"): raise HTTPException(400, "bad action")
    j, err = jobs.control(jid, action)
    if err: raise HTTPException(409 if j else 404, err)
    return j


class TextReq(BaseModel): text: str


@app.post("/api/transcript/parse", dependencies=[Depends(auth)])
def parse(r: TextReq):
    segs = tp.parse_subs(r.text)
    if not segs: raise HTTPException(400, "no SRT/VTT cues found")
    return {"segments": segs, "note": "Word timings are estimated (evenly split within each cue)."}


@app.post("/api/transcript/export", dependencies=[Depends(auth)])
def export(r: dict):
    try: cues = tp.build_cues([w for s in r["segments"] for w in s["words"]])
    except (KeyError, TypeError): raise HTTPException(400, "body must be {segments:[{words:[{word,start,end}]}]}")
    if not cues: raise HTTPException(400, "no words in transcript to export")
    return {"srt": tp.to_srt(cues), "vtt": tp.to_vtt(cues)}


@app.post("/api/content/generate", dependencies=[Depends(auth)])
def gen(r: dict):
    if r.get("platform") not in content.PLATFORMS: raise HTTPException(400, f"platform must be one of {sorted(content.PLATFORMS)}")
    if r.get("lang", "en") not in content.LANGS: raise HTTPException(400, f"lang must be one of {sorted(content.LANGS)}")
    if r.get("framework", "AIDA") not in content.FRAMEWORKS: raise HTTPException(400, f"framework must be one of {sorted(content.FRAMEWORKS)}")
    try: return content.generate(r)
    except Exception as e: raise HTTPException(503, f"local LLM unavailable: {e}")


_root = Path(__file__).resolve().parent.parent
_worker = _root.parent / "app" / "worker"


@app.get("/")
def ui():
    return Response("AI Command Office Local Engine is running.\nOpen http://127.0.0.1:%d/office for the Office (new tabs), or use your hosted Office and paste the token." % config.PORT, media_type="text/plain")


@lru_cache(maxsize=1)
def _build():
    try:
        import subprocess
        return subprocess.run(["git", "-C", str(_root.parent), "rev-parse", "--short", "HEAD"], capture_output=True, text=True, timeout=3).stdout.strip() or "no-git"
    except Exception: return "no-git"


@app.get("/office")
def office():
    """Office UI served from this engine (same origin: no browser localhost-permission issues). Cloud-only features need the hosted site."""
    try:
        h = (_worker / "office.html").read_text(encoding="utf-8")
        h = h.replace("<!--ENGINE_UI_PANELS-->", (_worker / "engine-ui.html").read_text(encoding="utf-8"))
        h = h.replace("/*ENGINE_UI_SCRIPT*/", (_worker / "engine-ui.js").read_text(encoding="utf-8").replace("</script", "<\\/script"))
    except OSError:
        raise HTTPException(404, "app/worker not found next to local-engine; run the Office from the Workos Git checkout")
    h = h.replace("</body>", "<script>document.title+=' · build %s'</script></body>" % _build(), 1)
    return Response(h, media_type="text/html; charset=utf-8", headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


# ---- Phase 9: publishing (approval-gated) ----
@app.get("/api/publish/accounts", dependencies=[Depends(auth)])
def pub_accounts():
    try: return publisher.accounts()
    except Exception as e: raise HTTPException(503, f"Zernio unavailable: {e}")


@app.get("/api/publish/posts", dependencies=[Depends(auth)])
def pub_list(): return publisher.list_posts()


@app.post("/api/publish/posts", dependencies=[Depends(auth)])
def pub_create(p: dict):
    if not isinstance(p, dict) or not all(isinstance(p.get(k), str) for k in ("platform", "content")):
        raise HTTPException(422, "platform and content are required")
    post, errs = publisher.create(p)
    if errs: raise HTTPException(409 if errs[0].startswith("duplicate") else 422, "; ".join(errs))
    return post


@app.post("/api/publish/posts/{pid}/approve", dependencies=[Depends(auth)])
def pub_approve(pid: str):
    p, err = publisher.approve(pid)
    if err: raise HTTPException(404 if not p else 409, err)
    return p


@app.post("/api/publish/posts/{pid}/cancel", dependencies=[Depends(auth)])
def pub_cancel(pid: str):
    p, err = publisher.cancel(pid)
    if err: raise HTTPException(404 if not p else 409, err)
    return p


@app.post("/api/publish/posts/{pid}/publish", dependencies=[Depends(auth)])
def pub_publish(pid: str, body: dict = None):
    p, err, code = publisher.publish(pid, (body or {}).get("confirm"))
    if err: raise HTTPException(code, err)
    return p


@app.get("/api/publish/posts/{pid}/log", dependencies=[Depends(auth)])
def pub_log(pid: str): return publisher.log(pid)


@app.post("/api/product/extract", dependencies=[Depends(auth)])
def prod_extract(r: dict):
    try: return product.extract((r.get("url") or "").strip())
    except (ValueError, PermissionError, RuntimeError) as e: raise HTTPException(422, str(e))
    except Exception as e: raise HTTPException(502, f"could not fetch page: {e}; enter details manually")
