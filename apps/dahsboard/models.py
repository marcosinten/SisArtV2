from django.db import models


class StoreSettings(models.Model):
    """Ajustes de la tienda que el vendedor cambia desde el panel (una sola fila)."""
    whatsapp_number = models.CharField(
        'Número de WhatsApp para pedidos', max_length=20, blank=True,
        help_text='Con código de país y sin el signo +, por ejemplo 593991234567.')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Ajustes de la tienda'
        verbose_name_plural = 'Ajustes de la tienda'

    def __str__(self):
        return 'Ajustes de la tienda'

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj
