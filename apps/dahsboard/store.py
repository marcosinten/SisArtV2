"""Número de WhatsApp al que llegan los pedidos.

Lo elige el vendedor en el panel; si nunca lo cambió se usa WHATSAPP_NUMBER del
entorno. Se lee en cada página (una consulta por clave primaria): sin caché,
para que el cambio se vea al instante en todos los procesos del servidor.
"""
import re

from django.conf import settings


def whatsapp_number():
    from .models import StoreSettings
    number = StoreSettings.objects.filter(pk=1).values_list('whatsapp_number', flat=True).first()
    return number or getattr(settings, 'WHATSAPP_NUMBER', '')


def normalize_phone(raw):
    """Deja solo los dígitos en el formato que usa wa.me (código de país, sin +).
    Un celular de Ecuador escrito como 09XXXXXXXX pasa a 5939XXXXXXXX.
    Devuelve '' si no parece un número válido."""
    digits = re.sub(r'\D', '', raw or '')
    if digits.startswith('00'):
        digits = digits[2:]
    if len(digits) == 10 and digits.startswith('09'):
        digits = '593' + digits[1:]
    return digits if 8 <= len(digits) <= 15 else ''


def pretty_phone(number):
    """593991234567 → +593 99 123 4567 (solo para mostrarlo)."""
    if number.startswith('593') and len(number) == 12:
        return f'+593 {number[3:5]} {number[5:8]} {number[8:]}'
    return f'+{number}' if number else ''
