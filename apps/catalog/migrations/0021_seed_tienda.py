from django.db import migrations
from django.utils.text import slugify

TYPES = [('Peluches', 'oso'), ('Muñequitos', 'muneco'), ('Manualidades', 'tijeras')]
TAGS = [('Detalle', 'lazo'), ('Colores', 'paleta'), ('Tamaño', 'regla'), ('Popular', 'estrella'),
        ('Nuevo', 'brote'), ('Hecho a mano', 'aguja')]


def seed(apps, schema_editor):
    """Punto de partida para la tienda: el vendedor puede renombrarlos o borrarlos."""
    for model_name, rows in (('CreationType', TYPES), ('Tag', TAGS)):
        Model = apps.get_model('catalog', model_name)
        for order, (name, icon) in enumerate(rows):
            Model.objects.get_or_create(slug=slugify(name), defaults={'name': name, 'icon': icon, 'order': order})


class Migration(migrations.Migration):
    dependencies = [('catalog', '0020_tienda_etiquetas_creaciones')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
