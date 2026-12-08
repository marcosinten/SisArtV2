"""Límite de intentos sencillo basado en la caché de Django.

Frena la fuerza bruta en el login y el envío masivo de pedidos sin depender de
servicios externos. Con la caché local cada proceso de gunicorn lleva su propia
cuenta (el límite real es como mucho el doble): suficiente para este uso.
"""
import hashlib
import time

from django.core.cache import cache


def client_ip(request):
    """IP del cliente. Detrás del proxy de Render la IP real es la última que
    añade el proxy en X-Forwarded-For (las anteriores las puede inventar el cliente)."""
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if forwarded:
        return forwarded.split(',')[-1].strip()
    return request.META.get('REMOTE_ADDR', '')


def _key(scope, ident):
    digest = hashlib.sha256(f'{scope}:{ident}'.encode()).hexdigest()[:32]
    return f'rl:{digest}'


def is_limited(scope, ident, limit, window):
    """True si `ident` ya alcanzó `limit` intentos en los últimos `window` segundos."""
    data = cache.get(_key(scope, ident))
    if not data:
        return False
    count, started = data
    return count >= limit and time.time() - started < window


def hit(scope, ident, window):
    """Suma un intento para `ident`."""
    key = _key(scope, ident)
    data = cache.get(key)
    now = time.time()
    if not data or now - data[1] >= window:
        cache.set(key, (1, now), window)
    else:
        cache.set(key, (data[0] + 1, data[1]), window)


def reset(scope, ident):
    cache.delete(_key(scope, ident))
