"""Generate PWA icons: pool-blue tile, lane rope, white waves, red heart."""
import math, os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
BLUE, WATER, ROPE, WHITE = (11, 79, 108), (31, 162, 201), (230, 57, 70), (255, 255, 255)

def icon(size, maskable=False):
    S = size * 4  # supersample
    im = Image.new('RGB', (S, S), BLUE)
    d = ImageDraw.Draw(im)
    pad = int(S * (0.18 if maskable else 0.08))
    # lane rope band
    y = int(S * 0.74); h = int(S * 0.06); seg = S // 10
    for i in range(0, S, seg):
        d.rectangle([i, y, i + seg // 2, y + h], fill=ROPE)
        d.rectangle([i + seg // 2, y, i + seg, y + h], fill=WHITE)
    # waves
    for k, yy in enumerate((0.58, 0.66)):
        w = S * 0.014
        f = lambda x: S * yy + math.sin(x / S * math.pi * 4 + k) * S * 0.018
        xs = range(pad, S - pad + 1, 2)
        poly = [(x, f(x) - w) for x in xs] + [(x, f(x) + w) for x in reversed(xs)]
        d.polygon(poly, fill=WATER if k else WHITE)
    # heart
    cx, cy, r = S / 2, S * 0.36, S * (0.15 if maskable else 0.19)
    d.ellipse([cx - r, cy - r * 0.75, cx, cy + r * 0.25], fill=ROPE)
    d.ellipse([cx, cy - r * 0.75, cx + r, cy + r * 0.25], fill=ROPE)
    d.polygon([(cx - r * 0.97, cy - r * 0.1), (cx + r * 0.97, cy - r * 0.1), (cx, cy + r * 1.05)], fill=ROPE)
    return im.resize((size, size), Image.LANCZOS)

os.makedirs(OUT, exist_ok=True)
for s in (192, 512):
    icon(s).save(os.path.join(OUT, f'icon-{s}.png'))
    icon(s, True).save(os.path.join(OUT, f'icon-maskable-{s}.png'))
icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
icon(64).save(os.path.join(OUT, 'favicon.png'))
print('icons written')
