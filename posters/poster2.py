"""Brand-matched memorial posters: each poster is themed in its company's colours
and the logo sits directly on the artwork (no white card)."""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from poster import (font, W, H, HERE, bw_subject, spaced, centered, wrap,
                    CINZEL, CINZEL_R, CORM_I, CORM, MONT, MONT_L)

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

def recolor_dark_to_white(logo):
    """Turn black / navy parts of a logo white so it reads on a dark poster;
    saturated brand colours (green, sky blue) are kept."""
    a = np.asarray(logo).astype(float)
    rgb = a[..., :3]
    lum = rgb @ [0.299, 0.587, 0.114]
    sat = rgb.max(2) - rgb.min(2)
    m = (lum < 120) & (sat < 90)
    rgb[m] = [246, 246, 244]
    a[..., :3] = rgb
    return Image.fromarray(a.astype('uint8'), 'RGBA')

# ---------- brand motifs ----------
def motif_network(ov, accent):
    """Hive Konnect: connected nodes, echoing the dots in the logo."""
    d = ImageDraw.Draw(ov)
    rng = np.random.default_rng(3)
    for (cx, cy, n, spread) in [(260, 520, 9, 360), (1930, 380, 8, 330), (1960, 1150, 5, 180), (190, 1220, 5, 180)]:
        pts = [(cx + rng.normal(0, spread * .5), cy + rng.normal(0, spread * .5)) for _ in range(n)]
        for i, p in enumerate(pts):
            for q in pts[i + 1:i + 3]:
                d.line([p, q], fill=accent + (70,), width=3)
        for p in pts:
            r = rng.uniform(7, 26)
            d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=accent + (int(rng.uniform(70, 150)),))

def star4(d, cx, cy, r, fill):
    k = r * 0.22
    pts = []
    for i in range(8):
        ang = math.pi / 4 * i - math.pi / 2
        rr = r if i % 2 == 0 else k
        pts.append((cx + rr * math.cos(ang), cy + rr * math.sin(ang)))
    d.polygon(pts, fill=fill)

def motif_sparkle(ov, accent):
    """CleanWalk: four-point sparkles like the one over the 'a' in the logo."""
    d = ImageDraw.Draw(ov)
    for (x, y, r, a) in [(300, 470, 70, 150), (395, 380, 30, 120), (1860, 640, 90, 140), (1960, 520, 36, 110),
                         (1780, 1180, 40, 90), (330, 1240, 46, 90)]:
        star4(d, x, y, r, accent + (a,))

def motif_triangles(ov, accent):
    """Saima: scattered triangles, from the foundation's own flyer style."""
    d = ImageDraw.Draw(ov)
    rng = np.random.default_rng(11)
    for (ox, oy, flip) in [(0, 260, 1), (W, 1050, -1)]:
        for row in range(7):
            for col in range(5 - abs(3 - row) // 1):
                s = 92
                x = ox + flip * (col * s * 0.95 + (row % 2) * s * .48)
                y = oy + row * s * 0.84
                up = (col + row) % 2 == 0
                tri = [(x, y + (s * .8 if up else 0)), (x + flip * s * .9, y + (s * .8 if up else 0)),
                       (x + flip * s * .45, y + (0 if up else s * .8))]
                c = accent if rng.random() < .45 else (240, 240, 236)
                d.polygon(tri, fill=c + (int(rng.uniform(40, 130)),))

THEMES = [
    dict(name='Hive Konnect', logo='logo_hive.png', out='poster_hive_konnect_v2.png', recolor=True, logo_w=900,
         base=(5, 12, 7), glow=(58, 104, 62), accent=(46, 170, 60), motif=motif_network),
    dict(name='CleanWalk Shoe Spa', logo='logo_cleanwalk.png', out='poster_cleanwalk_v2.png', recolor=True, logo_w=820,
         base=(7, 13, 28), glow=(62, 98, 150), accent=(110, 188, 236), motif=motif_sparkle),
    dict(name='Saima Dyslexia Foundation Uganda', logo='logo_saima.png', out='poster_saima_dyslexia_v2.png', recolor=False, logo_w=600,
         base=(16, 10, 3), glow=(150, 98, 24), accent=(247, 162, 10), motif=motif_triangles),
]

STATEMENT = ('Our heartfelt condolences to his family, friends, fans and the entire music fraternity. '
             'Thank you for the music, Legend. Rest in eternal peace.')

def render(t, outdir):
    base, glowc, acc = t['base'], t['glow'], t['accent']
    # background: brand-tinted spotlight
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    dist = np.sqrt(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H * 0.36) / (H * 0.42)) ** 2)
    spot = (np.clip(1 - dist, 0, 1) ** 1.8 * 0.42)[..., None]
    bg = np.array(base) + (np.array([70, 70, 72]) - np.array(base)) * spot  # neutral spotlight
    canvas = Image.fromarray(bg.astype('uint8'), 'RGB')

    # brand motif (behind subject)
    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    t['motif'](ov, acc)
    ov = ov.filter(ImageFilter.GaussianBlur(1.2))
    canvas.paste(ov, (0, 0), ov)

    # subject as duotone: brand shadow colour -> warm white
    gray, alpha = bw_subject()
    target_w = 2560
    gray = gray.resize((target_w, int(gray.height * target_w / gray.width)), Image.LANCZOS)
    alpha = alpha.resize(gray.size, Image.LANCZOS)
    gh, gw = gray.height, gray.width
    fy = np.clip((gh - np.arange(gh)) / (gh * 0.42), 0, 1) ** 1.6
    fx = np.clip(np.minimum(np.arange(gw), gw - np.arange(gw)) / (gw * 0.20), 0, 1)
    alpha = Image.fromarray((np.asarray(alpha) * fy[:, None] * fx[None, :]).astype('uint8'))
    g = np.asarray(gray).astype(float)[..., None] / 255
    shadow = np.array([6, 6, 6])  # pure black & white photo
    light = np.array([246, 244, 240])
    duo = Image.fromarray((shadow + (light - shadow) * g).astype('uint8'), 'RGB')
    px, py = (W - gw) // 2 - 40, 250
    glow = Image.new('L', (W, H), 0); glow.paste(alpha, (px, py))
    glow = glow.filter(ImageFilter.GaussianBlur(70)).point(lambda v: int(v * 0.45))
    canvas = Image.composite(Image.new('RGB', (W, H), (120, 120, 122)), canvas, glow)
    canvas.paste(duo, (px, py), alpha)

    # darken lower half for type
    grad = np.clip((np.arange(H) - 1380) / 380, 0, 1) ** 1.2
    gmask = Image.fromarray(np.repeat((grad * 225)[:, None], W, 1).astype('uint8'))
    canvas = Image.composite(Image.new('RGB', (W, H), base), canvas, gmask)

    d = ImageDraw.Draw(canvas)
    WHITE = (255, 255, 255)
    SOFT = (250, 250, 250)
    DIM = (238, 238, 238)

    # thin brand-coloured frame
    fr = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(fr).rectangle([56, 56, W - 57, H - 57], outline=acc + (150,), width=3)
    canvas.paste(fr, (0, 0), fr)
    d = ImageDraw.Draw(canvas)

    # header
    spaced(d, (W / 2, 175), 'IN LOVING MEMORY', MONT(34), SOFT, 22)
    d.line([(W / 2 - 520, 162), (W / 2 - 360, 162)], fill=acc, width=3)
    d.line([(W / 2 + 360, 162), (W / 2 + 520, 162)], fill=acc, width=3)

    # name block
    cx = W / 2
    y = 1555
    centered(d, y, 'Dr.', CORM_I(80), WHITE)
    y += 170
    spaced(d, (cx, y), 'JOSE CHAMELEONE', CINZEL(150), WHITE, 14)
    y += 88
    spaced(d, (cx, y), 'JOSEPH MAYANJA', MONT(36), DIM, 18)
    y += 110
    d.text((cx - 230, y), '1979', font=CINZEL_R(68), fill=SOFT, anchor='rs')
    d.text((cx + 230, y), '2026', font=CINZEL_R(68), fill=SOFT, anchor='ls')
    yy2 = y - 24
    d.line([(cx - 190, yy2), (cx - 30, yy2)], fill=acc, width=3)
    d.line([(cx + 30, yy2), (cx + 190, yy2)], fill=acc, width=3)
    d.polygon([(cx, yy2 - 15), (cx + 15, yy2), (cx, yy2 + 15), (cx - 15, yy2)], fill=acc)
    y += 110
    centered(d, y, '“The voice of East Africa. The music lives on.”', CORM_I(64), WHITE)
    y += 30
    fnt = font('expo-google-fonts-cormorant', 'CormorantGaramond_600SemiBold.ttf', 44)
    for line in wrap(d, STATEMENT, fnt, 1760):
        y += 58
        centered(d, y, line, fnt, SOFT)

    # logo directly on the artwork
    logo = Image.open(os.path.join(HERE, t['logo'])).convert('RGBA')
    if t['recolor']:
        logo = recolor_dark_to_white(logo)
    lw = t['logo_w']; lh = int(logo.height * lw / logo.width)
    logo = logo.resize((lw, lh), Image.LANCZOS)
    ly = H - 130 - lh
    # soft halo so the logo lifts off the background
    halo = Image.new('L', (W, H), 0); halo.paste(logo.getchannel('A'), (int(cx - lw / 2), ly))
    halo = halo.filter(ImageFilter.GaussianBlur(40)).point(lambda v: int(v * 0.35))
    canvas = Image.composite(Image.new('RGB', (W, H), lerp(base, acc, .35)), canvas, halo)
    canvas.paste(logo, (int(cx - lw / 2), ly), logo)
    d = ImageDraw.Draw(canvas)
    spaced(d, (cx, ly - 70), 'WITH DEEPEST SYMPATHY FROM', MONT(26), DIM, 10)

    # grain + save
    noise = np.random.default_rng(7).normal(0, 6, (H, W, 1))
    canvas = Image.fromarray(np.clip(np.asarray(canvas).astype(float) + noise, 0, 255).astype('uint8'))
    out = os.path.join(outdir, t['out'])
    canvas.save(out)
    canvas.resize((1080, 1350), Image.LANCZOS).save(out.replace('.png', '_preview.jpg'), quality=88)
    print('made', out)

if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for t in THEMES:
        render(t, sys.argv[1])
