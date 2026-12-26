#!/usr/bin/env python3
"""Genera el logo de Calendario de suscripciones en todos sus tamanos.

Diseno: hoja de calendario blanca con anillas metalicas (como el
calendario de la app) sobre degradado azul -> indigo (el azul de la
app), un euro grande en tinta oscura y una insignia verde con flecha
circular: el cobro que se repite. Sin texto diminuto ni marcas.

Uso:  python3 scripts/generate-logo.py
Escribe en resources/ (fuente para Android via @capacitor/assets),
public/ (web/PWA/iPhone) y refresca las copias de www/ si existe.
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math
import os

SS = 4                 # supersampling
S = 1024 * SS          # lienzo de trabajo
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient_bg(size, c1=(10, 132, 255), c2=(94, 92, 230)):
    """Degradado diagonal azul de la app (#0a84ff) -> indigo."""
    small = Image.new("RGB", (256, 256))
    px = small.load()
    for y in range(256):
        for x in range(256):
            px[x, y] = lerp(c1, c2, (x + y) / 510)
    return small.resize((size, size), Image.BICUBIC).convert("RGBA")


def ring(img, cx, y0, y1, w):
    """Anilla metalica vertical (degradado como .calendar-ring de la app)."""
    stops = [(0.0, (143, 143, 156)), (0.38, (232, 232, 239)),
             (0.62, (169, 169, 182)), (1.0, (111, 111, 125))]
    row = Image.new("RGBA", (w, 1))
    px = row.load()
    for x in range(w):
        t = x / max(w - 1, 1)
        for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
            if t0 <= t <= t1:
                px[x, 0] = lerp(c0, c1, (t - t0) / (t1 - t0)) + (255,)
                break
    grad = row.resize((w, y1 - y0))
    mask = Image.new("L", (w, y1 - y0), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, y1 - y0 - 1], w // 2, fill=255)
    img.paste(grad, (cx - w // 2, y0), mask)
    ImageDraw.Draw(img).rounded_rectangle(
        [cx - w // 2, y0, cx + w // 2 - 1, y1 - 1], w // 2,
        outline=(20, 20, 28, 70), width=max(2, SS))


def repeat_arrow(d, cx, cy, r, width):
    """Flecha circular blanca de 'se repite', punta arriba a la derecha."""
    d.arc([cx - r, cy - r, cx + r, cy + r], start=-30, end=270,
          fill=(255, 255, 255, 255), width=width)
    ang = math.radians(270)               # extremo superior del arco
    ex, ey = cx + r * math.cos(ang), cy + r * math.sin(ang)
    tx, ty = -math.sin(ang), math.cos(ang)  # tangente en sentido horario
    nx, ny = math.cos(ang), math.sin(ang)
    tip = (ex + tx * width * 1.2, ey + ty * width * 1.2)
    b1 = (ex + nx * width * 1.05 - tx * width * 0.4,
          ey + ny * width * 1.05 - ty * width * 0.4)
    b2 = (ex - nx * width * 1.05 - tx * width * 0.4,
          ey - ny * width * 1.05 - ty * width * 0.4)
    d.polygon([tip, b1, b2], fill=(255, 255, 255, 255))


def motif():
    """Hoja + anillas + euro + insignia sobre transparente (lienzo S)."""
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    u = SS

    def X(v):
        return v * u

    shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [X(222), X(292), X(802), X(862)], X(72), fill=(10, 10, 40, 110))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(X(18))))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([X(240), X(286), X(820), X(856)], X(72),
                        fill=(233, 226, 210, 255))          # hoja trasera
    d.rounded_rectangle([X(222), X(268), X(802), X(838)], X(72),
                        fill=(253, 253, 248, 255))          # hoja principal
    for i, cx in enumerate([332, 422, 512, 602, 692]):      # dias, uno marcado
        col = (10, 132, 255, 255) if i == 2 else (216, 210, 196, 255)
        r = X(17) if i == 2 else X(14)
        d.ellipse([X(cx) - r, X(392) - r, X(cx) + r, X(392) + r], fill=col)
    font = ImageFont.truetype(FONT, X(380))
    d.text((X(500), X(612)), "€", font=font, fill=(20, 20, 28, 255), anchor="mm")
    for cx in [322, 417, 512, 607, 702]:                    # anillas
        d.ellipse([X(cx - 15), X(296), X(cx + 15), X(326)], fill=(20, 20, 28, 38))
        ring(img, X(cx), X(178), X(332), X(50))
    d = ImageDraw.Draw(img)
    bcx, bcy, br = X(786), X(796), X(116)                   # insignia verde
    d.ellipse([bcx - br - X(13), bcy - br - X(13),
               bcx + br + X(13), bcy + br + X(13)], fill=(255, 255, 255, 255))
    d.ellipse([bcx - br, bcy - br, bcx + br, bcy + br], fill=(48, 209, 88, 255))
    repeat_arrow(d, bcx, bcy, X(58), X(30))
    return img


MOTIF = motif()


def placed(scale):
    """Motivo escalado y centrado por su caja en un lienzo S transparente."""
    bbox = MOTIF.getbbox()
    layer = MOTIF.crop(bbox)
    n = (round(layer.width * scale), round(layer.height * scale))
    layer = layer.resize(n, Image.LANCZOS)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.alpha_composite(layer, ((S - n[0]) // 2, (S - n[1]) // 2))
    return out


def full(motif_scale=1.0):
    """Icono completo 1024: degradado + motivo.
    motif_scale 1 = tal cual; <1 lo mete en la zona segura (maskable)."""
    img = gradient_bg(S)
    img.alpha_composite(MOTIF if motif_scale == 1.0 else placed(motif_scale))
    return img.resize((1024, 1024), Image.LANCZOS)


def rounded(img1024, size, radius_frac=0.225):
    """Recorte de esquinas redondeadas con transparencia (favicon, PWA any)."""
    img = img1024.resize((size, size), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size * SS, size * SS), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size * SS - 1, size * SS - 1], round(size * SS * radius_frac), fill=255)
    img.putalpha(mask.resize((size, size), Image.LANCZOS))
    return img


def splash(dark=False):
    """2732x2732: icono redondeado centrado sobre el fondo de la app."""
    bg = (10, 10, 18, 255) if dark else (246, 239, 230, 255)  # --bg claro/oscuro
    img = Image.new("RGBA", (2732, 2732), bg)
    icon = rounded(full(), 980)
    img.alpha_composite(icon, ((2732 - 980) // 2, (2732 - 980) // 2))
    return img.convert("RGB")


def save(img, *parts):
    path = os.path.join(APP, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    print(" ", os.path.relpath(path, APP), img.size, img.mode)


def main():
    icon = full()                       # 1024 completo
    maskable = full(0.88)               # motivo en zona segura del 80%
    foreground = placed(0.95).resize((1024, 1024), Image.LANCZOS)
    background = gradient_bg(1024)

    print("resources/ (Android, @capacitor/assets):")
    save(icon.convert("RGB"), "resources", "icon.png")           # fuente/logo
    save(icon.convert("RGB"), "resources", "icon-only.png")      # legacy mipmap
    save(foreground, "resources", "icon-foreground.png")         # adaptive fg
    save(background.convert("RGB"), "resources", "icon-background.png")
    save(splash(), "resources", "splash.png")
    save(splash(dark=True), "resources", "splash-dark.png")

    print("public/ (web, PWA, iPhone):")
    save(rounded(icon, 192), "public", "icons", "icon-192.png")
    save(rounded(icon, 512), "public", "icons", "icon-512.png")
    save(maskable.resize((512, 512), Image.LANCZOS).convert("RGB"),
         "public", "icons", "icon-maskable-512.png")
    save(icon.resize((180, 180), Image.LANCZOS).convert("RGB"),
         "public", "apple-touch-icon.png")
    save(rounded(icon, 64), "public", "favicon.png")

    if os.path.isdir(os.path.join(APP, "www")):
        print("www/ (copias de la build actual):")
        for src, dst in [
                (("public", "icons", "icon-192.png"), ("www", "icons", "icon-192.png")),
                (("public", "icons", "icon-512.png"), ("www", "icons", "icon-512.png")),
                (("public", "icons", "icon-maskable-512.png"),
                 ("www", "icons", "icon-maskable-512.png")),
                (("public", "apple-touch-icon.png"), ("www", "apple-touch-icon.png")),
                (("public", "favicon.png"), ("www", "favicon.png"))]:
            save(Image.open(os.path.join(APP, *src)), *dst)


if __name__ == "__main__":
    main()
