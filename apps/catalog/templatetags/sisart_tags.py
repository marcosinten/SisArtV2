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


@register.simple_tag
def tag_icon(key, extra_class=''):
    """Icono propio de etiqueta: {% tag_icon tag.icon %}"""
    from django.templatetags.static import static
    from django.utils.html import format_html
    from apps.catalog.icons import DEFAULT_ICON, TAG_ICON_KEYS
    key = key if key in TAG_ICON_KEYS else DEFAULT_ICON
    return format_html(
        '<svg class="tg-icon {}" aria-hidden="true" focusable="false"><use href="{}#tg-{}"></use></svg>',
        extra_class, static('img/tag-icons.svg'), key,
    )
