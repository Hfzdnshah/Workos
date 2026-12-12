"""Usage: python tools/contact_sheet.py video.mp4 sheet.png  -> 3x2 sheet of 6 frames across start/middle/end."""
import subprocess, sys, tempfile, os
from PIL import Image, ImageDraw
src, dst = sys.argv[1], sys.argv[2]
dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src]))
times = [0.4, dur * 0.2, dur * 0.4, dur * 0.6, dur * 0.8, dur - 0.6]
tw, th = 360, 640
sheet = Image.new("RGB", (tw * 3, th * 2))
with tempfile.TemporaryDirectory() as td:
    for i, t in enumerate(times):
        f = os.path.join(td, f"{i}.png")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", src, "-frames:v", "1", f], check=True)
        im = Image.open(f).convert("RGB").resize((tw, th), Image.LANCZOS)
        ImageDraw.Draw(im).text((8, th - 20), f"t={t:.1f}s", fill=(255, 255, 255))
        sheet.paste(im, ((i % 3) * tw, (i // 3) * th))
sheet.save(dst)
