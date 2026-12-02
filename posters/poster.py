import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
F = os.path.join(HERE, 'fonts/x')
def font(pkg, name, size):
    for d in os.listdir(F):
        if d.startswith(pkg):
            for root, _, files in os.walk(os.path.join(F, d)):
                if name in files:
                    return ImageFont.truetype(os.path.join(root, name), size)
    raise FileNotFoundError(name)

W, H = 2160, 2700
S = 2  # scale factor vs 1080 design grid

CINZEL = lambda s: font('expo-google-fonts-cinzel', 'Cinzel_600SemiBold.ttf', s)
CINZEL_R = lambda s: font('expo-google-fonts-cinzel', 'Cinzel_400Regular.ttf', s)
CORM_I = lambda s: font('expo-google-fonts-cormorant', 'CormorantGaramond_500Medium_Italic.ttf', s)
CORM = lambda s: font('expo-google-fonts-cormorant', 'CormorantGaramond_500Medium.ttf', s)
MONT = lambda s: font('expo-google-fonts-montserrat', 'Montserrat_500Medium.ttf', s)
MONT_L = lambda s: font('expo-google-fonts-montserrat', 'Montserrat_300Light.ttf', s)

def bw_subject():
    im = Image.open(os.path.join(HERE, 'cut.png')).convert('RGBA')
    a = np.asarray(im).copy()
    a[495:, 975:, 3] = 0  # remove leftover UI heart
    cols = np.arange(a.shape[1]).astype(float)
    ramp = np.clip((1040 - cols) / 200, 0, 1) * np.clip((cols - 20) / 220, 0, 1)
    a[..., 3] = (a[..., 3] * ramp[None, :]).astype('uint8')
    im = Image.fromarray(a, 'RGBA')
    rgb, alpha = im.convert('RGB'), im.getchannel('A')
    # luminance mix that keeps fur texture, then filmic contrast
    arr = np.asarray(rgb).astype(float) / 255
    g = arr[..., 0] * 0.42 + arr[..., 1] * 0.40 + arr[..., 2] * 0.18
    g = np.clip((g - 0.02) / 0.96, 0, 1)
    g = 0.75 * g + 0.25 * (0.5 - 0.5 * np.cos(np.pi * g))  # gentle S-curve
    g = 0.04 + 0.92 * g
    gray = Image.fromarray((g * 255).astype('uint8'))
    gray = gray.resize((gray.width * 2, gray.height * 2), Image.LANCZOS)
    gray = gray.filter(ImageFilter.UnsharpMask(radius=3, percent=70, threshold=2))
    alpha = alpha.filter(ImageFilter.MinFilter(3)).resize(gray.size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
    return gray, alpha

def spaced(draw, xy, text, fnt, fill, spacing, anchor='center'):
    widths = [draw.textlength(ch, font=fnt) for ch in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x, y = xy
    x = x - total / 2 if anchor == 'center' else x
    for ch, w in zip(text, widths):
        draw.text((x, y), ch, font=fnt, fill=fill, anchor='ls')
        x += w + spacing
    return total

def centered(draw, y, text, fnt, fill):
    draw.text((W / 2, y), text, font=fnt, fill=fill, anchor='ms')

def wrap(draw, text, fnt, maxw):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=fnt) <= maxw: cur = t
        else: lines.append(cur); cur = w
    lines.append(cur)
    return lines

def make(company, logo_path, accent, out, logo_h, statement):
    # --- background: deep charcoal with soft spotlight + vignette
    yy, xx = np.mgrid[0:H, 0:W].astype(float)
    d = np.sqrt(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H * 0.36) / (H * 0.42)) ** 2)
    bg = 8 + 46 * np.clip(1 - d, 0, 1) ** 1.8
    canvas = Image.fromarray(bg.astype('uint8')).convert('RGB')

    # faint giant initials as texture
    tex = Image.new('L', (W, H), 0)
    td = ImageDraw.Draw(tex)
    td.text((W / 2, 1180), 'JC', font=CINZEL_R(1500), fill=16, anchor='ms')
    canvas = Image.composite(Image.new('RGB', (W, H), (34, 34, 36)), canvas, tex)

    # --- subject
    gray, alpha = bw_subject()
    target_w = 2560
    sc = target_w / gray.width
    gray = gray.resize((target_w, int(gray.height * sc)), Image.LANCZOS)
    alpha = alpha.resize(gray.size, Image.LANCZOS)
    # fade bottom & sides into the dark
    gh, gw = gray.height, gray.width
    fy = np.clip((gh - np.arange(gh)) / (gh * 0.42), 0, 1) ** 1.6
    fx = np.clip(np.minimum(np.arange(gw), gw - np.arange(gw)) / (gw * 0.20), 0, 1)
    fade = (fy[:, None] * fx[None, :] * 255).astype('uint8')
    alpha = Image.fromarray((np.asarray(alpha).astype(float) * np.asarray(fade) / 255).astype('uint8'))
    px, py = (W - gw) // 2 - 40, 250
    # soft rim glow behind the figure
    glow = Image.new('L', (W, H), 0); glow.paste(alpha, (px, py))
    glow = glow.filter(ImageFilter.GaussianBlur(60)).point(lambda v: int(v * 0.35))
    canvas = Image.composite(Image.new('RGB', (W, H), (120, 120, 122)), canvas, glow)
    canvas.paste(gray.convert('RGB'), (px, py), alpha)

    # bottom darkening gradient for type
    grad = np.clip((np.arange(H) - 1380) / 380, 0, 1) ** 1.2
    gmask = Image.fromarray(np.repeat((grad * 235)[:, None], W, 1).astype('uint8'))
    canvas = Image.composite(Image.new('RGB', (W, H), (8, 8, 9)), canvas, gmask)

    d = ImageDraw.Draw(canvas)
    WHITE, SOFT, DIM = (244, 242, 238), (196, 194, 190), (140, 138, 134)

    # --- header
    spaced(d, (W / 2, 175), 'IN LOVING MEMORY', MONT(34), SOFT, 22)
    d.line([(W / 2 - 520, 162), (W / 2 - 360, 162)], fill=DIM, width=2)
    d.line([(W / 2 + 360, 162), (W / 2 + 520, 162)], fill=DIM, width=2)

    # --- name block
    y = 1565
    centered(d, y, 'Dr.', CORM_I(80), SOFT)
    y += 170
    spaced(d, (W / 2, y), 'JOSE CHAMELEONE', CINZEL(150), WHITE, 14)
    y += 88
    spaced(d, (W / 2, y), 'JOSEPH MAYANJA', MONT_L(36), DIM, 18)
    y += 110
    # dates with ornament
    d.text((W / 2 - 230, y), '1979', font=CINZEL_R(68), fill=SOFT, anchor='rs')
    d.text((W / 2 + 230, y), '2026', font=CINZEL_R(68), fill=SOFT, anchor='ls')
    # erase the centered helper text (drawn under the diamond) by redrawing bg is messy; avoid it:
    return canvas, d, y, WHITE, SOFT, DIM, accent, company, logo_path, out, logo_h, statement

def finish(canvas, d, y, WHITE, SOFT, DIM, accent, company, logo_path, out, logo_h, statement):
    cx = W / 2
    # centre diamond and hairlines between the years
    yy = y - 24
    d.line([(cx - 190, yy), (cx - 30, yy)], fill=DIM, width=2)
    d.line([(cx + 30, yy), (cx + 190, yy)], fill=DIM, width=2)
    d.polygon([(cx, yy - 14), (cx + 14, yy), (cx, yy + 14), (cx - 14, yy)], fill=accent)

    y += 110
    centered(d, y, '“The voice of East Africa. The music lives on.”', CORM_I(64), WHITE)
    y += 30
    fnt = CORM(42)
    for line in wrap(d, statement, fnt, 1760):
        y += 58
        centered(d, y, line, fnt, SOFT)

    # --- footer logo card
    logo = Image.open(logo_path).convert('RGBA')
    lw = int(logo.width * logo_h / logo.height)
    if lw > 820:
        lw = 820; logo_h2 = int(logo.height * lw / logo.width)
    else:
        logo_h2 = logo_h
    logo = logo.resize((lw, logo_h2), Image.LANCZOS)
    pad_x, pad_y = 70, 38
    cw, ch = lw + pad_x * 2, logo_h2 + pad_y * 2
    cx0, cy0 = int(cx - cw / 2), H - 110 - ch
    card = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle([cx0, cy0, cx0 + cw, cy0 + ch], radius=ch // 2, fill=(250, 249, 246, 255))
    canvas.paste(card, (0, 0), card)
    canvas.paste(logo, (cx0 + pad_x, cy0 + pad_y), logo)
    d = ImageDraw.Draw(canvas)
    # accent hairline above card
    d.line([(cx - 60, cy0 - 50), (cx + 60, cy0 - 50)], fill=accent, width=4)
    spaced(d, (cx, cy0 - 80), 'WITH DEEPEST SYMPATHY FROM', MONT(24), DIM, 10)

    # film grain
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 7, (H, W, 1))
    arr = np.clip(np.asarray(canvas).astype(float) + noise, 0, 255).astype('uint8')
    canvas = Image.fromarray(arr)
    canvas.save(out, quality=95)
    canvas.resize((1080, 1350), Image.LANCZOS).save(out.replace('.png', '_preview.jpg').replace('.jpg', '.jpg'), quality=88)

COMPANIES = [
    ('Hive Konnect', 'logo_hive.png', (22, 140, 34), 'poster_hive_konnect.png', 140,
     'Our heartfelt condolences to his family, friends, fans and the entire music fraternity. Thank you for the music, Legend. Rest in eternal peace.'),
    ('CleanWalk Shoe Spa', 'logo_cleanwalk.png', (104, 182, 230), 'poster_cleanwalk.png', 150,
     'Our heartfelt condolences to his family, friends, fans and the entire music fraternity. Thank you for the music, Legend. Rest in eternal peace.'),
    ('Saima Dyslexia Foundation Uganda', 'logo_saima.png', (245, 160, 0), 'poster_saima_dyslexia.png', 160,
     'Our heartfelt condolences to his family, friends, fans and the entire music fraternity. Thank you for the music, Legend. Rest in eternal peace.'),
]

if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for company, logo, accent, out, lh, st in COMPANIES:
        args = make(company, os.path.join(HERE, logo), accent, os.path.join(sys.argv[1], out), lh, st)
        finish(*args)
        print('made', out)
