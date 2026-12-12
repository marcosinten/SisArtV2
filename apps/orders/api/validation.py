"""Validación común de las APIs de pedidos (diseñador y compra rápida)."""
import math

from config import ratelimit

ORDER_WINDOW = 10 * 60   # 10 minutos
ORDER_LIMIT = 10         # pedidos por IP en esa ventana
MAX_FLOWERS = 60


class BadRequest(ValueError):
    """Error de datos del cliente: el mensaje se puede mostrar al usuario."""


def order_rate_limited(request):
    return ratelimit.is_limited('order', ratelimit.client_ip(request), ORDER_LIMIT, ORDER_WINDOW)


def count_order(request):
    ratelimit.hit('order', ratelimit.client_ip(request), ORDER_WINDOW)


def clean_guest(guest_data):
    """Datos del invitado: nombre obligatorio (1-100 caracteres)."""
    if guest_data is None:
        return None
    if not isinstance(guest_data, dict):
        raise BadRequest('Datos de invitado no válidos.')
    name = str(guest_data.get('name') or '').strip()
    if not name:
        raise BadRequest('Escribe tu nombre para enviar el pedido.')
    if len(name) > 100:
        raise BadRequest('El nombre es demasiado largo (máximo 100 caracteres).')
    phone = str(guest_data.get('phone') or '').strip()[:20]
    email = str(guest_data.get('email') or '').strip()[:254] or None
    return {'name': name, 'phone': phone, 'email': email}


def clean_int(value, field, minimum=None, maximum=None):
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise BadRequest(f'Valor no válido en «{field}».')
    if (minimum is not None and number < minimum) or (maximum is not None and number > maximum):
        raise BadRequest(f'Valor fuera de rango en «{field}».')
    return number


def clean_float(value, field, minimum, maximum, default=None):
    if value is None and default is not None:
        return default
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise BadRequest(f'Valor no válido en «{field}».')
    if not math.isfinite(number):
        raise BadRequest(f'Valor no válido en «{field}».')
    return max(minimum, min(maximum, number))


def clean_color(value):
    from apps.bouquet.colors import FLOWER_COLORS
    if value in (None, ''):
        return ''
    if not isinstance(value, str) or value not in FLOWER_COLORS:
        raise BadRequest('Ese color de flor no está disponible.')
    return value


def clean_flowers(flowers):
    if not isinstance(flowers, list) or not flowers:
        raise BadRequest('Tu ramo no tiene flores.')
    if len(flowers) > MAX_FLOWERS:
        raise BadRequest(f'Un ramo puede tener como máximo {MAX_FLOWERS} flores.')
    cleaned = []
    for item in flowers:
        if not isinstance(item, dict):
            raise BadRequest('Datos de flores no válidos.')
        cleaned.append({
            'flower_id': clean_int(item.get('flower_id'), 'flor', minimum=1),
            'x': clean_float(item.get('x'), 'posición', -50, 150),
            'y': clean_float(item.get('y'), 'posición', -50, 150),
            'scale': clean_float(item.get('scale'), 'tamaño', 0.1, 5, default=1.0),
            'rotation': clean_float(item.get('rotation'), 'giro', -720, 720, default=0.0),
            'color': clean_color(item.get('color')),
        })
    return cleaned


def clean_wrap_data(wrap_data):
    if not isinstance(wrap_data, dict):
        return None
    color = str(wrap_data.get('color') or '').strip()
    if not (len(color) == 7 and color.startswith('#') and all(c in '0123456789abcdefABCDEF' for c in color[1:])):
        color = '#e8dfcc'
    return {
        'color': color,
        'scale': clean_float(wrap_data.get('scale'), 'envoltura', 0.3, 3, default=1.0),
        'x': clean_float(wrap_data.get('x'), 'envoltura', -500, 500, default=0.0),
        'y': clean_float(wrap_data.get('y'), 'envoltura', -500, 500, default=0.0),
        'layout': 'mobile' if wrap_data.get('layout') == 'mobile' else 'desktop',
        'box': _clean_box(wrap_data.get('box')),
        'stage_w': clean_float(wrap_data.get('stage_w'), 'lienzo', 0, 3000, default=0.0),
        'stage_h': clean_float(wrap_data.get('stage_h'), 'lienzo', 0, 3000, default=0.0),
    }


def _clean_box(box):
    """Posición real de la envoltura en el lienzo (en % del lienzo), para que
    la foto del pedido coincida con lo que el cliente vio en pantalla."""
    if not isinstance(box, dict):
        return None
    try:
        cleaned = {
            'x': clean_float(box.get('x'), 'envoltura', -100, 100),
            'y': clean_float(box.get('y'), 'envoltura', -100, 100),
            'w': clean_float(box.get('w'), 'envoltura', 10, 300),
            'h': clean_float(box.get('h'), 'envoltura', 10, 300),
        }
    except BadRequest:
        return None
    return cleaned
