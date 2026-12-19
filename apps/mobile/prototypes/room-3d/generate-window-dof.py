"""Generate deterministic 1024x1024 optical-DoF night window layers (WebP).

Follows spec.md §1.1:
  - tex_window_trees_dof_rgba.webp: f/2.2 soft out-of-focus foreground tree silhouettes (alpha RGBA)
  - tex_window_sky_bokeh.webp: deep indigo night sky (#0B1324) + warm city bokeh discs
"""

from __future__ import annotations

import math
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = Path(__file__).resolve().parent / "assets"
SIZE = 1024


def generate_sky_bokeh(out_path: Path) -> None:
    rng = random.Random(2400)
    img = Image.new("RGB", (SIZE, SIZE), (11, 19, 36))
    px = img.load()

    # Vertical deep indigo night gradient with faint warm horizon city haze
    for y in range(SIZE):
        v = y / (SIZE - 1)
        horizon = math.pow(max(0.0, v - 0.35) / 0.65, 2.1)
        r = int(8 + 20 * horizon + 6 * v)
        g = int(14 + 18 * horizon + 6 * v)
        b = int(30 + 18 * horizon + 12 * v)
        for x in range(SIZE):
            px[x, y] = (min(255, r), min(255, g), min(255, b))

    # Subtle distant stars in upper sky
    stars = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stars)
    for _ in range(55):
        sx = rng.randint(16, SIZE - 16)
        sy = rng.randint(16, int(SIZE * 0.44))
        rad = rng.choice([1, 1, 2])
        alpha = rng.randint(70, 175)
        sd.ellipse((sx - rad, sy - rad, sx + rad, sy + rad), fill=(215, 226, 255, alpha))
    stars = stars.filter(ImageFilter.GaussianBlur(radius=0.8))

    # Soft blurred horizon skyline silhouette
    skyline = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    bd = ImageDraw.Draw(skyline)
    bx = -20
    while bx < SIZE + 20:
        bw = rng.randint(48, 128)
        bh = rng.randint(120, 310)
        top = SIZE - bh
        bd.rectangle((bx, top, bx + bw, SIZE), fill=(7, 11, 22, 235))
        bx += bw - rng.randint(4, 16)
    skyline = skyline.filter(ImageFilter.GaussianBlur(radius=14))

    # Out-of-focus warm city lamp bokeh discs (f/2.2 optical look)
    bokeh = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    kd = ImageDraw.Draw(bokeh)
    palette = [
        (248, 180, 96),
        (242, 152, 72),
        (255, 214, 150),
        (225, 138, 86),
        (134, 168, 220),
    ]
    for _ in range(62):
        cx = rng.randint(24, SIZE - 24)
        cy = rng.randint(int(SIZE * 0.56), int(SIZE * 0.96))
        rad = rng.randint(10, 38)
        col = rng.choices(palette, weights=[32, 26, 18, 14, 10])[0]
        alpha = rng.randint(36, 108)
        # Soft bokeh disc with slight bright ring rim
        kd.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(*col, alpha))
        if rad >= 18:
            kd.ellipse(
                (cx - rad, cy - rad, cx + rad, cy + rad),
                outline=(*col, min(155, alpha + 38)),
                width=2,
            )
    bokeh = bokeh.filter(ImageFilter.GaussianBlur(radius=5.5))

    composed = Image.alpha_composite(img.convert("RGBA"), stars)
    composed = Image.alpha_composite(composed, skyline)
    composed = Image.alpha_composite(composed, bokeh).convert("RGB")
    composed.save(out_path, "WEBP", quality=84, method=6)


def generate_trees_dof_rgba(out_path: Path) -> None:
    rng = random.Random(1988)
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)

    # Left & right soft framing branches reaching slightly into the window
    def branch(x0: float, y0: float, x1: float, y1: float, w: int) -> None:
        steps = 28
        for i in range(steps):
            t = i / (steps - 1)
            cx = x0 + (x1 - x0) * t + math.sin(t * math.pi * 1.5) * 14
            cy = y0 + (y1 - y0) * t - math.sin(t * math.pi) * 26
            r = max(4, int(w * (1.0 - 0.55 * t)))
            draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(6, 10, 16, 235))

    branch(-40, 260, 390, 420, 26)
    branch(-20, 660, 280, 560, 22)
    branch(SIZE + 40, 210, 660, 390, 28)
    branch(SIZE + 20, 740, 730, 580, 24)

    # Leaf clusters along left, right, and upper-edge canopy
    clusters = [
        (110, 290, 120),
        (240, 370, 95),
        (330, 430, 70),
        (95, 590, 130),
        (230, 560, 88),
        (910, 260, 130),
        (780, 355, 100),
        (690, 415, 72),
        (920, 640, 140),
        (785, 595, 92),
        (480, 120, 110),
        (260, 110, 95),
        (760, 115, 90),
    ]
    for cx, cy, spread in clusters:
        for _ in range(32):
            ang = rng.uniform(0, math.tau)
            dist = spread * math.sqrt(rng.random())
            lx = cx + math.cos(ang) * dist
            ly = cy + math.sin(ang) * dist * 0.72
            rw = rng.randint(18, 44)
            rh = rng.randint(12, 30)
            tone = rng.randint(6, 14)
            alpha = rng.randint(145, 220)
            draw.ellipse(
                (lx - rw, ly - rh, lx + rw, ly + rh),
                fill=(tone, tone + 6, tone + 9, alpha),
            )

    # Strong f/2.2 optical bokeh blur on foreground foliage
    layer = layer.filter(ImageFilter.GaussianBlur(radius=9.5))
    layer.save(out_path, "WEBP", quality=82, method=6)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    sky = OUT_DIR / "tex_window_sky_bokeh.webp"
    trees = OUT_DIR / "tex_window_trees_dof_rgba.webp"
    generate_sky_bokeh(sky)
    generate_trees_dof_rgba(trees)
    print(f"sky:   {sky.stat().st_size:,} bytes")
    print(f"trees: {trees.stat().st_size:,} bytes")
    print(f"total: {sky.stat().st_size + trees.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
