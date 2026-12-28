"""Generate the original PWA icon set from a simple vector recipe.

Requires Pillow. Run with a Python environment that has Pillow installed:
    python tools/dev/generate-icons.py
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public"
SIZE = 2048
SCALE = SIZE / 1024

INK = "#153B2F"
PAPER = "#FFFDF7"
CORAL = "#E76F51"
SUN = "#F2C14E"


def px(value: float) -> int:
    return round(value * SCALE)


def point(x: float, y: float) -> tuple[int, int]:
    return px(x), px(y)


def leaf_polygon() -> list[tuple[int, int]]:
    base = (430.0, 680.0)
    tip = (700.0, 315.0)
    ax, ay = tip[0] - base[0], tip[1] - base[1]
    length = math.hypot(ax, ay)
    nx, ny = -ay / length, ax / length

    upper: list[tuple[int, int]] = []
    lower: list[tuple[int, int]] = []
    steps = 48
    for index in range(steps + 1):
        t = index / steps
        center_x = base[0] + ax * t
        center_y = base[1] + ay * t
        half_width = 112 * (math.sin(math.pi * t) ** 0.82)
        upper.append(point(center_x + nx * half_width, center_y + ny * half_width))
        lower.append(point(center_x - nx * half_width, center_y - ny * half_width))
    return upper + list(reversed(lower[1:-1]))


def build_icon() -> Image.Image:
    image = Image.new("RGB", (SIZE, SIZE), INK)
    draw = ImageDraw.Draw(image)

    # A warm plate with an inner ring, followed by a coral leaf.
    draw.ellipse((px(202), px(218), px(822), px(838)), fill=PAPER)
    draw.ellipse(
        (px(265), px(281), px(759), px(775)),
        outline=INK,
        width=px(22),
    )
    draw.ellipse((px(292), px(308), px(732), px(748)), fill=SUN)

    leaf = leaf_polygon()
    draw.polygon(leaf, fill=CORAL)

    # Main vein and two side veins in the paper colour.
    draw.line([point(438, 668), point(656, 369)], fill=PAPER, width=px(18))
    draw.line([point(514, 571), point(585, 582)], fill=PAPER, width=px(12))
    draw.line([point(566, 500), point(622, 493)], fill=PAPER, width=px(12))
    draw.line([point(514, 571), point(486, 500)], fill=PAPER, width=px(12))
    draw.line([point(566, 500), point(555, 432)], fill=PAPER, width=px(12))

    return image


def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)
    master = build_icon()
    outputs = {
        "pwa-192x192.png": 192,
        "pwa-512x512.png": 512,
        "maskable-512x512.png": 512,
        "apple-touch-icon.png": 180,
        "favicon.png": 48,
    }
    for filename, size in outputs.items():
        master.resize((size, size), Image.Resampling.LANCZOS).save(PUBLIC / filename, optimize=True)
        print(f"written public/{filename} ({size}x{size})")


if __name__ == "__main__":
    main()
