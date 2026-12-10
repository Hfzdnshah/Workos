"""AI Command Office Local Engine. Binds 127.0.0.1 only; every /api route needs the bearer token."""
import re, secrets, shutil
from pathlib import Path
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel
from . import config, content, handlers, hardware, jobs, product, publisher, textproc as tp

VERSION = "0.1.0"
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
def _start(): config.ensure_dirs(); jobs.start_worker(); publisher.init()


@app.get("/health")
def health(): return {"ok": True, "service": "ai-command-office-engine", "version": VERSION}


@app.get("/api/status", dependencies=[Depends(auth)])
def status():
    hw = hardware.hardware(); return {"version": VERSION, "hardware": hw, "recommended": hardware.recommend(hw), "services": hardware.services()}


def _name(n):
    n = re.sub(r"[^\w.\- ]", "_", Path(n).name).strip(" .")
    if not n or Path(n).suffix.lower() not in config.MEDIA_EXT: raise HTTPException(400, "unsupported file type")
    return n


@app.post("/api/files/upload", dependencies=[Depends(auth)])
async def upload(file: UploadFile = File(...)):
    dst = config.MEDIA / _name(file.filename)
    with open(dst, "wb") as f: shutil.copyfileobj(file.file, f, 1 << 20)
    return {"name": dst.name, "size": dst.stat().st_size}


class ImportReq(BaseModel): path: str; copy_file: bool = False


@app.post("/api/files/import", dependencies=[Depends(auth)])
def import_path(r: ImportReq):
    src = Path(r.path).expanduser()
    if not src.is_file(): raise HTTPException(404, "file not found on this computer")
    dst = config.MEDIA / _name(src.name)
    if r.copy_file: shutil.copy2(src, dst)
    else:
        dst.unlink(missing_ok=True)
        try: dst.symlink_to(src.resolve())
        except OSError: shutil.copy2(src, dst)   # Windows without symlink privilege
    return {"name": dst.name, "size": src.stat().st_size}


@app.get("/api/files", dependencies=[Depends(auth)])
def files():
    f = lambda d, k: [{"name": p.name, "kind": k, "size": p.stat().st_size, "mtime": p.stat().st_mtime} for p in sorted(d.iterdir()) if p.is_file() or p.is_symlink()]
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


def _resolve(params):
    for k in ("path", "source"):
        v = params.get(k)
        if isinstance(v, str) and not v.strip():
            raise HTTPException(400, "No video selected. Import one in Media Library, then pick it from the Video dropdown.")
        if isinstance(v, str) and not Path(v).is_absolute(): params[k] = str(config.MEDIA / Path(v).name)
    for b in params.get("broll") or []:
        if not Path(b["path"]).is_absolute(): b["path"] = str(config.MEDIA / Path(b["path"]).name)
    for c in params.get("clips") or []: _resolve(c)
    return params


@app.post("/api/jobs", dependencies=[Depends(auth)])
def new_job(r: JobReq):
    if r.type not in jobs.HANDLERS: raise HTTPException(400, f"unknown job type; have {sorted(jobs.HANDLERS)}")
    return {"id": jobs.submit(r.type, _resolve(r.params))}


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
    cues = tp.build_cues([w for s in r["segments"] for w in s["words"]])
    return {"srt": tp.to_srt(cues), "vtt": tp.to_vtt(cues)}


@app.post("/api/content/generate", dependencies=[Depends(auth)])
def gen(r: dict):
    try: return content.generate(r)
    except Exception as e: raise HTTPException(503, f"local LLM unavailable: {e}")


_root = Path(__file__).resolve().parent.parent
_worker = _root.parent / "app" / "worker"


@app.get("/")
def ui():
    return Response("AI Command Office Local Engine is running.\nOpen http://127.0.0.1:%d/office for the Office (new tabs), or use your hosted Office and paste the token." % config.PORT, media_type="text/plain")


@app.get("/office")
def office():
    """Office UI served from this engine (same origin: no browser localhost-permission issues). Cloud-only features need the hosted site."""
    try:
        h = (_worker / "office.html").read_text(encoding="utf-8")
        h = h.replace("<!--ENGINE_UI_PANELS-->", (_worker / "engine-ui.html").read_text(encoding="utf-8"))
        h = h.replace("/*ENGINE_UI_SCRIPT*/", (_worker / "engine-ui.js").read_text(encoding="utf-8").replace("</script", "<\\/script"))
    except OSError:
        raise HTTPException(404, "app/worker not found next to local-engine; download the whole repository ZIP")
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
    if err: raise HTTPException(409, err)
    return p


@app.post("/api/publish/posts/{pid}/publish", dependencies=[Depends(auth)])
def pub_publish(pid: str, body: dict):
    p, err, code = publisher.publish(pid, body.get("confirm"))
    if err: raise HTTPException(code, err)
    return p


@app.get("/api/publish/posts/{pid}/log", dependencies=[Depends(auth)])
def pub_log(pid: str): return publisher.log(pid)


@app.post("/api/product/extract", dependencies=[Depends(auth)])
def prod_extract(r: dict):
    try: return product.extract(r.get("url", ""))
    except (ValueError, PermissionError, RuntimeError) as e: raise HTTPException(422, str(e))
    except Exception as e: raise HTTPException(502, f"could not fetch page: {e}; enter details manually")
