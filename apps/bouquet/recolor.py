"""Pinta los pétalos de una flor (foto sin fondo) de otro color.

Mismo método que el diseñador (static/bouquet/js/flower-color.js):
- Pétalos = todo lo visible que no es tallo/hojas verdes ni gris oscuro de tallo.
- El color nuevo se modula con la luz y sombra de la foto, así se conserva la
  textura del limpiapipas. Solo usa Pillow (sin numpy) con tablas por canal.
"""
from PIL import Image, ImageChops, ImageFilter

from .colors import FLOWER_COLORS


def _band(channel, lo, hi):
    """Máscara 255 donde lo <= valor <= hi (canal 0-255)."""
    return channel.point(lambda v: 255 if lo <= v <= hi else 0)


def petal_mask(img):
    rgba = img.convert('RGBA')
    alpha = rgba.getchannel('A').point(lambda v: 255 if v > 12 else 0)
    h, s, v = rgba.convert('RGB').convert('HSV').split()
    green = ImageChops.multiply(_band(h, 43, 120), _band(s, 64, 255))           # tallo y hojas
    dark_grey = ImageChops.multiply(_band(s, 0, 92), _band(v, 0, 140))           # tallo gris oscuro
    not_stem = ImageChops.invert(ImageChops.lighter(green, dark_grey))
    mask = ImageChops.multiply(alpha, not_stem)
    return mask.filter(ImageFilter.GaussianBlur(0.8))


def _luts(rgb, ref):
    t = [c / 255 for c in rgb]
    white = min(t) > 0.85
    luts = [[], [], []]
    for v in range(256):
        shade = min(v / ref, 1.25) if ref else 0
        for i in range(3):
            if white:
                col = min(1.0, 0.18 + 0.8 * shade) * t[i]
            else:
                base = min(1.0, t[i] * shade)
                col = base + (1 - base) * max(0.0, min(1.0, shade - 1)) * 0.6
            luts[i].append(int(max(0, min(255, round(col * 255)))))
    return luts


def recolor(img, color_key):
    """Devuelve la imagen con los pétalos del color pedido (o la original)."""
    entry = FLOWER_COLORS.get(color_key or '')
    if not entry:
        return img
    rgba = img.convert('RGBA')
    mask = petal_mask(rgba)
    lum = rgba.convert('L')
    hist = lum.histogram(mask.point(lambda v: 255 if v > 127 else 0))
    total = sum(hist)
    if not total:
        return img
    # Percentil 75 del brillo de los pétalos: el "tono medio" del limpiapipas
    acc, ref = 0, 255
    for value, count in enumerate(hist):
        acc += count
        if acc >= total * 0.75:
            ref = max(value, 1)
            break
    lr, lg, lb = _luts(entry[1], ref)
    painted = Image.merge('RGB', (lum.point(lr), lum.point(lg), lum.point(lb))).convert('RGBA')
    painted.putalpha(rgba.getchannel('A'))
    return Image.composite(painted, rgba, mask)
