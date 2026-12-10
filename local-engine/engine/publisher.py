"""Phase 9: publishing calendar + Zernio adapter. Nothing is sent without per-post approval AND a typed PUBLISH confirmation."""
import hashlib, json, os, re, sqlite3, threading, time, uuid
import httpx
from . import config

BASE = os.environ.get("ZERNIO_BASE_URL", "https://zernio.com/api/v1")
KEY = lambda: os.environ.get("ZERNIO_API_KEY", "")
LIMITS = {"threads": 500, "tiktok": 2200, "instagram": 2200, "facebook": 63000, "youtube": 5000}
NEEDS_MEDIA = {"tiktok", "instagram", "youtube"}
_lock = threading.RLock()


def _db():
    c = sqlite3.connect(config.DB_PATH, check_same_thread=False); c.row_factory = sqlite3.Row; return c


def init():
    with _lock, _db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY,platform TEXT,account_id TEXT,content TEXT,media_url TEXT,
            scheduled_for TEXT,timezone TEXT,status TEXT,hash TEXT,zernio_id TEXT,platform_url TEXT,error TEXT,attempts INTEGER DEFAULT 0,
            approved_at REAL,created REAL,updated REAL)""")
        c.execute("CREATE TABLE IF NOT EXISTS publog(id INTEGER PRIMARY KEY AUTOINCREMENT,post_id TEXT,ts REAL,msg TEXT)")


def _log(pid, msg):
    with _lock, _db() as c: c.execute("INSERT INTO publog(post_id,ts,msg) VALUES(?,?,?)", (pid, time.time(), msg[:1500]))


def _h(p): return hashlib.sha256(json.dumps([p["platform"], p.get("account_id"), re.sub(r"\s+", " ", p["content"]).strip().lower(), p.get("media_url") or ""]).encode()).hexdigest()


def validate(p):
    errs = []
    if not isinstance(p.get("content"), str): return ["content required"]
    if p["platform"] not in LIMITS: errs.append(f"platform '{p['platform']}' not supported (have {sorted(LIMITS)})")
    elif len(p["content"]) > LIMITS[p["platform"]]: errs.append(f"content {len(p['content'])} chars > {p['platform']} limit {LIMITS[p['platform']]}")
    if p["platform"] in NEEDS_MEDIA and not p.get("media_url"): errs.append(f"{p['platform']} requires a public media_url (local files are not uploaded by the engine yet)")
    if not p["content"].strip(): errs.append("empty content")
    if not p.get("account_id"): errs.append("account_id required")
    return errs


def create(p):
    errs = validate(p)
    if errs: return None, errs
    h = _h(p)
    with _lock, _db() as c:
        d = c.execute("SELECT id,status FROM posts WHERE hash=? AND status NOT IN ('cancelled','failed')", (h,)).fetchone()
        if d: return None, [f"duplicate of post {d['id']} ({d['status']})"]
        pid = uuid.uuid4().hex
        c.execute("INSERT INTO posts(id,platform,account_id,content,media_url,scheduled_for,timezone,status,hash,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                  (pid, p["platform"], p["account_id"], p["content"], p.get("media_url"), p.get("scheduled_for"), p.get("timezone", "Asia/Kuala_Lumpur"), "draft", h, time.time(), time.time()))
    _log(pid, "created as draft"); return get(pid), []


def get(pid):
    with _lock, _db() as c:
        r = c.execute("SELECT * FROM posts WHERE id=?", (pid,)).fetchone()
    return dict(r) if r else None


def list_posts():
    with _lock, _db() as c: return [dict(r) for r in c.execute("SELECT * FROM posts ORDER BY COALESCE(scheduled_for,'9'),created")]


def log(pid):
    with _lock, _db() as c: return [dict(r) for r in c.execute("SELECT ts,msg FROM publog WHERE post_id=? ORDER BY id", (pid,))]


def _set(pid, **kw):
    kw["updated"] = time.time()
    with _lock, _db() as c: c.execute(f"UPDATE posts SET {','.join(k + '=?' for k in kw)} WHERE id=?", (*kw.values(), pid))


def approve(pid):
    p = get(pid)
    if not p: return None, "not found"
    if p["status"] != "draft": return p, f"only drafts can be approved (is {p['status']})"
    _set(pid, status="approved", approved_at=time.time()); _log(pid, "approved by owner"); return get(pid), None


def cancel(pid):
    p = get(pid)
    if not p or p["status"] in ("published",): return p, "cannot cancel"
    _set(pid, status="cancelled"); _log(pid, "cancelled locally (a Zernio-side scheduled post must be deleted in Zernio)"); return get(pid), None


def publish(pid, confirm):
    """Send an APPROVED post to Zernio (immediately, or as scheduled if scheduled_for is set). Retries reuse the same Idempotency-Key."""
    p = get(pid)
    if not p: return None, "not found", 404
    if confirm != "PUBLISH": return p, 'owner confirmation required: send confirm="PUBLISH"', 403
    if p["status"] not in ("approved", "failed") or (p["status"] == "failed" and not p["approved_at"]): return p, f"post must be approved first (is {p['status']})", 409
    if not KEY(): return p, "ZERNIO_API_KEY not set on this computer; publishing unavailable", 503
    body = {"content": p["content"], "platforms": [{"platform": p["platform"], "accountId": p["account_id"]}]}
    if p["media_url"]: body["mediaItems"] = [{"type": "video" if re.search(r"\.(mp4|mov)(\?|$)", p["media_url"], re.I) else "image", "url": p["media_url"]}]
    if p["scheduled_for"]: body.update(scheduledFor=p["scheduled_for"], timezone=p["timezone"])
    else: body["publishNow"] = True
    _set(pid, attempts=p["attempts"] + 1); _log(pid, f"POST /posts attempt {p['attempts'] + 1}")
    try:
        r = httpx.post(BASE + "/posts", json=body, timeout=60, headers={"Authorization": f"Bearer {KEY()}", "Idempotency-Key": p["id"]})
        if r.status_code in (200, 201, 409):          # 409 = same content already accepted -> treat as success per Zernio docs
            post = (r.json() or {}).get("post", {}) if r.content else {}
            plat = (post.get("platforms") or [{}])[0]
            st = "scheduled" if p["scheduled_for"] else ("published" if plat.get("status") == "published" else "scheduled")
            if plat.get("status") == "failed": raise RuntimeError(plat.get("error") or "platform reported failure")
            _set(pid, status=st, zernio_id=post.get("_id"), platform_url=plat.get("platformPostUrl"), error=None)
            _log(pid, f"accepted by Zernio: HTTP {r.status_code}, status={st}"); return get(pid), None, 200
        raise RuntimeError(f"Zernio HTTP {r.status_code}: {r.text[:300]}")
    except Exception as e:
        _set(pid, status="failed", error=str(e)[:500]); _log(pid, "FAILED " + str(e)[:500]); return get(pid), str(e), 502


def accounts():
    if not KEY(): raise RuntimeError("ZERNIO_API_KEY not set")
    r = httpx.get(BASE + "/accounts", headers={"Authorization": f"Bearer {KEY()}"}, timeout=20); r.raise_for_status(); return r.json()
