"""Server tests: real http.server on an ephemeral port, real espeak-ng, real render + ffmpeg. No mocks."""
import json, os, shutil, subprocess, threading, time, urllib.request, urllib.error
import pytest
from engine import server

pytestmark = pytest.mark.skipif(not (shutil.which("espeak-ng") and shutil.which("ffmpeg")), reason="needs espeak-ng + ffmpeg")

def scene(sub, line, assets, cam="push_in"):
    return {"subject": sub, "action": sub, "assets": [{"name": a, "motion": "press"} for a in assets], "camera": cam, "line": line}

TINY = {"title": "tiny", "scenes": [
    scene("Click", "Press the button down.", ["casing", "button plunger", "tip nib"]),
    scene("Spring", "The spring compresses now.", ["spring", "refill rod", "casing"], "pan"),
    scene("Cam", "The cam turns one notch.", ["ratchet gear", "cam gear", "button plunger"], "orbit"),
]}
LONG = {"title": "long", "scenes": [scene(f"S{i}", " ".join(["a spring pushes the refill back inside the barrel"] * 3), ["spring", "casing", "tip nib"]) for i in range(6)]}

class Client:
    def __init__(self, port): self.base = f"http://127.0.0.1:{port}"
    def req(self, method, path, body=None, headers=None, raw=False):
        data = body if isinstance(body, bytes) else (json.dumps(body).encode() if body is not None else None)
        r = urllib.request.Request(self.base + path, data=data, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(r, timeout=30) as resp:
                b = resp.read(); return resp.status, (b if raw else json.loads(b or b"{}")), resp.headers
        except urllib.error.HTTPError as e:
            b = e.read(); return e.code, (b if raw else (json.loads(b) if b else {})), e.headers
    def wait(self, jid, want=("completed", "failed"), timeout=240):
        end = time.time() + timeout
        while time.time() < end:
            s, j, _ = self.req("GET", f"/api/jobs/{jid}")
            if j["status"] in want: return j
            time.sleep(0.3)
        raise AssertionError("timeout waiting for job")

def start(jobs_dir):
    httpd = server.make_server(0, str(jobs_dir))
    t = threading.Thread(target=httpd.serve_forever, daemon=True); t.start()
    return httpd, Client(httpd.server_address[1])

def stop(httpd):
    httpd.shutdown(); httpd.server_close(); httpd.store.shutdown()

@pytest.fixture(scope="module")
def env(tmp_path_factory):
    d = tmp_path_factory.mktemp("jobs")
    httpd, c = start(d)
    yield httpd, c, d
    stop(httpd)

def test_health(env):
    _, c, _ = env
    s, j, _ = c.req("GET", "/api/health")
    assert s == 200 and j == {"ok": True, "speech": True, "ffmpeg": True}

def test_invalid_plan_is_400(env):
    _, c, _ = env
    for body in ({"scenes": []}, {"scenes": [{"line": "words words words words", "assets": []}] * 3}, [1, 2], b"{not json"):
        s, j, _ = c.req("POST", "/api/jobs", body)
        assert s == 400 and j["error_type"] == "invalid_plan", body

def test_unknown_job_and_bad_id_are_404(env):
    _, c, _ = env
    assert c.req("GET", "/api/jobs/" + "0" * 24)[0] == 404
    assert c.req("GET", "/api/jobs/../../etc")[0] == 404
    assert c.req("POST", "/api/jobs/" + "0" * 24 + "/cancel")[0] == 404

def test_cors_localhost_only(env):
    _, c, _ = env
    _, _, h = c.req("GET", "/api/health", headers={"Origin": "http://localhost:3000"})
    assert h["Access-Control-Allow-Origin"] == "http://localhost:3000"
    _, _, h = c.req("GET", "/api/health", headers={"Origin": "https://evil.example"})
    assert h.get("Access-Control-Allow-Origin") is None
    s, j, _ = c.req("POST", "/api/jobs", TINY, headers={"Origin": "https://evil.example"})
    assert s == 403

def test_job_render_duplicate_range_and_alias_dedupe(env):
    _, c, d = env
    s, j, _ = c.req("POST", "/api/jobs", TINY)
    assert s == 202 and len(j["id"]) == 24 and j["existing"] is False
    jid = j["id"]
    # duplicate while queued/running -> same id, flagged existing, never a second render
    s2, j2, _ = c.req("POST", "/api/jobs", TINY)
    assert s2 == 202 and j2["id"] == jid and j2["existing"] is True
    done = c.wait(jid)
    assert done["status"] == "completed", done
    mp4 = d / jid / "video.mp4"; m1 = mp4.stat().st_mtime_ns
    # duplicate after completion, written with alias keys -> same plan hash, no re-render
    alias = {"title": "tiny", "shots": [{"subject": s_["subject"], "action": s_["action"], "layers": s_["assets"],
                                         "camera_move": s_["camera"], "narration": s_["line"]} for s_ in TINY["scenes"]]}
    s3, j3, _ = c.req("POST", "/api/jobs", alias)
    assert j3["id"] == jid and j3["existing"] is True
    assert mp4.stat().st_mtime_ns == m1
    # full file + Range
    s, body, h = c.req("GET", f"/api/jobs/{jid}/file", raw=True)
    assert s == 200 and h["Accept-Ranges"] == "bytes" and body[4:8] == b"ftyp"
    s, part, h = c.req("GET", f"/api/jobs/{jid}/file", headers={"Range": "bytes=0-99"}, raw=True)
    assert s == 206 and part == body[:100] and h["Content-Range"] == f"bytes 0-99/{len(body)}"
    s, tail, _ = c.req("GET", f"/api/jobs/{jid}/file", headers={"Range": "bytes=-50"}, raw=True)
    assert s == 206 and tail == body[-50:]
    assert c.req("GET", f"/api/jobs/{jid}/file", headers={"Range": "bytes=99999999-"}, raw=True)[0] == 416
    p = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", str(mp4)],
                       capture_output=True, text=True).stdout
    assert "h264,1080,1920" in p and "aac" in p

def test_file_before_ready_is_409(env):
    _, c, _ = env
    s, j, _ = c.req("POST", "/api/jobs", {**TINY, "title": "other"})      # different title -> different hash
    s2, e, _ = c.req("GET", f"/api/jobs/{j['id']}/file", raw=True)
    assert s2 in (409, 200)       # 200 only if it somehow finished already
    c.req("POST", f"/api/jobs/{j['id']}/cancel")
    c.wait(j["id"])

def test_cancel_running_job(env):
    _, c, d = env
    s, j, _ = c.req("POST", "/api/jobs", LONG)
    jid = j["id"]
    c.wait(jid, want=("running",), timeout=60)
    time.sleep(1.0)
    s, st, _ = c.req("POST", f"/api/jobs/{jid}/cancel")
    assert s == 200
    final = c.wait(jid, timeout=60)
    assert final["status"] == "failed" and final["error_type"] == "cancelled"
    assert not (d / jid / "video.mp4").exists()
    assert c.req("GET", f"/api/jobs/{jid}/file")[0] == 409

def test_queue_is_bounded(tmp_path):
    httpd, c = start(tmp_path)
    try:
        ids, codes = [], []
        for i in range(8):                       # each plan differs -> distinct jobs; worker holds 1, queue holds 5
            s, j, _ = c.req("POST", "/api/jobs", {**LONG, "title": f"q{i}"})
            codes.append(s); ids.append(j.get("id"))
        assert 429 in codes and codes[0] == 202
        for jid in ids:
            if jid: c.req("POST", f"/api/jobs/{jid}/cancel")
    finally:
        stop(httpd)

def test_restart_reuses_completed_job_and_cached_stages(tmp_path):
    httpd, c = start(tmp_path)
    s, j, _ = c.req("POST", "/api/jobs", TINY); jid = j["id"]
    assert c.wait(jid)["status"] == "completed"
    stop(httpd)
    mp4 = tmp_path / jid / "video.mp4"; m1 = mp4.stat().st_mtime_ns
    wav = tmp_path / jid / "scene0.wav"; w1 = wav.stat().st_mtime_ns
    # restart 1: completed job is recognised from disk, not re-rendered
    httpd, c = start(tmp_path)
    s, st, _ = c.req("GET", f"/api/jobs/{jid}")
    assert st["status"] == "completed"
    s, j2, _ = c.req("POST", "/api/jobs", TINY)
    assert j2["id"] == jid and j2["existing"] is True and mp4.stat().st_mtime_ns == m1
    stop(httpd)
    # restart 2: simulate a crash mid-render (video gone, job marked running) -> resumes and reuses speech stage
    mp4.unlink(); (tmp_path / jid / "video.render.key").unlink()
    meta = json.load(open(tmp_path / jid / "job.json")); meta.update(status="running", stage="render")
    json.dump(meta, open(tmp_path / jid / "job.json", "w"))
    httpd, c = start(tmp_path)
    try:
        assert c.wait(jid)["status"] == "completed"
        assert wav.stat().st_mtime_ns == w1            # scene wav reused, not re-synthesised
        assert mp4.exists()
    finally:
        stop(httpd)
