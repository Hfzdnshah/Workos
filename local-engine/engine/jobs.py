"""Persistent local job queue: progress, pause/resume, cancel, retry, logs."""
import json, re, sqlite3, subprocess, threading, time, traceback, uuid
import psutil
from . import config

_lock = threading.RLock()


class Cancelled(Exception):
    pass


def _db():
    c = sqlite3.connect(config.DB_PATH, check_same_thread=False)
    c.row_factory = sqlite3.Row
    return c


def init():
    config.ensure_dirs()
    with _lock, _db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,type TEXT,params TEXT,status TEXT,
            progress REAL DEFAULT 0,result TEXT,error TEXT,attempts INTEGER DEFAULT 0,created REAL,updated REAL)""")
        c.execute("CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT,job_id TEXT,ts REAL,msg TEXT)")
        c.execute("UPDATE jobs SET status='failed',error='interrupted by engine restart' WHERE status IN ('running','paused')")


def _row(r):
    d = dict(r)
    d["params"], d["result"] = json.loads(d["params"] or "{}"), json.loads(d["result"] or "null")
    return d


def get(jid):
    with _lock, _db() as c:
        r = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
    return _row(r) if r else None


def list_jobs(limit=100):
    with _lock, _db() as c:
        return [_row(r) for r in c.execute("SELECT * FROM jobs ORDER BY created DESC LIMIT ?", (limit,))]


def logs(jid, after=0):
    with _lock, _db() as c:
        return [dict(r) for r in c.execute("SELECT id,ts,msg FROM logs WHERE job_id=? AND id>? ORDER BY id", (jid, after))]


def _set(jid, **kw):
    kw["updated"] = time.time()
    if "result" in kw: kw["result"] = json.dumps(kw["result"])
    with _lock, _db() as c:
        c.execute(f"UPDATE jobs SET {','.join(k+'=?' for k in kw)} WHERE id=?", (*kw.values(), jid))


def submit(jtype, params):
    jid = uuid.uuid4().hex[:12]
    with _lock, _db() as c:
        c.execute("INSERT INTO jobs(id,type,params,status,created,updated) VALUES(?,?,?,?,?,?)",
                  (jid, jtype, json.dumps(params), "queued", time.time(), time.time()))
    _wake.set()
    return jid


class Ctx:
    """Handed to each handler. All long work must go through log/progress/check/ffmpeg."""
    def __init__(self, jid):
        self.id, self.proc = jid, None
        self.progress_range = (0, 1)
        self.cancel = threading.Event()
        self.running = threading.Event(); self.running.set()   # cleared == paused

    def log(self, msg):
        with _lock, _db() as c:
            c.execute("INSERT INTO logs(job_id,ts,msg) VALUES(?,?,?)", (self.id, time.time(), str(msg)[:2000]))

    def progress(self, pct):
        start, scale = self.progress_range
        _set(self.id, progress=round(start + scale * max(0.0, min(100.0, pct)), 1))

    def check(self):
        if self.cancel.is_set(): raise Cancelled()
        self.running.wait()                      # blocks while paused
        if self.cancel.is_set(): raise Cancelled()

    def ffmpeg(self, args, duration=None, base=0.0, span=100.0, cwd=None):
        """Run ffmpeg with real progress from -progress. Maps to base..base+span percent."""
        self.check()
        cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-progress", "pipe:1", "-nostats", *map(str, args)]
        self.log("ffmpeg " + " ".join(map(str, args))[:600])
        self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=cwd)
        err = []
        t = threading.Thread(target=lambda: err.extend(self.proc.stderr.readlines()), daemon=True); t.start()
        for line in self.proc.stdout:
            m = re.match(r"out_time_(?:us|ms)=(\d+)", line)
            if m and duration:
                self.progress(base + span * min(1.0, int(m.group(1)) / 1e6 / duration))
        rc = self.proc.wait(); t.join(2)
        self.proc = None
        if self.cancel.is_set(): raise Cancelled()
        if rc != 0: raise RuntimeError("ffmpeg failed: " + "".join(err)[-800:])
        return "".join(err)

    def pause(self):
        self.running.clear()
        if self.proc:
            try: psutil.Process(self.proc.pid).suspend()
            except psutil.Error: pass

    def resume(self):
        if self.proc:
            try: psutil.Process(self.proc.pid).resume()
            except psutil.Error: pass
        self.running.set()

    def stop(self):
        self.cancel.set()
        if self.proc:
            try:
                psutil.Process(self.proc.pid).resume(); self.proc.kill()
            except psutil.Error: pass
        self.running.set()


HANDLERS = {}
_ctx = {}
_wake = threading.Event()


def handler(name):
    def deco(fn):
        HANDLERS[name] = fn; return fn
    return deco


def _worker():
    while True:
        _wake.wait(1.0); _wake.clear()
        while True:
            with _lock, _db() as c:
                r = c.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created LIMIT 1").fetchone()
            if not r: break
            job = _row(r); jid = job["id"]
            ctx = Ctx(jid); _ctx[jid] = ctx
            _set(jid, status="running", progress=0, error=None, attempts=job["attempts"] + 1)
            ctx.log(f"started {job['type']} (attempt {job['attempts'] + 1})")
            try:
                fn = HANDLERS.get(job["type"])
                if not fn: raise RuntimeError(f"unknown job type {job['type']}")
                res = fn(ctx, job["params"])
                _set(jid, status="completed", progress=100, result=res); ctx.log("completed")
            except Cancelled:
                _set(jid, status="cancelled"); ctx.log("cancelled")
            except Exception as e:
                ctx.log("ERROR " + "".join(traceback.format_exception_only(type(e), e)).strip())
                _set(jid, status="failed", error=str(e)[:1500])
            finally:
                _ctx.pop(jid, None)


def start_worker():
    init()
    threading.Thread(target=_worker, daemon=True, name="job-worker").start()


def control(jid, action):
    job = get(jid)
    if not job: return None, "not found"
    st, ctx = job["status"], _ctx.get(jid)
    if action == "pause" and st == "running" and ctx: ctx.pause(); _set(jid, status="paused"); ctx.log("paused"); return get(jid), None
    if action == "resume" and st == "paused" and ctx: ctx.resume(); _set(jid, status="running"); ctx.log("resumed"); return get(jid), None
    if action == "cancel":
        if st in ("running", "paused") and ctx: ctx.stop(); return get(jid), None
        if st == "queued": _set(jid, status="cancelled"); return get(jid), None
    if action == "retry" and st in ("failed", "cancelled"):
        _set(jid, status="queued", progress=0, error=None); _wake.set(); return get(jid), None
    return job, f"cannot {action} a {st} job"
