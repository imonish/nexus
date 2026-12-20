# Renders the Nexus crystal-bolt logo and app icons.
# Usage: python scripts/render-logo.py assets   (needs numpy and Pillow)
import sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1]
S = 2048
rng = np.random.default_rng(7)

BOLT = [(0.555,0.07),(0.29,0.555),(0.48,0.555),(0.39,0.93),(0.735,0.43),(0.545,0.43),(0.715,0.07)]

def mask_for(scale=1.0, cx=0.5, cy=0.5):
    m = Image.new('L', (S, S), 0)
    pts = [((x-0.5)*scale*S + cx*S, (y-0.5)*scale*S + cy*S) for x, y in BOLT]
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return m, pts

def blur(img, r):
    return np.asarray(img.filter(ImageFilter.GaussianBlur(r)), dtype=np.float32) / 255

def render(scale):
    m_img, pts = mask_for(scale)
    m = np.asarray(m_img, dtype=np.float32) / 255
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S

    # Depth inside the glass: 0 at the edge, 1 deep inside.
    inner = np.clip((blur(m_img, 70*scale) - 0.45) * 2.2, 0, 1) * m
    rim = m * (1 - np.clip(blur(m_img, 6*scale) * 1.9 - 0.9, 0, 1))      # thin bright edge
    halo_in = m * (1 - inner)                                            # soft inner edge light

    # Glass body: deep navy core, electric blue toward the edges, lighter top-left.
    t = np.clip(1 - inner, 0, 1)
    body = np.zeros((S, S, 3), np.float32)
    deep = np.array([0.02, 0.04, 0.16]); mid = np.array([0.10, 0.28, 0.95]); edge = np.array([0.55, 0.80, 1.0])
    body += deep * (1 - t)[..., None] + mid * t[..., None]
    light = np.clip(1.2 - (xx + yy) * 0.9, 0, 1)                         # key light from top-left
    body += np.array([0.10, 0.20, 0.45]) * (light * m)[..., None]

    # Facet: a diagonal crease across each half, slightly brighter on one side.
    facet = ((xx - 0.5) * 0.8 + (yy - 0.5) * 0.55 > 0).astype(np.float32)
    body += np.array([0.05, 0.10, 0.25]) * (facet * inner * 0.8)[..., None]

    # Galaxy swirl of tiny stars inside the glass.
    stars = np.zeros((S, S), np.float32)
    cx, cy = (0.5 + (0.515 - 0.5) * scale) * S, (0.5 + (0.49 - 0.5) * scale) * S
    n = 16000
    th = rng.uniform(0, 4.2 * math.pi, n)
    r = (0.012 + 0.13 * th / (4.2 * math.pi)) * scale * S
    arm = rng.integers(0, 2, n) * math.pi
    jitter = rng.normal(0, 1, (2, n)) * r * 0.12
    px = (cx + r * np.cos(th + arm) * 1.0 + jitter[0]).astype(int)
    py = (cy + r * np.sin(th + arm) * 0.55 + jitter[1]).astype(int)
    ok = (px > 0) & (px < S) & (py > 0) & (py < S)
    b = rng.uniform(0.3, 1.0, n)
    np.add.at(stars, (py[ok], px[ok]), b[ok])
    # extra sparse sparkles everywhere in the bolt
    k = 1400
    sx = rng.integers(0, S, k); sy = rng.integers(0, S, k)
    np.add.at(stars, (sy, sx), rng.uniform(0.3, 1.0, k))
    st_img = Image.fromarray(np.clip(stars * 255, 0, 255).astype(np.uint8))
    stars = (np.asarray(st_img.filter(ImageFilter.GaussianBlur(1.6)), np.float32) / 255) * 3.2
    stars += blur(st_img, 10) * 2.5                                        # nebula haze
    stars = np.clip(stars, 0, 1.6) * np.clip(inner * 1.6, 0, 1) ** 0.5

    band = np.exp(-(((xx - 0.5) * 1.0 - (yy - 0.5) * 0.45 + 0.07 * scale) / (0.018 * scale)) ** 2)
    col = body * m[..., None]
    col += np.array([0.55, 0.75, 1.0]) * (band * m * 0.35)[..., None]
    col += np.array([0.75, 0.88, 1.0]) * (stars)[..., None]
    col += edge * (halo_in ** 3 * 0.6)[..., None]
    col += np.array([0.85, 0.95, 1.0]) * (rim * 1.1)[..., None]

    # Glow around the bolt.
    glow = blur(m_img, 70 * scale) * 0.9 + blur(m_img, 22 * scale) * 0.6
    glow_rgb = np.array([0.12, 0.30, 1.0]) * (glow * (1 - m) * 0.85)[..., None]

    # Small prismatic flare at the lower-left notch.
    fx, fy = pts[1][0] / S + 0.01 * scale, pts[1][1] / S
    d = np.sqrt(((xx - fx) * 0.9 / scale) ** 2 + ((yy - fy) * 6.0 / scale) ** 2)
    streak = np.exp(-d * 30) + np.exp(-np.sqrt(((xx - fx) * 6 / scale) ** 2 + ((yy - fy) * 0.9 / scale) ** 2) * 30) * 0.6
    hue = np.clip((xx - fx) * 9 / scale + 0.5, 0, 1)
    rainbow = np.stack([np.clip(1.5 - hue * 3, 0, 1) + np.clip(hue * 3 - 2.2, 0, 1),
                        np.clip(1 - abs(hue * 3 - 1.4), 0, 1),
                        np.clip(hue * 3 - 1.0, 0, 1)], -1)
    flare = rainbow * (streak * 0.55)[..., None]

    alpha = np.clip(m + glow * 0.9 + streak * 0.5, 0, 1)
    rgb = col + glow_rgb + flare
    return rgb, alpha, m

def background():
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    d = np.sqrt((xx - 0.5) ** 2 + (yy - 0.48) ** 2)
    base = np.array([0.012, 0.016, 0.035])
    navy = np.array([0.03, 0.06, 0.18])
    return base + navy * np.clip(1 - d * 1.6, 0, 1)[..., None]

def save(rgb, alpha, name, size):
    rgb = np.clip(rgb, 0, 1)
    if alpha is None:
        img = Image.fromarray((rgb * 255).astype(np.uint8), 'RGB')
    else:
        # store un-premultiplied colour for transparent images
        a = np.clip(alpha, 1e-4, 1)[..., None]
        img = Image.fromarray(np.dstack([np.clip(rgb / a, 0, 1) * 255, alpha * 255]).astype(np.uint8), 'RGBA')
    img.resize((size, size), Image.LANCZOS).save(f'{out}/{name}')

bg = background()
rgb, a, m = render(0.80)
save(bg + rgb, None, 'icon.png', 1024)                                   # iOS / store icon, full bleed
save(bg + rgb, None, 'favicon.png', 196)
rgb2, a2, m2 = render(0.56)                                              # Android safe zone (inner 66 %)
save(rgb2, a2, 'android-icon-foreground.png', 1024)
save(bg, None, 'android-icon-background.png', 1024)
mono = np.ones((S, S, 3), np.float32)
save(mono, m2, 'android-icon-monochrome.png', 1024)
rgb3, a3, _ = render(0.70)
save(rgb3, a3, 'splash-icon.png', 1024)
save(rgb3, a3, 'logo.png', 512)                                          # in-app logo
print('done')
