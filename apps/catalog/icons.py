"""Iconos propios de Sisart para etiquetas y tipos de creación.

Cada clave es un <symbol id="tg-CLAVE"> de static/img/tag-icons.svg.
El vendedor elige uno de esta lista; nunca sube iconos sueltos, así todos
comparten el mismo trazo y se ven igual en iPhone, Android y escritorio.
"""

TAG_ICONS = [
    ('lazo', 'Detalle'),
    ('paleta', 'Colores'),
    ('regla', 'Tamaño'),
    ('estrella', 'Popularidad'),
    ('brote', 'Novedad'),
    ('etiqueta', 'Oferta'),
    ('aguja', 'Hecho a mano'),
    ('pincel', 'Personalizable'),
    ('regalo', 'Regalo'),
    ('hoja', 'Temporada'),
    ('corazon', 'Amor'),
    ('pastel', 'Cumpleaños'),
    ('birrete', 'Graduación'),
    ('envio', 'Envío'),
    ('infinito', 'Duradero'),
    ('diamante', 'Edición limitada'),
    ('brillo', 'Destacado'),
    ('ramo', 'Ramo'),
    ('flor', 'Flor'),
    ('oso', 'Peluche'),
    ('muneco', 'Muñequito'),
    ('tijeras', 'Manualidad'),
]

TAG_ICON_CHOICES = TAG_ICONS
TAG_ICON_KEYS = {key for key, _ in TAG_ICONS}
DEFAULT_ICON = 'lazo'
