"""Word timing derived from the measured audio.

Steps per scene wav: (1) 10 ms RMS energy envelope, (2) speech start/end plus internal pauses from an adaptive
threshold, (3) words get a syllable-ish weight and are spread over the *voiced* time only (pauses excluded).
When the number of punctuation breaks matches the number of measured pauses, each phrase is pinned to its own
voiced segment, so commas land on the real pauses. This is an estimate, not forced alignment."""
import re, wave, contextlib
import numpy as np

FRAME = 0.010

def envelope(path):
    with contextlib.closing(wave.open(path)) as w:
        sr, n = w.getframerate(), w.getnframes()
        raw = np.frombuffer(w.readframes(n), dtype=np.int16).astype(np.float64)
        if w.getnchannels() > 1:
            raw = raw.reshape(-1, w.getnchannels()).mean(axis=1)
    hop = max(1, int(sr * FRAME))
    k = len(raw) // hop
    if k == 0:
        return np.zeros(1), n / sr
    rms = np.sqrt((raw[:k * hop].reshape(k, hop) ** 2).mean(axis=1))
    return rms, n / sr

def speech_segments(path, min_gap=0.09):
    """-> (voiced [(start,end)], total_duration). Pauses shorter than min_gap are merged into speech."""
    rms, total = envelope(path)
    peak = rms.max() if len(rms) else 0
    if peak <= 0:
        return [], total
    thr = max(peak * 10 ** (-32 / 20), 8.0)
    act = rms > thr
    idx = np.flatnonzero(act)
    if len(idx) == 0:
        return [], total
    segs, s, prev = [], idx[0], idx[0]
    for i in idx[1:]:
        if (i - prev - 1) * FRAME >= min_gap:
            segs.append((float(s * FRAME), float((prev + 1) * FRAME))); s = i
        prev = i
    segs.append((float(s * FRAME), float((prev + 1) * FRAME)))
    return segs, total

def syllables(word):
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 1 if re.search(r"\d", word) else 0.5
    n = len(re.findall(r"[aeiouy]+", w))
    if w.endswith("e") and not w.endswith(("le", "ee", "ye")) and n > 1:
        n -= 1
    return max(1, n)

def weight(word):
    return syllables(word) + 0.10 * len(re.sub(r"\W", "", word))

def _spread(words, lo, hi):
    ws = [weight(w) for w in words]; tot = sum(ws) or 1.0; acc = 0.0; out = []
    for w, x in zip(words, ws):
        out.append((w, lo + (hi - lo) * acc / tot, lo + (hi - lo) * (acc + x) / tot)); acc += x
    return out

def word_times(text, path):
    """-> list of (word, t0, t1) seconds relative to the scene wav start."""
    words = text.split()
    segs, total = speech_segments(path)
    if not words:
        return []
    if not segs:
        return _spread(words, 0.0, total)
    # phrase groups split at punctuation-final words (not the last word)
    groups, cur = [], []
    for i, w in enumerate(words):
        cur.append(w)
        if re.search(r"[,;:.!?—-]$", w) and i < len(words) - 1:
            groups.append(cur); cur = []
    groups.append(cur)
    if len(groups) == len(segs) and len(groups) > 1:
        out = []
        for g, (a, b) in zip(groups, segs):
            out += _spread(g, a, b)
        return out
    # fall back: spread across voiced time only, then map voiced-time back to real time
    voiced = sum(b - a for a, b in segs)
    flat = _spread(words, 0.0, voiced)
    def real(v):
        acc = 0.0
        for a, b in segs:
            if v <= acc + (b - a) + 1e-9:
                return a + (v - acc)
            acc += b - a
        return segs[-1][1]
    return [(w, real(a), real(b)) for w, a, b in flat]
