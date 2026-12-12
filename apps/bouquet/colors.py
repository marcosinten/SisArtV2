"""Colores en los que se puede pedir una flor (prototipo).

Una sola fuente para el diseñador (muestras y pintado en el navegador), la
validación del pedido, el mensaje de WhatsApp y la foto que genera el servidor.
Clave estable → (nombre visible, color RGB del limpiapipas).
"""

FLOWER_COLORS = {
    'rojo': ('Rojo', (200, 28, 52)),
    'rosa': ('Rosa', (246, 140, 170)),
    'lila': ('Lila', (170, 120, 210)),
    'azul': ('Azul', (40, 95, 205)),
    'amarillo': ('Amarillo', (250, 196, 30)),
    'naranja': ('Naranja', (245, 110, 30)),
    'blanco': ('Blanco', (255, 255, 250)),
}


def color_name(key):
    entry = FLOWER_COLORS.get(key or '')
    return entry[0] if entry else ''


def palette_for_js():
    return [
        {'key': key, 'name': name, 'hex': '#%02x%02x%02x' % rgb}
        for key, (name, rgb) in FLOWER_COLORS.items()
    ]
