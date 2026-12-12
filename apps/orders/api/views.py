import json
import logging

from django.core.exceptions import ValidationError
from django.http import JsonResponse
from django.views import View

from apps.orders.services import create_order, design_photo_url
from .validation import (BadRequest, clean_flowers, clean_guest, clean_int, clean_wrap_data,
                         count_order, order_rate_limited)

logger = logging.getLogger(__name__)


class OrderCreateView(View):
    """Crea el pedido de un ramo del diseñador. Protegido por CSRF (el
    diseñador envía X-CSRFToken) y con límite de pedidos por IP."""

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
        try:
            guest_data = None if user else clean_guest(data.get('guest_data'))
            if not user and not guest_data:
                raise BadRequest('Se requieren datos de invitado o estar logueado.')
            size_code = str(data.get('size_id') or '')[:50]
            flowers_data = clean_flowers(data.get('flowers'))
            wrap_data = clean_wrap_data(data.get('wrap_data'))
            wrapper_id = data.get('wrapper_id')
            wrapper_id = None if wrapper_id in (None, '') else clean_int(wrapper_id, 'envoltura', minimum=1)
            coupon_code = str(data.get('coupon_code') or '')[:50] or None
        except BadRequest as exc:
            return JsonResponse({'error': str(exc)}, status=400)

        try:
            order, whatsapp_msg = create_order(
                request,
                user=user,
                guest_data=guest_data,
                size_code=size_code,
                flowers_data=flowers_data,
                wrap_data=wrap_data,
                coupon_code=coupon_code,
                wrapper_id=wrapper_id
            )
        except ValidationError as e:
            return JsonResponse({'error': str(e.message) if hasattr(e, 'message') else '; '.join(e.messages)}, status=400)
        except Exception:
            logger.exception('Error al crear el pedido')
            return JsonResponse({'error': 'No se pudo crear el pedido. Inténtalo de nuevo en unos minutos.'}, status=500)

        count_order(request)
        return JsonResponse({
            'id': order.id,
            'status': 'success',
            'whatsapp_message': whatsapp_msg,
            'tracking_token': order.tracking_token,
            'total': float(order.final_amount),
            'photo_url': design_photo_url(request, order),
        }, status=201)
