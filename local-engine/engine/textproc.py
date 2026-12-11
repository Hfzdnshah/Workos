"""Transcript parsing, SRT/VTT, ASS word captions, transparent estimated editorial score."""
import re

STOP = set("the a an and or but if so to of in on at for with is are was were be been it this that you i we they he she as by from have has had do does did not no yes can will just very really yang dan atau di ke dari untuk dengan ini itu saya kami kita anda ada tidak tak boleh akan pun lah la je yg dgn nak dah".split())
POWER = set("secret mistake never always stop free new why how best worst biggest truth warning proven easy fast rahsia jangan percuma terbaik kesilapan mudah cepat benar rahasia gratis".split())


def ts(t, sep=","):
    t = max(0, t); h, r = divmod(int(t), 3600); m, s = divmod(r, 60)
    return f"{h:02}:{m:02}:{s:02}{sep}{int(round((t - int(t)) * 1000)):03}".replace("1000", "999")


def parse_time(x):
    x = x.strip().replace(",", ".")
    p = [float(v) for v in x.split(":")]
    while len(p) < 3: p.insert(0, 0.0)
    return p[0] * 3600 + p[1] * 60 + p[2]


def parse_subs(text):
    """SRT/VTT -> segments [{start,end,text,words}]. Word times are ESTIMATED (even split)."""
    segs = []
    for block in re.split(r"\n\s*\n", text.replace("\r", "").strip()):
        lines = [l for l in block.split("\n") if l.strip()]
        for i, l in enumerate(lines):
            m = re.match(r"\s*([\d:.,]+)\s*-->\s*([\d:.,]+)", l)
            if m:
                a, b = parse_time(m.group(1)), parse_time(m.group(2))
                txt = re.sub(r"<[^>]+>", "", " ".join(lines[i + 1:])).strip()
                if txt: segs.append(with_est_words({"start": a, "end": b, "text": txt}))
                break
    return segs


def with_est_words(seg):
    ws = seg["text"].split()
    d = (seg["end"] - seg["start"]) / max(1, len(ws))
    seg["words"] = [{"word": w, "start": seg["start"] + i * d, "end": seg["start"] + (i + 1) * d} for i, w in enumerate(ws)]
    seg["word_timing"] = "estimated"
    return seg


def segments_in(segs, a, b):
    return [s for s in segs if s["end"] > a and s["start"] < b]


def words_in(segs, a, b):
    return [w for s in segs_ for w in s["words"] if w["end"] > a and w["start"] < b] if (segs_ := segments_in(segs, a, b)) else []


def keywords(text, n=6):
    freq = {}
    for w in re.findall(r"[\w']+", text.lower()):
        if len(w) > 3 and w not in STOP and not w.isdigit(): freq[w] = freq.get(w, 0) + 1
    return [w for w, _ in sorted(freq.items(), key=lambda x: -x[1])[:n]]


def build_cues(words, offset=0.0, max_words=7, max_dur=3.0):
    """Group words into subtitle cues; times shifted by -offset."""
    cues, cur = [], []
    for w in words:
        if cur and (len(cur) >= max_words or w["end"] - cur[0]["start"] > max_dur or cur[-1]["word"][-1:] in ".?!"):
            cues.append(cur); cur = []
        cur.append(w)
    if cur: cues.append(cur)
    return [{"start": c[0]["start"] - offset, "end": c[-1]["end"] - offset, "text": " ".join(x["word"] for x in c)} for c in cues]


def to_srt(cues):
    return "".join(f"{i}\n{ts(c['start'])} --> {ts(c['end'])}\n{c['text']}\n\n" for i, c in enumerate(cues, 1))


def to_vtt(cues):
    return "WEBVTT\n\n" + "".join(f"{ts(c['start'], '.')} --> {ts(c['end'], '.')}\n{c['text']}\n\n" for c in cues)


def _ass_t(t):
    t = max(0, t); return f"{int(t // 3600)}:{int(t % 3600 // 60):02}:{t % 60:05.2f}"


def _esc(w): return w.replace("\\", "").replace("{", "(").replace("}", ")")


def to_ass(words, W, H, kws=(), style=None):
    """Word-by-word animated captions: each word gets an event; active word pops + turns accent colour,
    keyword words stay highlighted. Colours are ASS BGR."""
    st = {"font": "Arial", "size": int(H * 0.045), "accent": "&H0000E5FF&", "kw": "&H0040A0FF&", "margin_v": int(H * 0.18), **(style or {})}
    kws = {k.lower() for k in kws}
    out = [f"[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\n\n[V4+ Styles]\n"
           "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n"
           f"Style: Default,{st['font']},{st['size']},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,{max(2, st['size'] // 14)},1,2,40,40,{st['margin_v']},1\n\n"
           "[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n"]
    for chunk in [words[i:i + 4] for i in range(0, len(words), 4)]:
        for j, w in enumerate(chunk):
            end = chunk[j + 1]["start"] if j + 1 < len(chunk) else w["end"]
            parts = []
            for k, x in enumerate(chunk):
                isk = re.sub(r"\W", "", x["word"]).lower() in kws
                if k == j: parts.append(f"{{\\c{st['accent']}\\fscx118\\fscy118\\t(0,120,\\fscx100\\fscy100)}}{_esc(x['word'])}{{\\r}}")
                elif isk: parts.append(f"{{\\c{st['kw']}}}{_esc(x['word'])}{{\\r}}")
                else: parts.append(_esc(x["word"]))
            out.append(f"Dialogue: 0,{_ass_t(w['start'])},{_ass_t(max(end, w['start'] + 0.05))},Default,,0,0,0,,{' '.join(parts)}\n")
    return "".join(out)


def score_clip(segs, a, b, silence_ratio=None):
    """Transparent heuristic. Returns per-component points + reasons. NOT a viral-performance prediction."""
    ss = segments_in(segs, a, b)
    text = " ".join(s["text"] for s in ss).strip()
    dur = max(0.1, b - a); nw = len(text.split())
    first = " ".join(s["text"] for s in ss if s["start"] < a + 4)
    low = first.lower()
    hook, why = 0, []
    if "?" in first: hook += 30; why.append("opens with a question")
    if re.search(r"\d", first): hook += 20; why.append("opens with a number")
    if re.search(r"\b(you|your|kau|anda|awak|kamu)\b", low): hook += 20; why.append("addresses the viewer directly")
    if any(p in low.split() for p in POWER): hook += 20; why.append("uses a strong hook word")
    if re.search(r"\b(but|however|tapi|namun|actually|sebenarnya)\b", low): hook += 10; why.append("contains a contrast/turn")
    hook = min(100, hook)
    wps = nw / dur
    pace = 100 if 2.0 <= wps <= 3.6 else max(0, 100 - abs(wps - 2.8) * 40)
    if pace >= 80: why.append(f"good speaking pace ({wps:.1f} words/s)")
    comp = (50 if ss and re.match(r"^[A-Z\"'0-9]", ss[0]["text"]) else 15) + (50 if text[-1:] in ".?!" else 10)
    if comp >= 90: why.append("starts and ends on sentence boundaries")
    fit = 100 if 15 <= dur <= 60 else (70 if 8 <= dur < 15 or 60 < dur <= 90 else 30)
    dens = 100 if silence_ratio is None else max(0, 100 - silence_ratio * 150)
    comps = {"hook": (hook, .35), "pacing": (pace, .2), "completeness": (comp, .2), "duration_fit": (fit, .15), "speech_density": (dens, .10)}
    total = round(sum(v * w for v, w in comps.values()))
    return {"score": total, "label": "Estimated editorial score (heuristic, 0-100). Not a prediction of views or virality.",
            "components": {k: {"points": round(v), "weight": w} for k, (v, w) in comps.items()},
            "reasons": why or ["no strong hook signals; ranked on pacing/completeness"], "text": text, "start": a, "end": b}


def find_candidates(segs, n=5, min_d=20, max_d=60):
    cands = []
    for i, s in enumerate(segs):
        for e in segs[i:]:
            d = e["end"] - s["start"]
            if d < min_d: continue
            if d > max_d: break
            cands.append(score_clip(segs, s["start"], e["end"]))
            break
    for i, s in enumerate(segs):   # also a longer variant ending near max_d
        best = None
        for e in segs[i:]:
            if e["end"] - s["start"] <= max_d: best = e
        if best and best["end"] - s["start"] >= min_d: cands.append(score_clip(segs, s["start"], best["end"]))
    cands.sort(key=lambda c: -c["score"])
    picked = []
    for c in cands:
        if all(c["end"] <= p["start"] or c["start"] >= p["end"] for p in picked): picked.append(c)
        if len(picked) >= n: break
    return sorted(picked, key=lambda c: -c["score"])
