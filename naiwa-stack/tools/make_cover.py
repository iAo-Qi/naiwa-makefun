#!/usr/bin/env python3
"""Generate the original 630x500 itch.io cover for Naiwa Stack (Pillow only)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H = 630, 500
OUT = Path(__file__).resolve().parent.parent / "cover.png"

FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def sky_gradient():
    stops = [(0.0, (187, 233, 248)), (0.58, (229, 246, 242)), (1.0, (255, 243, 214))]
    img = Image.new("RGB", (W, H))
    px = img.load()
    for y in range(H):
        t = y / (H - 1)
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t <= t1 or i == len(stops) - 2:
                k = max(0.0, min(1.0, (t - t0) / (t1 - t0)))
                col = tuple(round(c0[j] + (c1[j] - c0[j]) * k) for j in range(3))
                break
        for x in range(W):
            px[x, y] = col
    return img.convert("RGBA")


def rounded_block(draw, x, y, w, h, color, r=7):
    c = (int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16)) if isinstance(color, str) else color[:3]
    shadow = (28, 36, 58, 42)
    draw.rounded_rectangle((x + 2, y + 4, x + w + 2, y + h + 4), radius=r, fill=shadow)
    draw.rounded_rectangle((x, y, x + w, y + h), radius=r, fill=c)
    light = tuple(min(255, v + 26) for v in c) + (255,)
    dark = tuple(max(0, v - 26) for v in c) + (255,)
    draw.rounded_rectangle((x + 3, y + 2, x + w - 3, y + max(4, h * 0.22)), radius=3, fill=light)
    draw.rounded_rectangle((x + 3, y + h - 5, x + w - 3, y + h - 2), radius=2, fill=dark)
    draw.rounded_rectangle((x, y, x + w, y + h), radius=r, outline=(36, 42, 62, 34), width=1)


def draw_frog(draw, cx, feet_y, s=1.0):
    def box(x0, y0, x1, y1):
        return (cx + x0 * s, feet_y + y0 * s, cx + x1 * s, feet_y + y1 * s)

    def circle(cx0, cy0, rad):
        return box(cx0 - rad, cy0 - rad, cx0 + rad, cy0 + rad)

    draw.ellipse(box(-20, -3, 20, 7), fill=(28, 36, 58, 46))
    draw.ellipse(box(-20, -6, -4, 2), fill="#F5C43A")   # left foot
    draw.ellipse(box(4, -6, 20, 2), fill="#F5C43A")     # right foot
    draw.ellipse(box(-24, -31, -12, -11), fill="#FFD84D")  # left arm
    draw.ellipse(box(12, -31, 24, -11), fill="#FFD84D")   # right arm

    # black vest + white shirt belly
    draw.ellipse(box(-18, -42, 18, -4), fill="#252733")
    draw.rounded_rectangle(box(-16, -30, 16, -10), radius=7 * s, fill="#252733")
    draw.ellipse(box(-11.5, -31.5, 11.5, -4.5), fill="#FFFBF0")

    # black tie (knot + blade)
    draw.polygon([(cx, feet_y - 29 * s), (cx - 4 * s, feet_y - 24 * s),
                  (cx, feet_y - 20 * s), (cx + 4 * s, feet_y - 24 * s)], fill="#1B1D27")
    draw.polygon([(cx - 3.5 * s, feet_y - 21 * s), (cx + 3.5 * s, feet_y - 21 * s),
                  (cx + 2.2 * s, feet_y - 11 * s), (cx, feet_y - 8 * s),
                  (cx - 2.2 * s, feet_y - 11 * s)], fill="#1B1D27")

    # yellow head
    draw.ellipse(box(-23, -62, 23, -26), fill="#FFD84D")
    draw.ellipse(box(-17, -56, 5, -46), fill=(255, 255, 255, 56))

    # green eye domes and eyes
    for side in (-1, 1):
        ex = side * 12
        draw.ellipse(circle(ex, -58, 10), fill="#7BD648", outline="#4DA631", width=max(1, round(1.6 * s)))
        draw.ellipse(circle(ex, -58, 6.3), fill="#FFFDF5")
        draw.ellipse(circle(ex + 1.5, -57.5, 3.1), fill="#222633")
        draw.ellipse(circle(ex + 2.4, -58.8, 1.1), fill="#FFFFFF")

    draw.ellipse(box(-18.4, -41.2, -11.6, -36.8), fill=(242, 130, 120, 130))
    draw.ellipse(box(11.6, -41.2, 18.4, -36.8), fill=(242, 130, 120, 130))
    draw.arc(box(-7, -46, 7, -32), start=40, end=140, fill="#9A6A24", width=max(1, round(1.8 * s)))


def main():
    img = sky_gradient()
    draw = ImageDraw.Draw(img, "RGBA")

    # soft clouds
    for cx, cy, sc in [(85, 195, 0.9), (525, 165, 1.1), (470, 285, 0.7), (110, 320, 0.65)]:
        fill = (255, 253, 245, 96)
        draw.ellipse((cx - 36 * sc, cy - 10 * sc, cx + 36 * sc, cy + 12 * sc), fill=fill)
        draw.ellipse((cx - 20 * sc, cy - 26 * sc, cx + 12 * sc, cy + 8 * sc), fill=fill)
        draw.ellipse((cx + 2 * sc, cy - 20 * sc, cx + 28 * sc, cy + 8 * sc), fill=fill)

    # ground
    ground_y = 440
    draw.rectangle((0, ground_y, W, H), fill="#A87A4E")
    draw.rectangle((0, ground_y + 24, W, H), fill="#8C623D")
    draw.rounded_rectangle((-12, ground_y - 8, W + 12, ground_y + 8), radius=6, fill="#78C96B")
    draw.rectangle((0, ground_y - 8, W, ground_y - 4), fill="#9BE087")
    for x in range(18, W, 34):
        draw.line((x, ground_y - 7, x - 3, ground_y - 13), fill="#5EAE55", width=2)
        draw.line((x, ground_y - 7, x + 3, ground_y - 12), fill="#5EAE55", width=2)

    # stacked colorful tower
    palette = ["#FFAD6B", "#FF8A8A", "#F470A2", "#C87CE8", "#8B8DF2", "#62B8F5", "#4FD1C0"]
    bw, bh = 190, 30
    offsets = [0, -10, 9, -6, 12, -5, 6]
    center = 315
    top_y = ground_y - len(palette) * bh
    for i, color in enumerate(palette):
        y = ground_y - (i + 1) * bh
        rounded_block(draw, center - bw / 2 + offsets[i], y, bw, bh, color)

    # frog mascot on top of the tower
    draw_frog(draw, center + offsets[-1] + bw / 2, top_y, s=1.25)

    # decorative sliding block + motion dashes
    rounded_block(draw, 138, 173, bw, bh, "#80DD8E", r=7)
    for i in range(3):
        x0 = 100 - i * 16
        draw.line((x0, 180 + i * 9, x0 + 22, 180 + i * 9), fill=(36, 48, 70, 90), width=3)

    # title + subtitle
    title = "NAIWA STACK"
    f_title = font(FONT_BOLD, 52)
    bbox = draw.textbbox((0, 0), title, font=f_title)
    tw = bbox[2] - bbox[0]
    tx = (W - tw) / 2
    draw.text((tx + 2, 40 + 3), title, font=f_title, fill=(34, 38, 51, 70))
    draw.text((tx, 40), title, font=f_title, fill="#243046",
              stroke_width=4, stroke_fill="#FFFDF5")

    sub = "ONE-BUTTON STACKING ARCADE"
    f_sub = font(FONT_BOLD, 15)
    sw = draw.textbbox((0, 0), sub, font=f_sub)[2]
    draw.text(((W - sw) / 2, 106), sub, font=f_sub, fill="#556078")

    tag = "TAP TO DROP  ·  PERFECT x3 = +WIDTH"
    f_tag = font(FONT_REG, 12)
    tagw = draw.textbbox((0, 0), tag, font=f_tag)[2]
    draw.text(((W - tagw) / 2, 130), tag, font=f_tag, fill="#7A8499")

    # bottom minimal credit strip over the dirt
    bottom = "NAIWA STACK  ·  ORIGINAL HTML5 ARCADE"
    f_bot = font(FONT_BOLD, 11)
    bw_txt = draw.textbbox((0, 0), bottom, font=f_bot)[2]
    draw.text(((W - bw_txt) / 2, 468), bottom, font=f_bot, fill=(255, 253, 245, 225))

    img.convert("RGB").save(OUT, "PNG", optimize=True)
    print(f"wrote {OUT} ({W}x{H}, {OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
