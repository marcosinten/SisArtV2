"""Etiquetas en productos (ramos, flores, creaciones): leer, guardar y servir.

Las etiquetas viven en su propia tabla (Tag) y se enlazan a cualquier producto
con TaggedItem, así un cambio de nombre o de icono se ve en todos a la vez.
"""
from django.contrib.contenttypes.models import ContentType

from .models import Tag, TaggedItem


def tag_rows(obj):
    """Filas para el selector de etiquetas del formulario del vendedor."""
    current = {}
    if obj is not None and obj.pk:
        current = {item.tag_id: item.value for item in obj.tags.all()}
    return [
        {'tag': tag, 'checked': tag.id in current, 'value': current.get(tag.id, '')}
        for tag in Tag.objects.all()
    ]


def save_tags(obj, data):
    """Guarda lo marcado en el formulario (campos tag_<id> y tagval_<id>)."""
    chosen = {}
    for tag in Tag.objects.all():
        if data.get(f'tag_{tag.id}'):
            chosen[tag.id] = ' '.join((data.get(f'tagval_{tag.id}') or '').split())[:60]
    ct = ContentType.objects.get_for_model(obj)
    TaggedItem.objects.filter(content_type=ct, object_id=obj.pk).exclude(tag_id__in=chosen).delete()
    for tag_id, value in chosen.items():
        TaggedItem.objects.update_or_create(
            tag_id=tag_id, content_type=ct, object_id=obj.pk, defaults={'value': value},
        )


def tags_payload(obj):
    """Etiquetas de un producto ya precargadas (prefetch_related('tags__tag'))."""
    return [
        {'slug': item.tag.slug, 'name': item.tag.name, 'icon': item.tag.icon, 'value': item.value}
        for item in obj.tags.all()
    ]


class TagPickerMixin:
    """Para Create/UpdateView de productos: muestra y guarda sus etiquetas."""

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['tag_rows'] = tag_rows(getattr(self, 'object', None))
        return context

    def form_valid(self, form):
        response = super().form_valid(form)
        save_tags(self.object, self.request.POST)
        return response
