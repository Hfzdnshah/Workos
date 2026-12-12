"""Local HTTP job API (stdlib only). See API.md.  Run: python -m engine.server"""
import hashlib, json, os, queue, re, shutil, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from . import storyboard, speech, pipeline, render

MAX_BODY = 256 * 1024
QUEUE_MAX = 5
ID_RE = re.compile(r"^[0-9a-f]{24}$")
LOCAL_ORIGIN = re.compile(r"^http://localhost(:\d{1,5})?$")


def plan_id(plan):
    return hashlib.sha1(json.dumps(plan, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:24]


class JobStore:
    """Jobs live in memory and in <jobs_dir>/<id>/job.json; one worker thread renders them."""

    def __init__(self, jobs_dir):
        self.dir = os.path.abspath(jobs_dir)
        os.makedirs(self.dir, exist_ok=True)
        self.lock = threading.RLock()
        self.jobs = {}
        self.q = queue.Queue(maxsize=QUEUE_MAX)
        self.cancel_flags = {}
        self.stop = threading.Event()
        self._recover()
        self.worker = threading.Thread(target=self._work, name="render-worker", daemon=True)
        self.worker.start()

    # ---- persistence
    def _path(self, jid, name="job.json"):
        return os.path.join(self.dir, jid, name)

    def _save(self, job):
        tmp = self._path(job["id"], "job.json.tmp")
        with open(tmp, "w") as f:
            json.dump(job, f)
        os.replace(tmp, self._path(job["id"]))

    def _recover(self):
        for jid in sorted(os.listdir(self.dir)):
            if not ID_RE.match(jid) or not os.path.exists(self._path(jid)):
                continue
            try:
                job = json.load(open(self._path(jid)))
            except (OSError, ValueError):
                continue
            mp4 = self._path(jid, "video.mp4")
            if job.get("status") == "completed" and os.path.exists(mp4):
                self.jobs[jid] = job
            elif job.get("status") in ("queued", "running"):
                # interrupted by a restart: resume, reusing cached stages in the job dir
                job.update(status="queued", stage="queued", error_type=None, message="resumed after restart")
                if self.q.full():
                    job.update(status="failed", error_type="queue_full", message="queue full on restart; resubmit")
                else:
                    self.q.put(jid)
                self.jobs[jid] = job; self._save(job)
            else:
                self.jobs[jid] = job

    # ---- API
    def submit(self, plan):
        jid = plan_id(plan)
        with self.lock:
            job = self.jobs.get(jid)
            if job and job["status"] in ("queued", "running", "completed"):
                return jid, True, None
            if self.q.full():
                return None, False, "queue_full"
            os.makedirs(os.path.dirname(self._path(jid)), exist_ok=True)
            json.dump(plan, open(self._path(jid, "plan.json"), "w"), indent=1)
            job = {"id": jid, "status": "queued", "stage": "queued", "error_type": None, "message": "", "progress": 0.0,
                   "created": time.time()}
            self.jobs[jid] = job
            self.cancel_flags[jid] = threading.Event()
            self._save(job)
            self.q.put_nowait(jid)
            return jid, False, None

    def get(self, jid):
        with self.lock:
            j = self.jobs.get(jid)
            return dict(j) if j else None

    def cancel(self, jid):
        with self.lock:
            j = self.jobs.get(jid)
            if not j:
                return None
            if j["status"] in ("queued", "running"):
                self.cancel_flags.setdefault(jid, threading.Event()).set()
                if j["status"] == "queued":
                    self._set(jid, status="failed", stage="cancelled", error_type="cancelled", message="cancelled by client")
            return dict(self.jobs[jid])

    def file_path(self, jid):
        p = self._path(jid, "video.mp4")
        return p if os.path.exists(p) else None

    # ---- worker
    def _set(self, jid, **kw):
        with self.lock:
            self.jobs[jid].update(kw); self._save(self.jobs[jid])

    def _work(self):
        while not self.stop.is_set():
            try:
                jid = self.q.get(timeout=0.2)
            except queue.Empty:
                continue
            flag = self.cancel_flags.setdefault(jid, threading.Event())
            with self.lock:
                if self.jobs[jid]["status"] != "queued":
                    continue                                         # cancelled while queued
                self._set(jid, status="running", stage="validate", message="")
            try:
                plan = json.load(open(self._path(jid, "plan.json")))
                pipeline.run(plan, os.path.dirname(self._path(jid)), "video",
                             on_stage=lambda s: self._set(jid, stage=s),
                             on_progress=lambda f: self._set(jid, progress=round(f, 3)),
                             cancelled=lambda: flag.is_set() or self.stop.is_set())
                self._set(jid, status="completed", stage="done", progress=1.0, error_type=None, message="")
            except render.Cancelled:
                if flag.is_set():
                    self._set(jid, status="failed", stage="cancelled", error_type="cancelled", message="cancelled by client")
                # else: server shutdown mid-job -> leave it 'running' on disk so a restart resumes it
            except storyboard.InvalidPlan as e:
                self._set(jid, status="failed", error_type="invalid_plan", message=str(e))
            except speech.SpeechUnavailable as e:
                self._set(jid, status="failed", error_type="speech_unavailable", message=str(e))
            except Exception as e:                                   # ffmpeg/subprocess/render failures
                self._set(jid, status="failed", error_type="encode_failed", message=f"{type(e).__name__}: {e}"[:400])

    def shutdown(self):
        self.stop.set()
        self.worker.join(timeout=15)


def allowed_origin(origin):
    if not origin:
        return None
    if LOCAL_ORIGIN.match(origin):
        return origin
    extra = [o.strip() for o in os.environ.get("ENGINE_ALLOW_ORIGIN", "").split(",") if o.strip()]
    return origin if origin in extra else None


class Handler(BaseHTTPRequestHandler):
    server_version = "LocalEngine/1"
    store = None

    def log_message(self, fmt, *args):
        if os.environ.get("ENGINE_LOG"):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # ---- helpers
    def _cors(self):
        o = allowed_origin(self.headers.get("Origin"))
        if o:
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Range")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length")

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _err(self, code, etype, msg):
        self._json(code, {"error_type": etype, "message": msg})

    def _origin_ok(self):
        o = self.headers.get("Origin")
        return o is None or allowed_origin(o) is not None

    def _status(self, job):
        return {k: job.get(k) for k in ("id", "status", "stage", "error_type", "message", "progress")}

    # ---- routes
    def do_OPTIONS(self):
        if not self._origin_ok():
            return self._err(403, "forbidden_origin", "origin not allowed")
        self.send_response(204); self._cors(); self.send_header("Content-Length", "0"); self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0].rstrip("/")
        if path == "/api/health":
            return self._json(200, {"ok": True, "speech": speech.available(), "ffmpeg": shutil.which("ffmpeg") is not None})
        m = re.match(r"^/api/jobs/([^/]+)(/file)?$", path)
        if not m or not ID_RE.match(m.group(1)):
            return self._err(404, "not_found", "no such route or job id")
        job = self.store.get(m.group(1))
        if not job:
            return self._err(404, "not_found", "unknown job")
        if not m.group(2):
            return self._json(200, self._status(job))
        if job["status"] != "completed" or not self.store.file_path(job["id"]):
            return self._err(409, "not_ready", f"job is {job['status']}")
        return self._send_file(self.store.file_path(job["id"]))

    def do_POST(self):
        path = self.path.split("?")[0].rstrip("/")
        if not self._origin_ok():
            return self._err(403, "forbidden_origin", "origin not allowed")
        m = re.match(r"^/api/jobs/([^/]+)/cancel$", path)
        if m:
            if not ID_RE.match(m.group(1)):
                return self._err(404, "not_found", "unknown job")
            job = self.store.cancel(m.group(1))
            return self._json(200, self._status(job)) if job else self._err(404, "not_found", "unknown job")
        if path != "/api/jobs":
            return self._err(404, "not_found", "no such route")
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            n = -1
        if n <= 0 or n > MAX_BODY:
            return self._err(413 if n > MAX_BODY else 400, "invalid_plan", "body missing or larger than 256 KB")
        try:
            raw = json.loads(self.rfile.read(n).decode("utf-8"))
            plan = storyboard.validate(raw)
        except (ValueError, UnicodeDecodeError, TypeError, AttributeError, KeyError) as e:       # JSONDecodeError and InvalidPlan are ValueErrors
            return self._err(400, "invalid_plan", str(e))
        jid, existing, problem = self.store.submit(plan)
        if problem:
            return self._err(429, problem, "render queue is full (max 5); retry later")
        return self._json(202, {"id": jid, "existing": existing})

    def _send_file(self, path):
        size = os.path.getsize(path)
        start, end, code = 0, size - 1, 200
        rng = self.headers.get("Range")
        if rng:
            m = re.match(r"^bytes=(\d*)-(\d*)$", rng.strip())
            if not m or (m.group(1) == "" and m.group(2) == ""):
                code = 416
            else:
                if m.group(1) == "":
                    start = max(0, size - int(m.group(2)))
                else:
                    start = int(m.group(1))
                    if m.group(2):
                        end = min(end, int(m.group(2)))
                code = 206 if start <= end and start < size else 416
        if code == 416:
            self.send_response(416); self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0"); self._cors(); self.end_headers(); return
        self.send_response(code)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        if code == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self._cors()
        self.end_headers()
        with open(path, "rb") as f:
            f.seek(start); left = end - start + 1
            while left > 0:
                chunk = f.read(min(65536, left))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    return
                left -= len(chunk)


def make_server(port=0, jobs_dir="jobs", host="127.0.0.1"):
    store = JobStore(jobs_dir)
    handler = type("BoundHandler", (Handler,), {"store": store})
    httpd = ThreadingHTTPServer((host, port), handler)
    httpd.daemon_threads = True
    httpd.store = store
    return httpd


def main():
    port = int(os.environ.get("ENGINE_PORT", "8766"))
    httpd = make_server(port, os.environ.get("ENGINE_JOBS_DIR", "jobs"))
    print(f"engine listening on http://127.0.0.1:{httpd.server_address[1]}  jobs={httpd.store.dir}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.store.shutdown()


if __name__ == "__main__":
    main()
