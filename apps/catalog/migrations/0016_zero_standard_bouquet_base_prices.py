from decimal import Decimal

from django.db import migrations


def zero_standard_bouquet_base_prices(apps, schema_editor):
    BouquetSize = apps.get_model('catalog', 'BouquetSize')
    BouquetSize.objects.filter(
        code__in=('grande', 'mediano', 'pequeño')
    ).update(base_price=Decimal('0.00'))


class Migration(migrations.Migration):
    dependencies = [
        ('catalog', '0015_finalize_permanent_data'),
    ]

    operations = [
        migrations.RunPython(
            zero_standard_bouquet_base_prices,
            reverse_code=migrations.RunPython.noop,
        ),
    ]
