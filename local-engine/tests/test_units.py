import os, sys, tempfile
os.environ["ENGINE_HOME"] = tempfile.mkdtemp(); sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from engine import textproc as tp, media, content, product
ok = True
def check(n, c, x=""): global ok; ok &= bool(c); print(("PASS " if c else "FAIL ") + n, x)
srt = "1\n00:00:01,000 --> 00:00:04,000\nWhy is this <i>broken</i>?\n\n2\n00:00:04,500 --> 00:00:06,000\nBecause you never test."
s = tp.parse_subs(srt); check("srt parse + tag strip", len(s) == 2 and s[0]["text"] == "Why is this broken?" and s[0]["word_timing"] == "estimated")
check("vtt parse", len(tp.parse_subs("WEBVTT\n\n00:01.000 --> 00:02.000\nHi there")) == 1)
check("srt/vtt export", "00:00:01,000 -->" in tp.to_srt([{"start": 1, "end": 2, "text": "x"}]) and "00:00:01.000 -->" in tp.to_vtt([{"start": 1, "end": 2, "text": "x"}]))
keep = media.keep_segments([(2.0, 4.0)], 10.0); check("silence->keep segments", keep == [(0.0, 2.12), (3.88, 10.0)], keep)
check("timeline remap", abs(media.remap(5.0, keep) - (2.12 + 1.12)) < 1e-6)
ks, found = media.smooth_path([(0, .3), (1, .3), (2, .7), (3, None), (4, .7)], 4); check("face path smoothing", found and ks[0][0] == 0 and ks[-1][0] == 4)
check("crop expr clamped", "if(lt(t," in media.crop_expr(ks, 1920, 608))
sc = tp.score_clip(s, 0, 6); check("score labeled as estimate", "Estimated editorial score" in sc["label"] and 0 <= sc["score"] <= 100 and sc["components"])
check("no guarantee wording", "guarantee" not in sc["label"].lower() or "not" in sc["label"].lower())
check("audit flags invented price", content.audit("Only RM 49 today, 4.8 stars", {"name": "x"}) != [])
check("audit allows supplied price", content.audit("Only RM 49 today", {"price": "RM 49"}) == [])
p = content.build_prompt({"platform": "threads", "lang": "ms", "product": {"name": "Kasut", "price": ""}})
check("prompt forbids fabrication, drops empty facts", "never invent prices" in p and '"price"' not in p and "Bahasa Melayu" in p)
check("disclosures in 3 languages", all(k in content.DISCLOSURE for k in ("ms", "en", "id")))
html = '<meta property="og:title" content="Widget"><script type="application/ld+json">{"@type":"Product","offers":{"price":"19.9","priceCurrency":"MYR"}}</script>'
r = product.parse(html); check("product parse only found fields", r["name"] == "Widget" and r["price"] == "MYR 19.9" and "description" not in r)
try: product.extract("http://127.0.0.1/x"); check("blocks localhost", False)
except ValueError: check("blocks localhost", True)
print("ALL PASS" if ok else "FAILURES"); sys.exit(0 if ok else 1)
