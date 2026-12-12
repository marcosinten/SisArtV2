from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from django.db import transaction
from .models import Order
from apps.catalog.models import Creation, Flower, PreDesignedBouquet

@receiver(post_save, sender=Order)
def handle_stock_on_status_change(sender, instance, created, **kwargs):
    """
    Automatically manage stock based on order status changes.
    - Confirmed: Decrement stock.
    - Cancelled (from a previously confirmed/active state): Restore stock.
    """
    if created and instance.status == 'pending':
        # Stock is not managed at creation for pending orders
        return

    old_status = instance.original_status
    new_status = instance.status

    if old_status == new_status:
        return

    # Statuses that imply stock is consumed
    ACTIVE_STATUSES = ['confirmed', 'preparing', 'ready', 'delivered']
    
    # Pendiente → Entregado (sin pasar por Confirmado) también consume stock;
    # volver a Pendiente o Cancelado desde un estado activo lo devuelve.
    was_used = old_status in ACTIVE_STATUSES
    is_used = new_status in ACTIVE_STATUSES
    if was_used == is_used:
        return
    with transaction.atomic():
        _update_stock(instance, decrement=is_used)

def _update_stock(order, decrement=True):
    """
    Helper to increment/decrement inventory.
    Handles custom bouquets (flowers) and pre-designed products.
    """
    multiplier = -1 if decrement else 1
    
    # Custom Bouquet: Flowers stock
    if order.bouquet and order.bouquet.items.exists():
        for item in order.bouquet.items.all():
            flower = item.flower
            flower.stock = max(0, flower.stock + multiplier)
            flower.save()
            
    # Creaciones de la tienda (peluches, muñequitos…)
    if order.item_type == 'creation' and order.item_id:
        product = Creation.objects.filter(id=order.item_id).first()
        if product:
            product.stock = max(0, product.stock + multiplier * (order.quantity or 1))
            product.save(update_fields=['stock'])

    # Pre-designed product: Bouquet stock
    if order.item_type == 'predesigned' and order.item_id:
        try:
            product = PreDesignedBouquet.objects.get(id=order.item_id)
            # Find quantity if stored, otherwise default to 1 for now
            # (Order model currently doesn't store quantity, assuming 1 for predesigned card clicks)
            # Note: quick_order logic used quantity=1 as default
            qty = order.quantity or 1
            product.stock = max(0, product.stock + multiplier * qty)
            product.save(update_fields=['stock'])
        except PreDesignedBouquet.DoesNotExist:
            pass


@receiver(post_delete, sender=Order)
def delete_order_images(sender, instance, **kwargs):
    """Al borrar un pedido, borra también sus fotos del almacenamiento
    (Cloudinary en producción), para no dejar archivos huérfanos."""
    for field in (instance.bouquet_image, instance.item_image):
        # Pedidos antiguos guardaban la MISMA foto del producto del catálogo:
        # solo se borra lo que es del pedido (carpeta orders/)
        if field and field.name and 'orders/' in field.name:
            try:
                field.storage.delete(field.name)
            except Exception:
                pass
