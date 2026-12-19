"""Generate room-overview-cover.webp (16:10 <= 100 KB) and 5 atmosphere backdrops (<= 150 KB).

Reads the validated 2400K WebGL2 render from branch `prototype/room-3d` (via `git show`)
so `apps/mobile/assets/room/room-overview-cover.webp` shows the real room aesthetic,
plus 5 soft radial-gradient WebP placeholders matching `spec.md` §1.1 loading backdrops.
"""

from __future__ import annotations

import io
import math
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = Path(__file__).resolve().parents[1] / "assets" / "room"


def make_cover() -> None:
    raw = subprocess.check_output(
        ["git", "show", "prototype/room-3d:apps/mobile/prototypes/room-3d/shots/01-warm-lamp-3q.png"],
        cwd=REPO_ROOT,
    )
    src = Image.open(io.BytesIO(raw)).convert("RGB")
    sw, sh = src.size
    # Crop centered around the warm lamp desk + sofa + window band at 16:10
    target_ratio = 16 / 10
    crop_w = sw
    crop_h = int(crop_w / target_ratio)
    cy = int(sh * 0.45)
    y0 = max(0, min(sh - crop_h, cy - crop_h // 2))
    cropped = src.crop((0, y0, crop_w, y0 + crop_h)).resize((800, 500), Image.Resampling.LANCZOS)
    out = OUT_DIR / "room-overview-cover.webp"
    cropped.save(out, "WEBP", quality=84, method=6)
    print(f"{out.name}: {cropped.size} {out.stat().st_size:,} bytes")


BACKDROPS = {
    "morning_glow": ((48, 34, 24), (24, 17, 13), (245, 198, 132), (160, 128, 102)),
    "sunny_afternoon": ((62, 46, 31), (26, 19, 14), (255, 224, 168), (190, 158, 118)),
    "sunset_blush": ((54, 28, 22), (20, 12, 10), (242, 142, 92), (186, 102, 74)),
    "warm_lamp": ((28, 18, 11), (12, 9, 7), (245, 158, 45), (59, 77, 112)),
    "rainy_night": ((12, 18, 30), (7, 10, 18), (240, 146, 48), (52, 92, 160)),
}


def make_backdrop(name: str, top_rgb, bot_rgb, glow_rgb, sky_rgb) -> None:
    w, h = 540, 960
    img = Image.new("RGB", (w, h), bot_rgb)
    px = img.load()
    for y in range(h):
        t = y / (h - 1)
        r = int(top_rgb[0] * (1 - t) + bot_rgb[0] * t)
        g = int(top_rgb[1] * (1 - t) + bot_rgb[1] * t)
        b = int(top_rgb[2] * (1 - t) + bot_rgb[2] * t)
        for x in range(w):
            px[x, y] = (r, g, b)

    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    # Soft window sky bloom near upper-right
    od.ellipse((w * 0.44, h * 0.14, w * 1.15, h * 0.48), fill=(*sky_rgb, 68))
    # Soft 2400K desk lamp focal glow
    od.ellipse((w * 0.18, h * 0.34, w * 0.86, h * 0.68), fill=(*glow_rgb, 78))
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=72))

    final = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    out = OUT_DIR / f"backdrop-{name}.webp"
    final.save(out, "WEBP", quality=78, method=6)
    print(f"{out.name}: {final.size} {out.stat().st_size:,} bytes")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    make_cover()
    for name, colors in BACKDROPS.items():
        make_backdrop(name, *colors)


if __name__ == "__main__":
    main()
