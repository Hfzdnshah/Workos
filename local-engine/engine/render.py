"""Frame renderer: layered primitives with parallax, camera moves and motion. Original art, no external assets."""
import math, subprocess
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 24
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

def ease(t): return t * t * (3 - 2 * t)

def font(sz):
    try: return ImageFont.truetype(FONT, sz)
    except OSError: return ImageFont.load_default()

def background(t, hue):
    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(0, H, 8):
        k = y / H
        c = tuple(int(a + (b - a) * k) for a, b in zip((14, 18, 36), hue))
        d.rectangle([0, y, W, y + 8], fill=c)
    # soft moving light
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx = W * (0.3 + 0.4 * (0.5 + 0.5 * math.sin(t * 0.8)))
    gd.ellipse([cx - 420, 300, cx + 420, 1100], fill=(70, 80, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    return Image.blend(img, Image.composite(glow, img, glow.convert("L")), 0.55)

def spring(d, x, y0, y1, r, coils=9, col=(200, 205, 215)):
    pts = []
    for i in range(coils * 8 + 1):
        u = i / (coils * 8)
        pts.append((x + math.sin(u * coils * 2 * math.pi) * r, y0 + (y1 - y0) * u))
    d.line(pts, fill=col, width=9, joint="curve")

def gear(d, cx, cy, r, ang, teeth=12, col=(230, 170, 70)):
    pts = []
    for i in range(teeth * 2):
        a = ang + i * math.pi / teeth
        rr = r if i % 2 == 0 else r * 0.8
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
    d.polygon(pts, fill=col, outline=(120, 80, 20))
    d.ellipse([cx - r * .3, cy - r * .3, cx + r * .3, cy + r * .3], fill=(40, 40, 55))

def draw_asset(d, name, motion, cx, cy, p, t, depth):
    n = name.lower()
    s = 1 + 0.25 * depth
    osc = math.sin(p * math.pi * 2)
    if "spring" in n:
        comp = 0.5 + 0.5 * math.sin(p * math.pi * 2)          # compress / release
        spring(d, cx, cy - 220 * s, cy + (60 - 160 * comp) * s, 55 * s)
    elif "gear" in n or "ratchet" in n or "cam" in n:
        gear(d, cx, cy, 150 * s, t * (1.6 if motion == "spin" else 0.6) * (1 if depth else -1))
    elif "plunger" in n or "rod" in n or "button" in n or "refill" in n:
        off = 130 * ease(0.5 + 0.5 * math.sin(p * math.pi * 2))
        d.rounded_rectangle([cx - 38 * s, cy - 300 * s + off, cx + 38 * s, cy + 120 * s + off], 18, fill=(90, 200, 230), outline=(20, 90, 120), width=4)
    elif "tip" in n or "nib" in n:
        off = 150 * ease(0.5 + 0.5 * math.sin(p * math.pi * 2))
        d.polygon([(cx - 40 * s, cy + off), (cx + 40 * s, cy + off), (cx, cy + 170 * s + off)], fill=(235, 235, 240))
    elif "casing" in n or "barrel" in n or "body" in n:
        d.rounded_rectangle([cx - 140 * s, cy - 420 * s, cx + 140 * s, cy + 420 * s], 60, outline=(150, 160, 190), width=6)
    else:
        r = (70 + 20 * osc) * s
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(160, 120, 230), outline=(255, 255, 255), width=3)

def camera(img, cam, p):
    z = {"push_in": 1 + 0.12 * p, "pull_out": 1.12 - 0.12 * p, "orbit": 1.06, "pan": 1.1}.get(cam, 1.0)
    dx = {"pan": (p - 0.5) * 80, "orbit": math.sin(p * 2 * math.pi) * 30}.get(cam, 0)
    cw, ch = W / z, H / z
    x0, y0 = (W - cw) / 2 - dx, (H - ch) / 2
    return img.transform((W, H), Image.AFFINE, (cw / W, 0, x0, 0, ch / H, y0), Image.BICUBIC)

def caption_at(words, t, dur):
    """Word-timed caption chunk: spread by character weight across measured audio duration."""
    if not words: return ""
    tot = sum(len(w) + 1 for w in words); acc = 0; idx = len(words) - 1
    for i, w in enumerate(words):
        acc += len(w) + 1
        if t <= dur * acc / tot: idx = i; break
    start = (idx // 4) * 4
    return " ".join(words[start:start + 4]), words[idx]

def frame(scene, t, dur, tt, idx, total):
    p = min(1, t / dur)
    img = background(tt, [(50, 40, 90), (20, 70, 90), (80, 40, 60), (30, 60, 50)][idx % 4]).convert("RGB")
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    n = len(scene["assets"])
    for i, a in enumerate(scene["assets"]):
        depth = i % 2
        cx = W / 2 + (i - (n - 1) / 2) * (360 if n > 1 else 0) + (p - 0.5) * 40 * (1 + depth)  # parallax
        cy = H * 0.42
        sh = Image.new("RGBA", (W, H), (0, 0, 0, 0)); sd = ImageDraw.Draw(sh)
        draw_asset(sd, a["name"], a["motion"], cx + 18, cy + 28, p + i * 0.17, tt, depth)
        sh = sh.filter(ImageFilter.GaussianBlur(14)); sh = Image.eval(sh.split()[3], lambda v: v // 3)
        layer.paste((0, 0, 0, 255), (0, 0), sh)
        draw_asset(d, a["name"], a["motion"], cx, cy, p + i * 0.17, tt, depth)
    img.paste(layer, (0, 0), layer)
    img = camera(img, scene["camera"], ease(p))
    d = ImageDraw.Draw(img)
    chunk = caption_at(scene["line"].split(), t, dur)
    if chunk:
        text, cur = chunk
        f = font(66)
        for ln_i, ln in enumerate(wrap(text, f, d)):
            w = d.textlength(ln, font=f)
            d.text(((W - w) / 2, 1350 + ln_i * 84), ln, font=f, fill=(255, 255, 255), stroke_width=6, stroke_fill=(0, 0, 0))
    d.text((60, 90), scene["subject"].upper()[:28], font=font(40), fill=(180, 190, 230))
    d.rectangle([0, 0, W * ((idx + p) / total), 10], fill=(90, 200, 230))
    return img

def wrap(text, f, d, maxw=940):
    out, cur = [], ""
    for w in text.split():
        if d.textlength((cur + " " + w).strip(), font=f) > maxw and cur: out.append(cur); cur = w
        else: cur = (cur + " " + w).strip()
    return out + ([cur] if cur else [])

def render(plan, durations, audio_path, out_path, pad=0.35):
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-i", audio_path, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20",
           "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", out_path]
    pr = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    tt = 0.0
    try:
        for i, (sc, dur) in enumerate(zip(plan["scenes"], durations)):
            for f in range(int((dur + pad) * FPS)):
                pr.stdin.write(frame(sc, f / FPS, dur + pad, tt, i, len(durations)).tobytes()); tt += 1 / FPS
    finally:
        pr.stdin.close(); rc = pr.wait()
    if rc: raise RuntimeError(f"encode failed rc={rc}")
