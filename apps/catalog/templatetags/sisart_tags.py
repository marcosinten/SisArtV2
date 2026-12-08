from django import template

register = template.Library()


@register.filter
def cld(url, transform='f_auto,q_auto'):
    """Pide a Cloudinary una versión optimizada (formato moderno, calidad
    automática y, si se indica, tamaño). Con otras URLs no cambia nada.
    Uso: {{ flower.image.url|cld:"f_auto,q_auto,h_640" }}"""
    if not url or 'res.cloudinary.com' not in url or '/image/upload/' not in url:
        return url
    return url.replace('/image/upload/', f'/image/upload/{transform}/', 1)
