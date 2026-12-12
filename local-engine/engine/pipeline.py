import json, os, subprocess, hashlib
from . import storyboard, speech, render

def run(plan_raw, outdir, name="video"):
    """Stages cached in outdir: plan.json -> scene wavs -> narration.wav -> mp4. Retry reuses completed stages."""
    os.makedirs(outdir, exist_ok=True)
    plan = storyboard.validate(plan_raw if isinstance(plan_raw, dict) else storyboard.parse_model_output(plan_raw))
    json.dump(plan, open(f"{outdir}/plan.json", "w"), indent=1)
    pad, durs, wavs = 0.35, [], []
    for i, sc in enumerate(plan["scenes"]):
        w = f"{outdir}/scene{i}.wav"
        key = f"{outdir}/scene{i}.key"
        h = hashlib.sha1(sc["line"].encode()).hexdigest()
        if not (os.path.exists(w) and os.path.exists(key) and open(key).read() == h):
            speech.synth(sc["line"], w); open(key, "w").write(h)
        durs.append(speech.duration(w)); wavs.append(w)
    # concat with silence pad matching video scene padding
    lst = f"{outdir}/concat.txt"; parts = []
    for i, w in enumerate(wavs):
        p = f"{outdir}/p{i}.wav"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", w, "-af", f"apad=pad_dur={pad}", "-ar", "22050", "-ac", "1", p], check=True)
        parts.append(p)
    open(lst, "w").write("".join(f"file '{os.path.abspath(p)}'\n" for p in parts))
    nar = f"{outdir}/narration.wav"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", nar], check=True)
    mp4 = f"{outdir}/{name}.mp4"
    render.render(plan, durs, nar, mp4, pad)
    return mp4, durs
