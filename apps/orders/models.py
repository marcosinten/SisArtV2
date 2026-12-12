from django.db import models
from django.conf import settings
from apps.bouquet.models import Bouquet
from apps.discounts.models import Coupon
import uuid

class Order(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pendiente'),
        ('confirmed', 'Anticipo pagado'),
        ('preparing', 'En Preparación'),
        ('ready', 'Listo para Entrega'),
        ('delivered', 'Entregado'),
        ('cancelled', 'Cancelado'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='orders'
    )
    # Guest data if user is not logged in
    guest_name = models.CharField(max_length=100, null=True, blank=True)
    guest_email = models.EmailField(null=True, blank=True)
    guest_phone = models.CharField(max_length=20, null=True, blank=True)
    
    # Guest and Auth Order Tracking and Image
    tracking_token = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    bouquet_image = models.ImageField(upload_to='orders/bouquets/', null=True, blank=True)
    
    # Optional fields to identify the ordered product (for quick orders like Services, Promotions)
    item_type = models.CharField(max_length=50, null=True, blank=True)
    item_name = models.CharField(max_length=200, null=True, blank=True)
    item_id = models.PositiveIntegerField(null=True, blank=True) # ID of the Promotion, Service or PreDesignedBouquet
    item_description = models.TextField(null=True, blank=True)
    item_image = models.ImageField(upload_to='orders/items/', null=True, blank=True)
    quantity = models.PositiveIntegerField('cantidad', default=1)

    bouquet = models.OneToOneField(Bouquet, on_delete=models.CASCADE)
    coupon = models.ForeignKey(Coupon, on_delete=models.SET_NULL, null=True, blank=True)
    
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    final_amount = models.DecimalField(max_digits=10, decimal_places=2)
    
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.__original_status = self.status

    def save(self, *args, **kwargs):
        is_new = self._state.adding
        changed = is_new or self.status != self.__original_status
        super().save(*args, **kwargs)   # aquí corre la señal de stock, que compara con el estado anterior
        if changed:
            # Cada cambio de estado queda con su hora: la línea de seguimiento la muestra
            OrderStatusEvent.objects.create(order=self, status=self.status)
        # El estado guardado pasa a ser el de referencia: un segundo save() no vuelve a mover el stock
        self.__original_status = self.status

    def refresh_from_db(self, *args, **kwargs):
        super().refresh_from_db(*args, **kwargs)
        self.__original_status = self.status   # lo recargado es lo que hay guardado

    @property
    def original_status(self):
        return self.__original_status

    def __str__(self):
        return f"Pedido #{self.id} - {self.status}"


class OrderStatusEvent(models.Model):
    """Cuándo pasó un pedido a cada estado (para la línea de seguimiento)."""
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='status_events')
    status = models.CharField(max_length=20, choices=Order.STATUS_CHOICES)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']

    def __str__(self):
        return f"Pedido #{self.order_id} → {self.status}"
