"""
Quick Order API — for pre-designed products (Promotion, Service, PreDesignedBouquet)
that don't go through the custom bouquet designer.

POST /orders/quick-order/
{
    "product_type": "promotion" | "service" | "predesigned",
    "product_id": <int>,
    "guest_data": {"name": "...", "phone": "..."}  // only for guests
}
"""
import json
from django.http import JsonResponse
from django.views import View
from .validation import BadRequest, clean_guest, clean_int, count_order, order_rate_limited
from decimal import Decimal
import uuid

from apps.orders.models import Order
from apps.orders.services import item_photo_url, order_photo_page_url, order_track_url
from apps.bouquet.models import Bouquet, BouquetItem
from apps.catalog.models import Creation, Promotion, Service, PreDesignedBouquet, BouquetSize


class QuickOrderCreateView(View):
    """Compra rápida de un producto del catálogo. Protegido por CSRF y con
    límite de pedidos por IP."""

    def post(self, request, *args, **kwargs):
        if order_rate_limited(request):
            return JsonResponse({'error': 'Has enviado muchos pedidos seguidos. Espera unos minutos.'}, status=429)
        try:
            data = json.loads(request.body)
            if not isinstance(data, dict):
                raise ValueError
        except (json.JSONDecodeError, ValueError, UnicodeDecodeError):
            return JsonResponse({'error': 'JSON inválido'}, status=400)

        user = request.user if request.user.is_authenticated else None
        product_type = data.get('product_type')
        try:
            product_id = clean_int(data.get('product_id'), 'producto', minimum=1)
            quantity = clean_int(data.get('quantity', 1), 'cantidad', minimum=1, maximum=50)
            guest_data = None if user else clean_guest(data.get('guest_data'))
        except BadRequest as exc:
            return JsonResponse({'error': str(exc)}, status=400)

        if not user and not guest_data:
            return JsonResponse({'error': 'Se requieren datos de invitado o estar logueado.'}, status=400)

        if not product_type or not product_id:
            return JsonResponse({'error': 'Faltan campos requeridos (product_type, product_id).'}, status=400)

        if quantity < 1:
            return JsonResponse({'error': 'La cantidad debe ser al menos 1.'}, status=400)

        # Resolve product
        try:
            if product_type == 'promotion':
                product = Promotion.objects.get(id=product_id, is_active=True)
                name = product.name
                price = product.price
                image_field = product.image
                description = ""
                note = f"Promoción: {product.name}"
            elif product_type == 'predesigned':
                product = PreDesignedBouquet.objects.get(id=product_id, is_active=True)
                if product.stock < quantity:
                    return JsonResponse({'error': f'Lo sentimos, soló tenemos {product.stock} unidades de "{product.name}" disponibles.'}, status=400)
                # Removed: product.stock -= quantity; product.save()
                name = product.name
                price = product.price
                image_field = product.image
                description = product.description
                note = f"Ramo Pre-diseñado: {product.name}"
            elif product_type == 'creation':
                product = Creation.objects.select_related('kind').get(id=product_id, is_active=True)
                if product.stock < quantity:
                    disponible = f'solo quedan {product.stock}' if product.stock else 'no quedan unidades'
                    return JsonResponse({'error': f'Lo sentimos, {disponible} de "{product.name}".'}, status=400)
                name = product.name
                price = product.price
                image_field = product.image
                description = product.description
                note = f"{product.kind.name}: {product.name}"
            elif product_type == 'service':
                product = Service.objects.get(id=product_id, is_active=True)
                # Some services might not be "countable" or have stock, but let's assume they might.
                # If service lacks a stock field or works differently here, this handles stock > 0 loosely.
                if hasattr(product, 'stock') and product.stock < quantity:
                    return JsonResponse({'error': f'Lo sentimos, no hay disponibilidad suficiente para el servicio "{product.title}".'}, status=400)
                name = product.title
                price = product.price
                image_field = product.image
                description = product.description
                note = f"Servicio: {product.title}"
            else:
                return JsonResponse({'error': 'Tipo de producto no válido.'}, status=400)
        except (Promotion.DoesNotExist, PreDesignedBouquet.DoesNotExist, Service.DoesNotExist, Creation.DoesNotExist):
            return JsonResponse({'error': 'Producto no encontrado o no disponible.'}, status=404)

        # Create a minimal placeholder bouquet (required by Order model)
        size_qs = (getattr(product, 'size', None) if product_type == 'predesigned' else None) or BouquetSize.objects.first()
        if not size_qs:
            return JsonResponse({'error': 'No hay tamaños de ramo configurados en el sistema.'}, status=500)

        # Calculate Discount
        from apps.discounts.services import get_discounted_price_info
        disc_info = get_discounted_price_info(product)
        
        unit_price = disc_info['final_price']
        total_order_amount = unit_price * quantity
        total_discount = disc_info['discount_amount'] * quantity
        original_total = disc_info['original_price'] * quantity

        bouquet = Bouquet.objects.create(size=size_qs, user=user, total_price=original_total)

        order = Order.objects.create(
            user=user,
            guest_name=guest_data.get('name') if guest_data else None,
            guest_email=guest_data.get('email') if guest_data else None,
            guest_phone=guest_data.get('phone', '') if guest_data else None,
            bouquet=bouquet,
            item_type=product_type,
            item_name=name,
            item_id=product_id,
            item_description=description,
            quantity=quantity,
            total_amount=original_total,
            discount_amount=total_discount,
            final_amount=total_order_amount,
        )

        # Copia propia de la foto: si el pedido se borra, no se lleva la del catálogo
        if image_field and image_field.name:
            try:
                import os
                from django.core.files.base import ContentFile
                with image_field.open('rb') as fh:
                    data = fh.read()
                order.item_image.save(os.path.basename(image_field.name), ContentFile(data), save=True)
            except Exception:
                pass

        # WhatsApp message (friendly, from client to seller)
        client_name = user.get_full_name() if user else (guest_data.get('name', 'Invitado') if guest_data else 'Invitado')
        
        size_name = product.size.name if product_type == 'predesigned' and hasattr(product, 'size') and product.size else ''
        size_line = f"\n  Tamaño: {size_name}" if size_name else ''

        # Enlace a la foto del producto, para que el vendedor vea cuál le piden
        has_photo = bool(item_photo_url(request, order, image_field))
        photo_line = (f"Foto: {order_photo_page_url(request, order)}\n\n" if has_photo
                      else f"Seguimiento: {order_track_url(request, order)}\n\n")

        whatsapp_msg = (
            f"Hola, soy {client_name} y me gustaría confirmar mi pedido.\n\n"
            f"*{note}*{size_line}\n"
            f"  Cantidad: {quantity}\n"
            f"  Total: ${total_order_amount:.2f}\n\n"
            f"{photo_line}"
            f"Mi número de pedido es el *#{order.id}*. ¿Me podrías confirmar el pedido, por favor?"
        )

        count_order(request)
        return JsonResponse({
            'id': order.id,
            'status': 'success',
            'whatsapp_message': whatsapp_msg,
            'tracking_token': str(order.tracking_token),
            'total': float(total_order_amount),
        }, status=201)
