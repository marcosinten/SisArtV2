from django.db import migrations


def create_classic(apps, schema_editor):
    Wrapper = apps.get_model('catalog', 'Wrapper')
    if not Wrapper.objects.exists():
        Wrapper.objects.create(name='Clásica', price=0, order=0, is_active=True)


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [('catalog', '0017_wrapper')]
    operations = [migrations.RunPython(create_classic, noop)]
