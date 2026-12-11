"""Publisher gate tests against a LOCAL FAKE Zernio server. No real post is ever sent. Run: python tests/test_publish.py"""
import os, sys, tempfile, threading, json
from http.server import BaseHTTPRequestHandler, HTTPServer
os.environ["ENGINE_HOME"] = tempfile.mkdtemp()
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
hits = []; mode = {"fail": True}


class H(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        hits.append((self.headers.get("Idempotency-Key"), self.headers.get("Authorization"), body))
        code, out = (500, {"error": "boom"}) if mode["fail"] else (201, {"post": {"_id": "z1", "platforms": [{"status": "published", "platformPostUrl": "https://example.test/p"}]}})
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(json.dumps(out).encode())
    def log_message(self, *a): pass


srv = HTTPServer(("127.0.0.1", 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ["ZERNIO_BASE_URL"] = f"http://127.0.0.1:{srv.server_port}"
from engine import config, publisher as P
config.ensure_dirs(); P.init()
ok = True
def check(n, c): global ok; ok &= bool(c); print(("PASS " if c else "FAIL ") + n)

post = {"platform": "threads", "account_id": "acc1", "content": "Hello test #ad"}
p, e = P.create(post); check("create draft", p and p["status"] == "draft")
check("duplicate blocked", P.create(post)[1] and "duplicate" in P.create(post)[1][0])
check("tiktok needs media", "requires a public media_url" in P.create({**post, "platform": "tiktok", "content": "x"})[1][0])
check("too long rejected", "limit" in P.create({**post, "content": "x" * 501})[1][0])
os.environ.pop("ZERNIO_API_KEY", None)
check("publish blocked before approval", P.publish(p["id"], "PUBLISH")[2] == 409)
P.approve(p["id"])
check("publish blocked without typed confirm", P.publish(p["id"], None)[2] == 403)
check("publish blocked without API key (503)", P.publish(p["id"], "PUBLISH")[2] == 503 and not hits)
os.environ["ZERNIO_API_KEY"] = "test-key"
r = P.publish(p["id"], "PUBLISH"); check("failure recorded", r[2] == 502 and P.get(p["id"])["status"] == "failed")
mode["fail"] = False
r = P.publish(p["id"], "PUBLISH"); check("retry succeeds", r[2] == 200 and P.get(p["id"])["status"] == "published")
check("same Idempotency-Key on retry", hits[0][0] == hits[1][0] == p["id"] and hits[1][1] == "Bearer test-key")
check("log has attempts", len(P.log(p["id"])) >= 5)
check("failed posts may be re-created (not duplicate-locked)", P.create({**post, "content": "other"})[0] is not None)
print("ALL PASS" if ok else "FAILURES"); sys.exit(0 if ok else 1)
