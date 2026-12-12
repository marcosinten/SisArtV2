from django.db import models
from apps.catalog.models import Flower, BouquetSize, Wrapper

class Bouquet(models.Model):
    user = models.ForeignKey('accounts.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='designed_bouquets')
    size = models.ForeignKey(BouquetSize, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
    total_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    # Envoltura elegida y su precio en el momento del pedido
    wrapper = models.ForeignKey(Wrapper, on_delete=models.SET_NULL, null=True, blank=True, related_name='bouquets')
    wrapper_name = models.CharField(max_length=80, blank=True, default='')
    wrapper_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)

    def __str__(self):
        owner = self.user.get_full_name() if self.user else "Invitado"
        return f"Ramo {self.size.name} ({owner}) - {self.created_at.strftime('%Y-%m-%d %H:%M')}"

class BouquetItem(models.Model):
    bouquet = models.ForeignKey(Bouquet, related_name='items', on_delete=models.CASCADE)
    flower = models.ForeignKey(Flower, on_delete=models.PROTECT)
    
    # Transformation and position data from frontend
    x = models.FloatField()
    y = models.FloatField()
    scale = models.FloatField(default=1.0)
    rotation = models.FloatField(default=0.0)
    # Color elegido en el diseñador (clave de apps/bouquet/colors.py); vacío = el de la foto
    color = models.CharField(max_length=20, blank=True, default='')
    
    # Price snapshotted at time of order
    price_snapshot = models.DecimalField(max_digits=10, decimal_places=2)

    def __str__(self):
        return f"{self.flower.name} in Bouquet {self.bouquet.id}"
