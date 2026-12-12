import json, os, subprocess, hashlib, time
from . import storyboard, speech, render, captions

STAGES = ("validate", "speech", "timing", "render", "done")

def _noop(*a, **k): pass

def run(plan_raw, outdir, name="video", on_stage=_noop, on_progress=_noop, cancelled=lambda: False):
    """Stages cached in outdir: plan.json -> scene wavs -> narration.wav -> timings.json -> mp4.
    A rerun on the same outdir reuses every stage whose inputs did not change."""
    os.makedirs(outdir, exist_ok=True)
    on_stage("validate")
    plan = storyboard.validate(plan_raw if isinstance(plan_raw, dict) else storyboard.parse_model_output(plan_raw))
    json.dump(plan, open(f"{outdir}/plan.json", "w"), indent=1)
    pad, durs, wavs = 0.35, [], []
    on_stage("speech")
    for i, sc in enumerate(plan["scenes"]):
        if cancelled(): raise render.Cancelled()
        w = f"{outdir}/scene{i}.wav"
        key = f"{outdir}/scene{i}.key"
        h = hashlib.sha1(sc["line"].encode()).hexdigest()
        if not (os.path.exists(w) and os.path.exists(key) and open(key).read() == h):
            speech.synth(sc["line"], w); open(key, "w").write(h)
        durs.append(speech.duration(w)); wavs.append(w)
    nar = f"{outdir}/narration.wav"
    nkey = f"{outdir}/narration.key"
    nh = hashlib.sha1(("|".join(sc["line"] for sc in plan["scenes"]) + f"|{pad}").encode()).hexdigest()
    if not (os.path.exists(nar) and os.path.exists(nkey) and open(nkey).read() == nh):
        parts = []
        for i, w in enumerate(wavs):
            p = f"{outdir}/p{i}.wav"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", w, "-af", f"apad=pad_dur={pad}", "-ar", "22050", "-ac", "1", p], check=True)
            parts.append(p)
        lst = f"{outdir}/concat.txt"
        open(lst, "w").write("".join(f"file '{os.path.abspath(p)}'\n" for p in parts))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", nar], check=True)
        open(nkey, "w").write(nh)
    on_stage("timing")
    timings = [captions.word_times(sc["line"], w) for sc, w in zip(plan["scenes"], wavs)]
    json.dump([[(a, round(b, 3), round(c, 3)) for a, b, c in t] for t in timings], open(f"{outdir}/timings.json", "w"))
    mp4 = f"{outdir}/{name}.mp4"
    rkey = f"{outdir}/{name}.render.key"
    rh = hashlib.sha1((render.RENDER_VERSION + json.dumps(plan, sort_keys=True) + nh).encode()).hexdigest()
    if os.path.exists(mp4) and os.path.exists(rkey) and open(rkey).read() == rh:
        on_stage("done"); return mp4, durs                       # complete render already cached
    on_stage("render")
    tmp = f"{outdir}/{name}.partial.mp4"
    render.render(plan, durs, nar, tmp, pad, timings=timings, on_progress=on_progress, cancelled=cancelled)
    os.replace(tmp, mp4); open(rkey, "w").write(rh)
    on_stage("done")
    return mp4, durs
