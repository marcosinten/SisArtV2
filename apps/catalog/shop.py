"""Tienda: una sola pantalla con todo lo que vende Sisart.

Reúne ramos del catálogo, flores, ofertas y creaciones (peluches, muñequitos,
manualidades…) en una lista común que la plantilla pinta como tarjetas y que la
ficha (product-sheet.js) abre sin salir de la página.
"""
from django.views.generic import TemplateView

from apps.discounts.services import get_discounted_price_info

from .models import Creation, CreationType, Flower, PortfolioItem, PreDesignedBouquet, Promotion, Tag
from .tagging import tags_payload


def _money(value):
    return f'{value:.2f}'


def product_entry(obj, *, kind, group, label, order_type, desc='', stock=None, cta='order'):
    """Datos de una tarjeta y de su ficha. Igual para cualquier tipo de producto."""
    disc = get_discounted_price_info(obj)
    image = getattr(obj, 'image', None)
    return {
        'key': f'{kind}-{obj.pk}',
        'id': obj.pk,
        'kind': kind,
        'group': group,
        'label': label,
        'order_type': order_type,
        'cta': cta,
        'name': obj.name,
        'desc': desc,
        'price': _money(disc['final_price']),
        'old_price': _money(disc['original_price']) if disc['has_discount'] else '',
        'discount': disc['discount_label'] if disc['has_discount'] else '',
        'image': image.url if image else '',
        'stock': stock,
        'tags': tags_payload(obj) if hasattr(obj, 'tags') else [],
    }


def encargo_entry(item):
    """Manualidad del portafolio: no tiene precio fijo, se consulta por WhatsApp."""
    return {
        'key': f'encargo-{item.pk}', 'id': item.pk, 'kind': 'encargo', 'group': 'encargos',
        'label': 'Por encargo', 'order_type': '', 'cta': 'ask',
        'name': 'Creación con limpiapipas',
        'ref': item.title or f'#{item.pk}',   # el título del portafolio es interno: solo va en el WhatsApp
        'desc': 'La hacemos por encargo, a tu gusto. Escríbenos por WhatsApp y te contamos el precio y cuándo estaría lista.',
        'price': '', 'old_price': '', 'discount': '',
        'image': item.image.url if item.image else '', 'stock': None, 'tags': [],
    }


def encargo_products():
    return [encargo_entry(i) for i in PortfolioItem.objects.filter(is_active=True) if i.image]


def shop_products():
    products = []
    for b in PreDesignedBouquet.objects.filter(is_active=True).select_related('size').prefetch_related('tags__tag').order_by('-id'):
        products.append(product_entry(
            b, kind='ramo', group='ramos', label=f'Ramo {b.size.name.lower()}' if b.size else 'Ramo',
            order_type='predesigned', desc=b.description, stock=b.stock))
    for c in Creation.objects.filter(is_active=True).select_related('kind').prefetch_related('tags__tag'):
        products.append(product_entry(
            c, kind='creacion', group=c.kind.slug, label=c.kind.name,
            order_type='creation', desc=c.description, stock=c.stock))
    for p in Promotion.objects.filter(is_active=True):
        products.append(product_entry(p, kind='oferta', group='ofertas', label=p.label or 'Oferta', order_type='promotion'))
    for f in Flower.objects.filter(is_active=True).prefetch_related('tags__tag').order_by('-is_featured', 'tier', 'name'):
        products.append(product_entry(
            f, kind='flor', group='flores', label=f'Flor {f.get_tier_display().lower()}', order_type='flower',
            desc='Hecha a mano con limpiapipas. Úsala en tu ramo desde el diseñador.', cta='design'))
    products += encargo_products()
    return products


class ShopView(TemplateView):
    template_name = 'catalog/shop.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        products = shop_products()
        present = {p['group'] for p in products}

        groups = [{'slug': 'ramos', 'name': 'Ramos', 'icon': 'ramo'}]
        groups += [{'slug': k.slug, 'name': k.name, 'icon': k.icon} for k in CreationType.objects.all()]
        groups += [{'slug': 'ofertas', 'name': 'Ofertas', 'icon': 'etiqueta'},
                   {'slug': 'flores', 'name': 'Flores', 'icon': 'flor'},
                   {'slug': 'encargos', 'name': 'Por encargo', 'icon': 'brillo'}]
        context['groups'] = [g for g in groups if g['slug'] in present]

        used = {t['slug'] for p in products for t in p['tags']}
        context['tags'] = [t for t in Tag.objects.all() if t.slug in used]
        context['products'] = products
        return context
