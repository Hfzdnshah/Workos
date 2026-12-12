"""Frame renderer. Original procedural art only, no external assets.

Two paths:
  * pen cutaway  - one translucent pen barrel with plunger, ratchet cam, refill, spring and tip assembled inside and
                   driven by one shared click state (used only when the plan's asset names are pen parts).
  * generic      - the older asset-name primitives, kept as the fallback for any other topic.
Both share cached per-scene backgrounds, parallax layers, camera drift and word-highlight captions.
Frames are rendered by a spawn pool and streamed to a single ffmpeg encode."""
import math, os, random, subprocess, collections
import multiprocessing as mp
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

W, H, FPS = 1080, 1920, 24
M = 90                      # parallax margin around cached backgrounds
RENDER_VERSION = "2"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
HUES = [(50, 40, 90), (20, 70, 90), (80, 40, 60), (30, 60, 50)]


class Cancelled(Exception):
    pass


class EncodeFailed(RuntimeError):
    pass


def ease(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


_fonts = {}
def font(sz):
    if sz not in _fonts:
        try:
            _fonts[sz] = ImageFont.truetype(FONT, sz)
        except OSError:
            _fonts[sz] = ImageFont.load_default()
    return _fonts[sz]


# --------------------------------------------------------------------------- cached backgrounds
_cache = {}
def cached(key, fn):
    if key not in _cache:
        _cache[key] = fn()
    return _cache[key]


def make_background(idx):
    w, h = W + 2 * M, H + 2 * M
    top = np.array((12, 16, 34), float); bot = np.array(HUES[idx % 4], float)
    y = np.linspace(0, 1, h)[:, None, None]
    arr = np.broadcast_to(top + (bot - top) * y, (h, w, 3)).copy()
    yy, xx = np.mgrid[0:h, 0:w]
    gx = (xx - w / 2) / (w * 0.42); gy = (yy - 0.40 * h) / (h * 0.30)
    arr += np.exp(-(gx ** 2 + gy ** 2))[..., None] * np.array((38, 66, 104)) * 0.95   # soft light behind the subject
    vig = 1 - 0.38 * (((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2) / 2
    arr *= np.clip(vig, 0.5, 1)[..., None]
    for gxp in range(M % 90, w, 90):                                  # faint blueprint grid (far layer)
        arr[:, gxp:gxp + 2] += 5
    for gyp in range(M % 90, h, 90):
        arr[gyp:gyp + 2, :] += 5
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def make_bokeh(idx):
    rnd = random.Random(idx * 7 + 3)
    mask = Image.new("L", (W + 2 * M, H + 2 * M), 0); d = ImageDraw.Draw(mask)
    for _ in range(11):
        x = rnd.choice([rnd.uniform(0, 190), rnd.uniform(W - 190, W)]) + M
        yv = rnd.uniform(80, H - 80) + M; r = rnd.uniform(22, 70)
        a = rnd.randint(26, 58)
        d.ellipse([x - r, yv - r, x + r, yv + r], fill=a)
        if rnd.random() < 0.4:
            d.ellipse([x - r + 5, yv - r + 5, x + r - 5, yv + r - 5], fill=0)
    mask = mask.filter(ImageFilter.GaussianBlur(7))
    lay = Image.new("RGBA", mask.size, (190, 215, 255, 0)); lay.putalpha(mask)
    return lay


# --------------------------------------------------------------------------- shading helpers
_grads = {}
def gradient_strip(w, base, rim):
    key = (w, base, rim)
    if key not in _grads:
        u = (np.arange(w) + 0.5) / w
        lam = 0.34 + 0.66 * np.exp(-((u - 0.30) / 0.30) ** 2)
        spec = 70 * np.exp(-((u - 0.27) / 0.05) ** 2)
        rm = np.exp(-((u - 0.95) / 0.06) ** 2) * 0.85
        dark = np.where(u < 0.06, 0.78, 1.0)
        col = (np.array(base, float)[None, :] * (lam * dark)[:, None] + spec[:, None]
               + np.array(rim, float)[None, :] * rm[:, None])
        _grads[key] = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)[None, :, :], "RGB")
    return _grads[key]


def cyl(L, ox, oy, S, x0, y0, x1, y1, base, rim=(130, 220, 255), rad=0):
    """Shaded cylinder (vertical) pasted on the supersampled layer L whose origin is (ox,oy) in scene coords."""
    X0, Y0, X1, Y1 = (round((x0 - ox) * S), round((y0 - oy) * S), round((x1 - ox) * S), round((y1 - oy) * S))
    w, h = X1 - X0, Y1 - Y0
    if w < 2 or h < 2:
        return
    img = gradient_strip(w, base, rim).resize((w, h), Image.NEAREST)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], min(rad * S, w // 2, h // 2), fill=255)
    L.paste(img, (X0, Y0), mask)


def vgrad(w, h, top, bot):
    t = np.linspace(0, 1, h)[:, None, None]
    arr = np.array(top, float) + (np.array(bot, float) - np.array(top, float)) * t
    return Image.fromarray(np.broadcast_to(arr, (h, w, len(top))).astype(np.uint8).copy())


# --------------------------------------------------------------------------- pen cutaway geometry
CX = 540
BX0, BX1, BTOP, BCONE, BHOLE = 440, 640, 380, 1060, 1172
RX0, RY0, RW, RH = 230, 190, 620, 1180        # sprite region in frame coordinates
D = 56.0                                       # refill travel in px
PART_Y = {"plunger": 380, "cam": 570, "refill": 760, "spring": 980, "tip": 1150, "shell": 740}
PART_LABEL = {"plunger": "BUTTON PLUNGER", "cam": "RATCHET CAM", "refill": "INK REFILL", "spring": "SPRING",
              "tip": "WRITING TIP", "shell": "BARREL"}
PART_SIDE = {"plunger": "L", "cam": "L", "refill": "R", "spring": "R", "tip": "L", "shell": "R"}
PEN_WORDS = {"plunger": ("plunger", "button", "click"), "cam": ("cam", "ratchet", "gear"),
             "refill": ("refill", "rod", "ink", "cartridge"), "spring": ("spring", "coil"),
             "tip": ("tip", "nib", "point"), "shell": ("casing", "barrel", "body", "shell", "case")}


def part_key(name):
    n = name.lower()
    for k, ws in PEN_WORDS.items():
        if any(w in n for w in ws):
            return k
    return None


def is_pen_plan(plan):
    """Pen cutaway only when asset names clearly name pen parts (>=3 distinct parts across the plan)."""
    keys = set()
    for sc in plan["scenes"]:
        for a in sc["assets"]:
            k = part_key(a["name"])
            if k:
                keys.add(k)
    return len(keys) >= 3 and ("spring" in keys or "cam" in keys or "plunger" in keys)


def barrel_polygon(inset=0):
    pts = [(BX0 + inset, BTOP)]
    pts.append((BX0 + inset, BCONE))
    for i in range(1, 15):
        s = i / 14
        hw = 14 + (100 - 14) * (1 - s) ** 1.7
        pts.append((CX - hw + inset * (1 - s), BCONE + (BHOLE - BCONE) * s))
    for i in range(14, 0, -1):
        s = i / 14
        hw = 14 + (100 - 14) * (1 - s) ** 1.7
        pts.append((CX + hw - inset * (1 - s), BCONE + (BHOLE - BCONE) * s))
    pts.append((BX1 - inset, BCONE)); pts.append((BX1 - inset, BTOP))
    return pts


def build_pen_static():
    SS = 3
    def P(pts):
        return [((x - RX0) * SS, (y - RY0) * SS) for x, y in pts]
    def B(x0, y0, x1, y1):
        return [(x0 - RX0) * SS, (y0 - RY0) * SS, (x1 - RX0) * SS, (y1 - RY0) * SS]
    size = (RW * SS, RH * SS)
    poly = barrel_polygon()

    # drop shadow of the whole silhouette on the backdrop
    sh = Image.new("L", (RW, RH), 0)
    ImageDraw.Draw(sh).polygon([(x - RX0 + 34, y - RY0 + 46) for x, y in poly], fill=150)
    ImageDraw.Draw(sh).rounded_rectangle([BX0 - RX0 + 34, 372 - RY0 + 46, BX1 - RX0 + 34, 430 - RY0 + 46], 18, fill=150)
    sh = sh.filter(ImageFilter.GaussianBlur(24))
    shadow = Image.new("RGBA", (RW, RH), (4, 6, 14, 0)); shadow.putalpha(sh)

    # inner back wall: dark glass with soft side lighting
    back = Image.new("RGBA", size, (0, 0, 0, 0))
    wall = Image.new("L", size, 0); ImageDraw.Draw(wall).polygon(P(poly), fill=255)
    w_px, h_px = size
    u = (np.arange(w_px) / w_px)[None, :, None]; v = (np.arange(h_px) / h_px)[:, None, None]
    xin = np.clip((np.arange(w_px) / SS + RX0 - BX0) / (BX1 - BX0), 0, 1)[None, :, None]
    lum = 0.55 + 0.7 * np.exp(-((xin - 0.5) / 0.42) ** 2)
    col = np.array((20, 30, 56), float) * lum + np.array((6, 10, 22)) * (1 - lum) + 0 * v
    col = np.broadcast_to(col, (h_px, w_px, 3))
    wall_img = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8), "RGB")
    back.paste(wall_img, (0, 0), wall.point(lambda a: int(a * 0.88)))
    bd = ImageDraw.Draw(back)
    for xr in (BX0 + 16, BX1 - 16):                                   # inner liner rails
        bd.line(P([(xr, 430), (xr, 1050)]), fill=(70, 95, 140, 120), width=2 * SS)
    # fixed ratchet sleeve with static sawtooth below the cam travel
    for side in (-1, 1):
        x_in, x_out = CX + side * 16, CX + side * 56
        xs = sorted((x_in, x_out))
        bd.rounded_rectangle(B(xs[0], 686, xs[1], 706), 3 * SS, fill=(120, 130, 150, 255))
        n = 4
        for k in range(n):
            xa = xs[0] + (xs[1] - xs[0]) * k / n; xb = xs[0] + (xs[1] - xs[0]) * (k + 1) / n
            bd.polygon(P([(xa, 686), (xb, 686), (xb, 668)]), fill=(170, 180, 200, 255))
    bd.line(P([(CX - 62, 470), (CX - 62, 706)]), fill=(90, 115, 160, 150), width=2 * SS)   # sleeve walls
    bd.line(P([(CX + 62, 470), (CX + 62, 706)]), fill=(90, 115, 160, 150), width=2 * SS)
    for side in (-1, 1):                                              # shoulder the spring rests on
        xs = sorted((CX + side * 17, BX0 + 8 if side < 0 else BX1 - 8))
        bd.rounded_rectangle(B(xs[0], 1058, xs[1], 1080), 4 * SS, fill=(140, 148, 165, 255))
        bd.line(P([(xs[0], 1060), (xs[1], 1060)]), fill=(210, 220, 235, 255), width=2 * SS)
    back = back.resize((RW, RH), Image.LANCZOS)

    # translucent glass front, rim lights, thickness edge, gloss, cap and nozzle
    front = Image.new("RGBA", size, (0, 0, 0, 0))
    glass = Image.new("L", size, 0); ImageDraw.Draw(glass).polygon(P(poly), fill=255)
    tint = Image.new("RGBA", size, (170, 215, 255, 0)); tint.putalpha(glass.point(lambda a: int(a * 0.11)))
    front = Image.alpha_composite(front, tint)
    fd = ImageDraw.Draw(front)
    fd.line(P(poly + [poly[0]]), fill=(185, 220, 255, 215), width=4 * SS, joint="curve")
    fd.line(P(barrel_polygon(9) ), fill=(150, 195, 240, 85), width=2 * SS, joint="curve")   # wall thickness
    rim = Image.new("RGBA", size, (0, 0, 0, 0)); rd = ImageDraw.Draw(rim)
    for k in range(18):                                                # warm key rim, left
        a = int(190 * (1 - k / 18) ** 1.8)
        rd.line(P([(BX0 + 3 + k * 0.9, 430), (BX0 + 3 + k * 0.9, 1040)]), fill=(255, 236, 208, a), width=SS)
    for k in range(16):                                                # cool rim, right
        a = int(170 * (1 - k / 16) ** 1.8)
        rd.line(P([(BX1 - 3 - k * 0.9, 430), (BX1 - 3 - k * 0.9, 1040)]), fill=(90, 215, 255, a), width=SS)
    rim.putalpha(ImageChops.multiply(rim.split()[3], glass))
    front = Image.alpha_composite(front, rim)
    fd = ImageDraw.Draw(front)
    fd.polygon(P([(BX0 + 34, 470), (BX0 + 50, 470), (BX0 + 74, 930), (BX0 + 58, 930)]), fill=(255, 255, 255, 52))   # gloss
    fd.polygon(P([(BX0 + 82, 520), (BX0 + 90, 520), (BX0 + 98, 700), (BX0 + 90, 700)]), fill=(255, 255, 255, 34))
    fd.line(P([(CX - 90, 1090), (CX - 36, 1150)]), fill=(255, 255, 255, 90), width=3 * SS)
    # opaque cap with bezel around the plunger head
    cap = Image.new("RGBA", size, (0, 0, 0, 0))
    cyl(cap, RX0, RY0, SS, BX0 - 6, 372, BX1 + 6, 426, (150, 160, 180), rim=(150, 225, 255), rad=14)
    cyl(cap, RX0, RY0, SS, BX0 - 6, 426, BX1 + 6, 446, (50, 150, 185), rim=(150, 235, 255), rad=8)
    cd = ImageDraw.Draw(cap)
    cd.ellipse(B(CX - 62, 366, CX + 62, 386), fill=(20, 26, 40, 255))
    front = Image.alpha_composite(front, cap)
    fd = ImageDraw.Draw(front)
    for side in (-1, 1):                                               # nozzle ring around the tip hole
        xs = sorted((CX + side * 13, CX + side * 30))
        fd.polygon(P([(xs[0], 1150), (xs[1], 1156), (xs[1], 1176), (xs[0], 1180)]), fill=(150, 158, 175, 255))
        fd.line(P([(xs[0], 1152), (xs[0], 1178)]), fill=(225, 232, 245, 255), width=2 * SS)
    front = front.resize((RW, RH), Image.LANCZOS)

    inner = Image.new("L", (RW, RH), 0)                                # clip for internal shadows
    ImageDraw.Draw(inner).polygon([(x - RX0, y - RY0) for x, y in barrel_polygon(6)], fill=255)
    return {"shadow": shadow, "back": back, "front": front, "inner": inner}


def pen_state(c):
    """Shared click state for cycle position c in [0,1]: plunger, refill (fractions of D) and cam notches."""
    def interp(keys, c):
        for (c0, a0), (c1, a1) in zip(keys, keys[1:]):
            if c <= c1:
                return lerp(a0, a1, ease((c - c0) / max(1e-9, c1 - c0)))
        return keys[-1][1]
    c = min(1.0, max(0.0, c))
    plunger = interp([(0, 0), (.10, 0), (.28, 1), (.42, .30), (.60, .30), (.72, 1), (.88, .05), (1, 0)], c)
    refill = interp([(0, 0), (.10, 0), (.28, 1), (.42, .85), (.60, .85), (.72, 1), (.88, 0), (1, 0)], c)
    rot = interp([(0, 0), (.20, 0), (.31, 1), (.62, 1), (.74, 2), (1, 2)], c)
    return plunger, refill, rot


def draw_spring(d, ox, oy, S, cx, ytop, ybot, R, coils, front):
    steps = coils * 14
    prev = None
    for k in range(steps + 1):
        th = k / steps * coils * 2 * math.pi
        pt = ((cx + R * math.sin(th) - ox) * S, (ytop + (ybot - ytop) * k / steps - oy) * S, math.cos(th), math.sin(th))
        if prev is not None and ((prev[2] + pt[2]) / 2 > 0) == front:
            lit = 0.5 + 0.5 * (-(prev[3] + pt[3]) / 2)
            if front:
                col = tuple(int(a + (b - a) * lit) for a, b in zip((165, 172, 188), (240, 244, 252)))
            else:
                col = tuple(int(a + (b - a) * lit) for a, b in zip((52, 60, 78), (95, 105, 128)))
            wd = int(7.5 * S)
            d.line([prev[:2], pt[:2]], fill=col, width=wd)
            d.ellipse([pt[0] - wd / 2, pt[1] - wd / 2, pt[0] + wd / 2, pt[1] + wd / 2], fill=col)
            if front:
                d.line([(prev[0] - 2 * S, prev[1] - 2 * S), (pt[0] - 2 * S, pt[1] - 2 * S)], fill=(255, 255, 255), width=S)
        prev = pt


def draw_pen_dynamic(c):
    """Moving internals at 2x on a region-sized layer; returns RGBA at 1x."""
    S = 2
    p, r, rot = pen_state(c)
    pd, rd_ = p * D, r * D
    L = Image.new("RGBA", (RW * S, RH * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(L)
    def B(x0, y0, x1, y1):
        return [(x0 - RX0) * S, (y0 - RY0) * S, (x1 - RX0) * S, (y1 - RY0) * S]
    collar_y = 880 + rd_
    spring_top, spring_bot = collar_y + 8, 1058
    comp = 1 - (spring_bot - spring_top) / (1058 - 888)
    draw_spring(d, RX0, RY0, S, CX, spring_top, spring_bot, 36, 8, front=False)
    # ink refill tube + metal tip + collar
    cyl(L, RX0, RY0, S, CX - 12, 604 + rd_, CX + 12, 1086 + rd_, (60, 110, 230), rim=(150, 200, 255), rad=6)
    cyl(L, RX0, RY0, S, CX - 12, 604 + rd_, CX + 12, 648 + rd_, (150, 155, 170), rim=(200, 235, 255), rad=4)
    tip_y0 = 1086 + rd_
    for k in range(10):                                                 # tapered metal nib, built from slices
        t0, t1 = k / 10, (k + 1) / 10
        hw = 12 * (1 - t0) ** 0.9 + 2.5
        cyl(L, RX0, RY0, S, CX - hw, tip_y0 + 74 * t0, CX + hw, tip_y0 + 74 * t1 + 1, (205, 210, 222), rim=(190, 235, 255))
    d.ellipse(B(CX - 3, tip_y0 + 70, CX + 3, tip_y0 + 78), fill=(60, 66, 80, 255))
    cyl(L, RX0, RY0, S, CX - 30, collar_y - 2, CX + 30, collar_y + 10, (120, 128, 145), rim=(190, 235, 255), rad=4)
    draw_spring(d, RX0, RY0, S, CX, spring_top, spring_bot, 36, 8, front=True)
    # plunger shaft, cam, head
    cyl(L, RX0, RY0, S, CX - 17, 330 + pd, CX + 17, 528 + rd_, (175, 182, 196), rim=(190, 235, 255), rad=3)
    cam_y0, cam_y1 = 500 + rd_, 604 + rd_
    cyl(L, RX0, RY0, S, CX - 46, cam_y0, CX + 46, cam_y1, (205, 150, 52), rim=(255, 225, 150), rad=7)
    cyl(L, RX0, RY0, S, CX - 46, cam_y0, CX + 46, cam_y0 + 12, (150, 108, 36), rim=(255, 215, 130), rad=5)
    teeth = 6
    for k in range(teeth):
        th = rot * math.pi / 3 + k * 2 * math.pi / teeth
        cs = math.cos(th)
        if cs <= 0.08:
            continue
        xk = CX + 46 * math.sin(th); wk = 9 * cs + 2
        shade = int(70 + 70 * cs)
        d.polygon([((xk - wk - RX0) * S, (cam_y0 + 14 - RY0) * S), ((xk + wk - RX0) * S, (cam_y0 + 14 - RY0) * S),
                   ((xk + wk - RX0) * S, (cam_y1 - 10 - RY0) * S), ((xk - wk - RX0) * S, (cam_y1 - 10 - RY0) * S)],
                  fill=(shade + 40, shade, 20, 255))
        d.polygon([((xk - wk - RX0) * S, (cam_y1 - 10 - RY0) * S), ((xk + wk - RX0) * S, (cam_y1 - 10 - RY0) * S),
                   ((xk - RX0) * S, (cam_y1 + 8 - RY0) * S)], fill=(235, 190, 90, 255))     # engaging tooth
    cyl(L, RX0, RY0, S, CX - 50, 310 + pd, CX + 50, 374 + pd, (70, 195, 230), rim=(190, 245, 255), rad=16)
    d.line(B(CX - 30, 320 + pd, CX - 30, 362 + pd), fill=(220, 250, 255, 170), width=2 * S)
    img = L.resize((RW, RH), Image.LANCZOS)
    return img, dict(p=p, r=r, rot=rot, pd=pd, rd=rd_, comp=comp)


def part_box(key, st):
    pd, rd_ = st["pd"], st["rd"]
    return {"plunger": (CX - 56, 306 + pd, CX + 56, 378 + pd), "cam": (CX - 52, 496 + rd_, CX + 52, 616 + rd_),
            "refill": (CX - 18, 640 + rd_, CX + 18, 872 + rd_), "spring": (CX - 44, 884 + rd_, CX + 44, 1062),
            "tip": (CX - 22, 1090 + rd_, CX + 22, 1168 + rd_), "shell": (BX0 - 8, BTOP - 10, BX1 + 8, BHOLE + 6)}[key]



# --------------------------------------------------------------------------- camera
def camera_affine(img, z, fx, fy, ox, oy, theta=0.0):
    ct, st_ = math.cos(theta) / z, math.sin(theta) / z
    a, b, d_, e = ct, -st_, st_, ct
    c = fx - (a * ox + b * oy); f = fy - (d_ * ox + e * oy)
    return img.transform((W, H), Image.AFFINE, (a, b, c, d_, e, f), Image.BICUBIC)


def camera_params(cam, p, focus_y, kick, tt):
    base = {"push_in": 1.06 + 0.09 * ease(p), "pull_out": 1.16 - 0.09 * ease(p), "orbit": 1.09, "pan": 1.1,
            "static": 1.06}.get(cam, 1.06)
    z = base + kick
    k = ease(min(1.0, p * 2.2))
    fx = 540 + {"pan": (p - 0.5) * 70, "orbit": math.sin(p * 2 * math.pi) * 26}.get(cam, 0) + math.sin(tt * 0.31) * 9
    fy = lerp(760, focus_y, k * 0.6) + math.sin(tt * 0.23 + 1) * 8
    theta = (math.sin(p * 2 * math.pi) * 0.022 if cam == "orbit" else 0) + math.sin(tt * 0.37) * 0.006
    ox, oy = 540, 740
    fy = min(max(fy, oy / z + 4), H - (H - oy) / z - 4)
    return z, fx, fy, ox, oy, theta


# --------------------------------------------------------------------------- captions
def caption_pages(words, maxn=6):
    pages, cur = [], []
    for i, w in enumerate(words):
        cur.append(i)
        if len(cur) >= maxn or w[-1:] in ",;:.!?":
            pages.append(cur); cur = []
    if cur:
        pages.append(cur)
    return pages


_meas = ImageDraw.Draw(Image.new("L", (4, 4)))
def draw_caption(img, words, timed, t):
    """Word-highlight caption. timed = [(word,t0,t1)] from measured audio; current word is gold."""
    if not words:
        return
    cur = -1
    for i, (_, a, b) in enumerate(timed):
        if t >= a:
            cur = i
    pages = caption_pages(words)
    page = next((pg for pg in pages if cur in pg), pages[0] if cur < 0 else pages[-1])
    f = font(64); d = ImageDraw.Draw(img)
    lines, line, wd = [], [], 0
    for i in page:
        w = _meas.textlength(words[i] + " ", font=f)
        if wd + w > 900 and line:
            lines.append(line); line, wd = [], 0
        line.append(i); wd += w
    lines.append(line)
    th = len(lines) * 86 + 30; y0 = 1370
    box = (60, y0 - 16, W - 60, y0 - 16 + th)
    region = img.crop(box)
    shade = Image.blend(region, Image.new("RGB", region.size, (6, 8, 18)), 0.58)
    mk = Image.new("L", region.size, 0)
    ImageDraw.Draw(mk).rounded_rectangle([0, 0, region.size[0] - 1, region.size[1] - 1], 30, fill=255)
    img.paste(shade, box[:2], mk)
    d = ImageDraw.Draw(img)
    for li, ln in enumerate(lines):
        tw = sum(_meas.textlength(words[i] + " ", font=f) for i in ln) - _meas.textlength(" ", font=f)
        x = (W - tw) / 2
        for i in ln:
            col = (255, 214, 64) if i == cur else ((255, 255, 255) if i < cur else (178, 186, 205))
            d.text((x, y0 + li * 86), words[i], font=f, fill=col, stroke_width=5, stroke_fill=(0, 0, 0))
            x += _meas.textlength(words[i] + " ", font=f)


def draw_hud(img, scene, idx, total, p):
    d = ImageDraw.Draw(img)
    d.text((60, 90), scene["subject"].upper()[:28], font=font(40), fill=(190, 200, 235), stroke_width=3, stroke_fill=(0, 0, 0))
    d.rectangle([0, 0, W * ((idx + p) / total), 10], fill=(90, 200, 230))


# --------------------------------------------------------------------------- scene composition
def scene_cycle(scene, idx, p):
    txt = (scene["subject"] + " " + scene["action"] + " " + scene["line"]).lower()
    c0 = 0.45 if any(k in txt for k in ("again", "retract", "slides home")) else 0.0
    return c0 + (1 - c0) * p


def frame_pen(scene, t, dur, tt, idx, total, timed, words):
    p = min(1.0, t / dur)
    pen = cached("pen", build_pen_static)
    bg = cached(("bg", idx), lambda: make_background(idx)); bok = cached(("bok", idx), lambda: make_bokeh(idx))
    dx, dy = math.sin(tt * 0.55) * 16, math.sin(tt * 0.43 + 1.0) * 11
    frame = bg.crop((M - round(dx * 0.3), M - round(dy * 0.3), M - round(dx * 0.3) + W, M - round(dy * 0.3) + H))
    bob = math.sin(tt * 1.3) * 5
    px, py = round(RX0 + dx), round(RY0 + dy + bob)
    c = scene_cycle(scene, idx, p)
    dyn, st = draw_pen_dynamic(c)
    frame.paste(pen["shadow"], (px + 6, py + 10), pen["shadow"])
    frame.paste(pen["back"], (px, py), pen["back"])
    a = ImageChops.multiply(dyn.split()[3], pen["inner"])             # internal drop shadow on the back wall
    a = ImageChops.offset(a, 12, 15).filter(ImageFilter.GaussianBlur(6)).point(lambda v: int(v * 0.55))
    sh = Image.new("RGBA", a.size, (2, 4, 10, 0)); sh.putalpha(a)
    frame.paste(sh, (px, py), sh)
    frame.paste(dyn, (px, py), dyn)
    frame.paste(pen["front"], (px, py), pen["front"])
    frame.paste(bok, (-M - round(dx * 1.7), -M - round(dy * 1.7)), bok)
    # labels sit in scene coordinates -> shift by pen offset
    keys = []
    for a_ in scene["assets"]:
        k = part_key(a_["name"])
        if k and k not in keys:
            keys.append(k)
    draw_labels_on(frame, keys, st, tt, px - RX0, py - RY0)
    ys = [PART_Y[k] for k in keys if k != "shell"] or [PART_Y["shell"]]
    focus_y = sum(ys) / len(ys) + (py - RY0)
    kick = 0.012 * max(0.0, 1 - abs(c - 0.28) / 0.05) + 0.012 * max(0.0, 1 - abs(c - 0.72) / 0.05)
    z, fx, fy, ox, oy, th = camera_params(scene["camera"], p, focus_y, kick, tt)
    img = camera_affine(frame, z, fx + (px - RX0), fy, ox, oy, th)
    draw_caption(img, words, timed, t)
    draw_hud(img, scene, idx, total, p)
    return img


def draw_labels_on(frame, keys, st, tt, offx, offy):
    layer = frame
    def sh_box(key, s=st):
        x0, y0, x1, y1 = part_box(key, s)
        return (x0 + offx, y0 + offy, x1 + offx, y1 + offy)
    d = ImageDraw.Draw(layer, "RGBA")
    pulse = 0.55 + 0.45 * math.sin(tt * 4)
    f = font(30)
    for key in keys:
        x0, y0, x1, y1 = sh_box(key)
        gold = (255, 214, 64)
        if key != "shell":
            d.rounded_rectangle([x0, y0, x1, y1], 10, outline=gold + (int(150 + 100 * pulse),), width=3)
        label = PART_LABEL[key]; tw = d.textlength(label, font=f); ymid = (y0 + y1) / 2
        if key == "shell":
            ymid = 700 + offy
        if PART_SIDE[key] == "L":
            lx = 392 + offx - tw; ex, tx = (x0 if key != "shell" else BX0 + offx), 398 + offx
        else:
            lx = 688 + offx; ex, tx = (x1 if key != "shell" else BX1 + offx), 682 + offx
        d.line([(ex, ymid), (tx, ymid)], fill=gold + (190,), width=2)
        d.rounded_rectangle([lx - 12, ymid - 24, lx + tw + 12, ymid + 24], 14, fill=(8, 12, 26, 190), outline=gold + (140,))
        d.text((lx, ymid - 17), label, font=f, fill=(255, 236, 170, 255))


# --------------------------------------------------------------------------- generic fallback
def spring_shape(d, x, y0, y1, r, coils=9, col=(200, 205, 215)):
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
        comp = 0.5 + 0.5 * math.sin(p * math.pi * 2)
        spring_shape(d, cx, cy - 220 * s, cy + (60 - 160 * comp) * s, 55 * s)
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


def frame_generic(scene, t, dur, tt, idx, total, timed, words):
    p = min(1.0, t / dur)
    bg = cached(("bg", idx), lambda: make_background(idx)); bok = cached(("bok", idx), lambda: make_bokeh(idx))
    dx, dy = math.sin(tt * 0.55) * 16, math.sin(tt * 0.43 + 1.0) * 11
    img = bg.crop((M - round(dx * 0.3), M - round(dy * 0.3), M - round(dx * 0.3) + W, M - round(dy * 0.3) + H))
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
    sl = Image.new("RGBA", (W, H), (0, 0, 0, 0)); sd = ImageDraw.Draw(sl)
    n = len(scene["assets"])
    for i, a in enumerate(scene["assets"]):
        depth = i % 2
        cx = W / 2 + (i - (n - 1) / 2) * (360 if n > 1 else 0) + (p - 0.5) * 40 * (1 + depth) + dx * (0.8 + 0.4 * depth)
        cy = H * 0.42 + dy
        draw_asset(sd, a["name"], a["motion"], cx + 18, cy + 28, p + i * 0.17, tt, depth)
        draw_asset(d, a["name"], a["motion"], cx, cy, p + i * 0.17, tt, depth)
    al = sl.split()[3].resize((W // 4, H // 4), Image.BOX).filter(ImageFilter.GaussianBlur(4)).resize((W, H), Image.BILINEAR)
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0)); shadow.putalpha(al.point(lambda v: v // 2))
    img.paste(shadow, (0, 0), shadow)
    img.paste(layer, (0, 0), layer)
    img.paste(bok, (-M - round(dx * 1.7), -M - round(dy * 1.7)), bok)
    z, fx, fy, ox, oy, th = camera_params(scene["camera"], p, H * 0.42, 0, tt)
    img = camera_affine(img, z, fx, fy, ox, H * 0.42, th)
    draw_caption(img, words, timed, t)
    draw_hud(img, scene, idx, total, p)
    return img


# --------------------------------------------------------------------------- rendering driver
_CTX = {}
def _init(plan, timings, pen):
    _CTX.update(plan=plan, timings=timings, pen=pen)
    if pen:
        cached("pen", build_pen_static)


def _render_spec(spec):
    idx, t, dur, tt = spec
    sc = _CTX["plan"]["scenes"][idx]
    tm = _CTX["timings"][idx] if _CTX["timings"] else []
    words = sc["line"].split()
    if len(tm) != len(words):                       # no/odd timing -> proportional so captions never vanish
        tot = sum(len(w) + 1 for w in words); acc = 0.0; tm = []
        for w in words:
            tm.append((w, dur * 0.9 * acc / tot, dur * 0.9 * (acc + len(w) + 1) / tot)); acc += len(w) + 1
    fn = frame_pen if _CTX["pen"] else frame_generic
    return fn(sc, t, dur, tt, idx, len(_CTX["plan"]["scenes"]), tm, words).tobytes()


def build_specs(plan, durations, pad):
    specs, tt = [], 0.0
    for i, dur in enumerate(durations):
        total = dur + pad
        for f in range(int(total * FPS)):
            specs.append((i, f / FPS, total, tt)); tt += 1 / FPS
    return specs


def render(plan, durations, audio_path, out_path, pad=0.35, timings=None, on_progress=None, cancelled=None, workers=None):
    pen = is_pen_plan(plan)
    specs = build_specs(plan, durations, pad)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-i", audio_path, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "20",
           "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", out_path]
    workers = workers or max(1, (os.cpu_count() or 2) - 1)
    ctx = mp.get_context("spawn")
    ff = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    pool = ctx.Pool(workers, initializer=_init, initargs=(plan, timings, pen))
    pending = collections.deque(); nxt = done = 0; ok = False
    try:
        while done < len(specs):
            if cancelled and cancelled():
                raise Cancelled()
            while nxt < len(specs) and len(pending) < workers * 3:
                pending.append(pool.apply_async(_render_spec, (specs[nxt],))); nxt += 1
            try:
                data = pending[0].get(timeout=1.0)
            except mp.TimeoutError:
                continue
            pending.popleft()
            ff.stdin.write(data); done += 1
            if on_progress and done % 6 == 0:
                on_progress(done / len(specs))
        ff.stdin.close()
        rc = ff.wait()
        if rc:
            raise EncodeFailed(f"ffmpeg exited {rc}: {ff.stderr.read().decode(errors='replace')[-300:]}")
        ok = True
    except BrokenPipeError:
        ff.wait()
        raise EncodeFailed("ffmpeg closed its input early: " + ff.stderr.read().decode(errors="replace")[-300:])
    finally:
        pool.terminate(); pool.join()
        if ff.poll() is None:
            ff.kill(); ff.wait()
        if not ok and os.path.exists(out_path):
            os.remove(out_path)
