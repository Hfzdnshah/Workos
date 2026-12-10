"""End-to-end test against a RUNNING engine: python tests/test_pipeline.py <video> <srt> <token> [base_url]"""
import sys, time
import httpx

video, srt, token = sys.argv[1:4]
base = sys.argv[4] if len(sys.argv) > 4 else "http://127.0.0.1:8765"
c = httpx.Client(base_url=base, headers={"Authorization": f"Bearer {token}"}, timeout=60)
ok = True


def check(name, cond, extra=""):
    global ok; ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name, extra)


def wait(jid, want=("completed", "failed", "cancelled"), tmo=300):
    t0 = time.time(); seen = []
    while time.time() - t0 < tmo:
        j = c.get(f"/api/jobs/{jid}").json()
        if not seen or seen[-1] != (j["status"], int(j["progress"])): seen.append((j["status"], int(j["progress"])))
        if j["status"] in want: return j, seen
        time.sleep(0.3)
    raise TimeoutError(jid)


def run(t, p, **kw): return wait(c.post("/api/jobs", json={"type": t, "params": p}).json()["id"], **kw)


check("health open", httpx.get(base + "/health").json()["ok"])
check("api rejects no token", httpx.get(base + "/api/status").status_code == 401)
check("api rejects bad token", httpx.get(base + "/api/status", headers={"Authorization": "Bearer x"}).status_code == 401)
st = c.get("/api/status").json(); check("status", st["services"]["ffmpeg"]["state"] == "connected", st["recommended"])
check("import file", c.post("/api/files/import", json={"path": video}).status_code == 200)
name = video.split("/")[-1]
j, _ = run("probe", {"path": name}); check("probe", j["status"] == "completed", j["result"])
j, s = run("scenes", {"path": name}); check("scenes", j["status"] == "completed", f"{len(j['result']['scenes'])} scenes; trail {s[:5]}")
segs = c.post("/api/transcript/parse", json={"text": open(srt).read()}).json()["segments"]; check("parse srt", len(segs) == 15)
j, _ = run("highlights", {"segments": segs, "count": 3})
clips = j["result"]["clips"]; check("highlights", j["status"] == "completed" and clips, j["result"]["method"])
for k in clips: print("   clip", round(k["start"]), round(k["end"]), "score", k["score"], k["reasons"])
ck = clips[0]
common = {"source": name, "start": ck["start"], "end": ck["end"], "segments": segs, "format": "portrait", "remove_silence": True, "keywords": ["mistake", "publishing"]}
j, s = run("preview", common); check("preview", j["status"] == "completed", j.get("error") or j["result"]["probe"])
j, s = run("render", common); check("render portrait", j["status"] == "completed", j.get("error") or "")
if j["status"] == "completed":
    r = j["result"]; pr = r["probe"]
    check("output 1080x1920 H.264+AAC", (pr["width"], pr["height"], pr["vcodec"], pr["acodec"]) == (1080, 1920, "h264", "aac"), pr)
    check("progress incremental", len({p for _, p in s}) > 3, s[:8]); print("   notes:", r["notes"], "out:", r["output"])
    check("srt/vtt written", "-->" in open(r["srt"]).read() and open(r["vtt"]).read().startswith("WEBVTT"))
for fmt, wh in (("landscape", (1920, 1080)), ("square", (1080, 1080))):
    j, _ = run("render", {**common, "format": fmt, "captions": False, "reframe": "center"})
    check(f"render {fmt}", j["status"] == "completed" and (j["result"]["probe"]["width"], j["result"]["probe"]["height"]) == wh, j.get("error") or "")
jid = c.post("/api/jobs", json={"type": "render", "params": {**common, "start": 0, "end": 60, "remove_silence": False}}).json()["id"]
time.sleep(1.5); p = c.post(f"/api/jobs/{jid}/pause"); time.sleep(1.5)
a = c.get(f"/api/jobs/{jid}").json(); time.sleep(2); b = c.get(f"/api/jobs/{jid}").json()
check("pause holds progress", p.status_code == 200 and a["status"] == "paused" and a["progress"] == b["progress"], (a["progress"], b["progress"]))
check("resume", c.post(f"/api/jobs/{jid}/resume").json()["status"] == "running")
check("cancel", c.post(f"/api/jobs/{jid}/cancel").status_code == 200 and wait(jid)[0]["status"] == "cancelled")
check("retry", c.post(f"/api/jobs/{jid}/retry").json()["status"] == "queued" and wait(jid)[0]["status"] == "completed")
bad = run("probe", {"path": "nope.mp4"})[0]; check("failure reported honestly", bad["status"] == "failed" and bad["error"], bad["error"])
j, _ = run("transcribe", {"path": name}, tmo=120)
print("INFO transcribe ->", j["status"], (j.get("error") or "")[:160])
print("\nALL PASS" if ok else "\nFAILURES"); sys.exit(0 if ok else 1)
