"""Makes the Creator Camera looks as .cube files (33 points, standard order: red changes fastest).

Run:  python scripts/make-luts.py            -> writes assets/luts/*.cube
      python scripts/make-luts.py photo.jpg sheet.jpg  -> also writes a side-by-side of every look (needs Pillow)

Each look is plain colour maths on values from 0 to 1. A LUT only changes colour and tone: it cannot add the blur
of a big lens. The "DSLR" feel here comes from what good cameras do to colour: a soft roll-off in the highlights
(no hard clipping), clean neutral greys, kind skin tones and gentle, not loud, saturation.
"""

import os
import sys

import numpy as np

N = 33
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "luts")
LUMA = np.array([0.2126, 0.7152, 0.0722])


# ---------- building blocks (rgb is an (..., 3) array, 0 to 1) ----------

def luma(rgb):
    return (rgb * LUMA).sum(-1, keepdims=True)


def curve(x, points):
    """A smooth tone curve through (in, out) points."""
    xs, ys = zip(*points)
    return np.interp(x, xs, ys)


def tone(rgb, points):
    """The curve on brightness only, so colours do not shift."""
    y = luma(rgb)
    ny = curve(y, points)
    return rgb * (ny / np.maximum(y, 1e-4)) + np.where(y < 1e-4, ny, 0)


def soft_highlights(rgb, knee=0.72):
    """Bright parts ease into white like film or a big sensor, rather than clipping hard."""
    y = luma(rgb)
    over = np.maximum(y - knee, 0)
    squeezed = knee + (1 - knee) * (1 - np.exp(-over / (1 - knee) * 1.6)) / (1 - np.exp(-1.6))
    return rgb * np.where(y > knee, squeezed / np.maximum(y, 1e-4), 1)


def saturate(rgb, s):
    y = luma(rgb)
    return y + (rgb - y) * s


def vibrance(rgb, v):
    """More colour where there is little; colours that are already strong (and skin) change less."""
    y = luma(rgb)
    sat = rgb.max(-1, keepdims=True) - rgb.min(-1, keepdims=True)
    return y + (rgb - y) * (1 + v * (1 - sat) ** 2)


def hue(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4))
    return (h * 60)[..., None]


def near_hue(rgb, centre, width):
    """1 for colours of this hue (degrees), fading to 0 at `width` away; greys count as 0."""
    d = np.abs((hue(rgb) - centre + 180) % 360 - 180)
    w = np.clip(1 - d / width, 0, 1)
    sat = rgb.max(-1, keepdims=True) - rgb.min(-1, keepdims=True)
    return w * np.clip(sat * 4, 0, 1)


def split(rgb, shadows, highlights, amount=1.0):
    """Tints the dark parts one colour and the bright parts another."""
    y = luma(rgb)
    s = np.array(shadows) * (1 - y) ** 2
    h = np.array(highlights) * y ** 2
    return rgb + (s + h) * amount


def fade(rgb, black, white=1.0):
    return black + rgb * (white - black)


def mix(a, b, t):
    return a + (b - a) * t




def rotate(rgb, degrees):
    """Turns every colour round the colour wheel by this many degrees; greys stay grey."""
    a = np.radians(degrees)
    k = np.ones(3) / np.sqrt(3)
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    R = np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
    return rgb @ R.T


def push(rgb, centre, width, degrees, sat=1.0, light=0.0):
    """Moves one band of hues: turns it, changes its colour amount and its lightness."""
    m = near_hue(rgb, centre, width)
    out = saturate(rotate(rgb, degrees), sat) + light
    return mix(rgb, out, m)


def grade(rgb, shadows, mids, highlights):
    """Three-way colour wheels, like a colourist's: a colour added to darks, middles and brights."""
    y = luma(rgb)
    ws = np.clip(1 - y * 2, 0, 1) ** 1.5
    wh = np.clip(y * 2 - 1, 0, 1) ** 1.5
    wm = 1 - ws - wh
    return rgb + np.array(shadows) * ws + np.array(mids) * wm + np.array(highlights) * wh


# ---------- the looks: strong on purpose; the Strength slider turns any of them down ----------

def natural_pro(c):
    """Full-frame 'standard' look: deep blacks, rich but true colour, creamy highlight roll-off, punchy contrast."""
    c = tone(c, [(0, 0), (0.08, 0.04), (0.3, 0.26), (0.55, 0.6), (0.8, 0.86), (1, 1)])
    c = soft_highlights(c, 0.7)
    c = push(c, 120, 45, -8, 0.85)  # greens toward olive
    c = push(c, 215, 40, 6, 1.25)  # deeper, cleaner blue skies
    c = push(c, 25, 25, 3, 1.05, 0.02)  # skin a touch brighter
    return vibrance(c, 0.45)


def portrait(c):
    """Glowing peach skin, pastel cool background, soft contrast: wedding and portrait look."""
    c = tone(c, [(0, 0.05), (0.25, 0.27), (0.5, 0.58), (0.8, 0.88), (1, 0.98)])
    c = grade(c, [-0.02, 0.01, 0.04], [0.04, 0.015, -0.01], [0.05, 0.03, 0.0])
    c = push(c, 25, 30, 4, 1.1, 0.04)  # skin: peachy and bright
    c = push(c, 110, 60, 25, 0.45)  # greens fall back to soft mint
    c = push(c, 210, 50, -10, 0.7)
    return soft_highlights(c, 0.68)


def cinematic(c):
    """Hollywood teal and orange: everything warm goes orange, everything cool goes teal."""
    c = tone(c, [(0, 0.03), (0.15, 0.08), (0.5, 0.5), (0.85, 0.9), (1, 0.96)])
    c = push(c, 30, 50, 0, 1.35)  # warms and skin: strong orange
    c = push(c, 120, 70, 55, 0.8)  # greens become teal
    c = push(c, 215, 55, -20, 1.1)  # blues become teal
    c = grade(c, [-0.06, 0.03, 0.08], [0.0, 0.0, 0.0], [0.07, 0.03, -0.05])
    return soft_highlights(c, 0.68)


def bright_airy(c):
    """Bright Instagram feed: high-key, pastel, creamy whites, faded soft shadows."""
    c = tone(c, [(0, 0.12), (0.2, 0.36), (0.5, 0.7), (0.8, 0.92), (1, 1)])
    c = saturate(c, 0.72)
    c = grade(c, [0.0, 0.02, 0.03], [0.02, 0.01, 0.0], [0.02, 0.01, -0.01])
    c = push(c, 110, 60, 20, 0.6)  # greens go minty
    c = push(c, 25, 30, 0, 1.25)  # skin keeps its colour
    return soft_highlights(c, 0.75)


def moody(c):
    """Dark and earthy: faded blacks, brown greens, muted and deep."""
    c = tone(c, [(0, 0.08), (0.15, 0.1), (0.4, 0.33), (0.7, 0.66), (1, 0.9)])
    c = push(c, 110, 70, -35, 0.45, -0.04)  # greens turn olive-brown and darker
    c = push(c, 210, 60, 10, 0.55, -0.03)  # skies muted slate
    c = push(c, 30, 40, -4, 1.1)  # warm tones stay
    c = grade(c, [0.0, 0.03, 0.05], [0.02, 0.0, -0.02], [0.05, 0.03, 0.0])
    return saturate(c, 0.8)


def film(c):
    """Colour negative film: lifted blacks, warm cream highlights, cyan-green shadows."""
    c = tone(c, [(0, 0.1), (0.2, 0.22), (0.5, 0.55), (0.85, 0.87), (1, 0.93)])
    c = grade(c, [-0.03, 0.03, 0.05], [0.03, 0.01, -0.02], [0.06, 0.04, -0.03])
    c = push(c, 110, 50, -15, 0.75)  # film greens: yellowish and softer
    c = push(c, 0, 30, 8, 1.15)  # reds lean orange
    c = push(c, 215, 50, -12, 0.85)  # blues lean cyan
    return soft_highlights(c, 0.65)


def golden_hour(c):
    """Every scene in sunset light: strong amber glow, warm shadows, glowing highlights."""
    c = tone(c, [(0, 0.04), (0.3, 0.32), (0.6, 0.68), (1, 0.98)])
    c = grade(c, [0.04, 0.0, -0.04], [0.08, 0.035, -0.06], [0.1, 0.06, -0.06])
    c = push(c, 210, 60, 0, 0.6)  # blues calm down so the warmth wins
    c = push(c, 110, 60, -30, 0.9)  # greens turn golden
    return soft_highlights(vibrance(c, 0.3), 0.7)


def food(c):
    """Appetising: warm, glossy, punchy reds and yellows, clean whites, fresh greens."""
    c = tone(c, [(0, 0), (0.2, 0.18), (0.5, 0.58), (0.8, 0.9), (1, 1)])
    c = push(c, 10, 40, 0, 1.35)  # reds and oranges pop
    c = push(c, 55, 30, 0, 1.3, 0.02)  # yellows glow
    c = push(c, 110, 40, -8, 1.25)  # fresh greens
    c = grade(c, [0.0, 0.0, 0.0], [0.02, 0.01, -0.02], [0.0, 0.0, 0.0])
    return soft_highlights(c, 0.75)


def neon_night(c):
    """City nights: magenta and cyan lights, deep blue-black shadows."""
    c = tone(c, [(0, 0.02), (0.2, 0.12), (0.5, 0.5), (0.85, 0.92), (1, 1)])
    c = push(c, 30, 60, 0, 1.2)
    c = push(c, 200, 80, 0, 1.4)
    c = push(c, 300, 60, 0, 1.5)
    c = grade(c, [0.02, -0.02, 0.08], [0.03, -0.02, 0.04], [0.0, 0.0, 0.0])
    return soft_highlights(c, 0.7)


def vintage(c):
    """70s print: faded, warm yellow-brown, soft reds, milky blacks."""
    c = tone(c, [(0, 0.14), (0.3, 0.35), (0.6, 0.64), (1, 0.9)])
    c = saturate(c, 0.65)
    c = grade(c, [0.04, 0.02, -0.02], [0.06, 0.04, -0.05], [0.05, 0.04, -0.04])
    return push(c, 0, 40, 10, 1.2)


def mono(c):
    """Rich black and white, like a red filter on film: dark dramatic skies, glowing skin, deep blacks."""
    y = (c * [0.5, 0.45, 0.05]).sum(-1, keepdims=True)
    y = curve(y, [(0, 0.0), (0.12, 0.05), (0.5, 0.5), (0.85, 0.92), (1, 1)])
    return np.repeat(y, 3, -1)


LOOKS = {
    "Natural Pro": natural_pro,
    "Portrait Glow": portrait,
    "Cinematic Teal": cinematic,
    "Bright & Airy": bright_airy,
    "Moody Earth": moody,
    "Classic Film": film,
    "Golden Hour": golden_hour,
    "Fresh Food": food,
    "Neon Night": neon_night,
    "Vintage 70s": vintage,
    "Rich Mono": mono,
}


def grid():
    v = np.linspace(0, 1, N)
    b, g, r = np.meshgrid(v, v, v, indexing="ij")  # red changes fastest when flattened
    return np.stack([r, g, b], -1).reshape(-1, 3)


def write(name, fn):
    out = np.clip(fn(grid()), 0, 1)
    path = os.path.join(OUT, f"{name}.cube")
    with open(path, "w", newline="\n") as f:
        f.write(f'TITLE "{name}"\nLUT_3D_SIZE {N}\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n')
        f.writelines(f"{r:.6f} {g:.6f} {b:.6f}\n" for r, g, b in out)
    return path


def preview(photo, path):
    from PIL import Image, ImageDraw

    im = Image.open(photo).convert("RGB")
    im.thumbnail((360, 360))
    base = np.asarray(im, dtype=np.float64) / 255
    tiles = [("Original", im)] + [(n, Image.fromarray((np.clip(fn(base), 0, 1) * 255).astype(np.uint8))) for n, fn in LOOKS.items()]
    w, h = im.size
    cols = 4
    sheet = Image.new("RGB", (w * cols, (h + 24) * ((len(tiles) + cols - 1) // cols)), "black")
    draw = ImageDraw.Draw(sheet)
    for i, (n, t) in enumerate(tiles):
        x, y = (i % cols) * w, (i // cols) * (h + 24)
        sheet.paste(t, (x, y))
        draw.text((x + 6, y + h + 5), n, fill="white")
    sheet.save(path, quality=88)
    return path


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, fn in LOOKS.items():
        print(write(name, fn))
    if len(sys.argv) > 1:
        print(preview(sys.argv[1], sys.argv[2]))
