"""Panel del vendedor: etiquetas, tipos de creación y creaciones de la tienda."""
from django.contrib import messages
from django.contrib.auth.mixins import LoginRequiredMixin
from django.db.models import Count, ProtectedError
from django.shortcuts import get_object_or_404, redirect
from django.urls import reverse_lazy
from django.views import View
from django.views.generic import CreateView, ListView, TemplateView, UpdateView

from .forms import CreationForm, CreationTypeForm, TagForm
from .models import Creation, CreationType, Tag
from .tagging import TagPickerMixin
from .views import SellerRequiredMixin


class SellerMixin(LoginRequiredMixin, SellerRequiredMixin):
    pass


# ── Etiquetas y tipos ──

class TagHubView(SellerMixin, TemplateView):
    template_name = 'catalog/tags/hub.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['tags'] = Tag.objects.annotate(uses=Count('items'))
        context['kinds'] = CreationType.objects.annotate(uses=Count('creations'))
        return context


class _IconNameMixin(SellerMixin):
    template_name = 'catalog/tags/form.html'
    success_url = reverse_lazy('catalog:tag_hub')
    noun = ''

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['noun'] = self.noun
        return context

    def form_valid(self, form):
        messages.success(self.request, f'{self.noun.capitalize()} «{form.instance.name}» guardada.'
                         if self.noun == 'etiqueta' else f'Tipo «{form.instance.name}» guardado.')
        return super().form_valid(form)


class TagCreateView(_IconNameMixin, CreateView):
    model, form_class, noun = Tag, TagForm, 'etiqueta'


class TagUpdateView(_IconNameMixin, UpdateView):
    model, form_class, noun = Tag, TagForm, 'etiqueta'


class CreationTypeCreateView(_IconNameMixin, CreateView):
    model, form_class, noun = CreationType, CreationTypeForm, 'tipo'


class CreationTypeUpdateView(_IconNameMixin, UpdateView):
    model, form_class, noun = CreationType, CreationTypeForm, 'tipo'


class _DeleteView(SellerMixin, View):
    """Borrado por POST (el botón pide confirmación antes de enviar)."""
    model = None
    success_url = reverse_lazy('catalog:tag_hub')

    def post(self, request, pk):
        obj = get_object_or_404(self.model, pk=pk)
        try:
            obj.delete()
            messages.success(request, f'«{obj}» eliminado.')
        except ProtectedError:
            messages.error(request, f'«{obj}» tiene creaciones. Cámbialas de tipo o bórralas primero.')
        return redirect(self.success_url)


class TagDeleteView(_DeleteView):
    model = Tag


class CreationTypeDeleteView(_DeleteView):
    model = CreationType


# ── Creaciones ──

class CreationListView(SellerMixin, ListView):
    template_name = 'catalog/creations/list.html'
    context_object_name = 'creations'

    def get_queryset(self):
        qs = Creation.objects.select_related('kind').prefetch_related('tags__tag')
        kind = self.request.GET.get('tipo', '')
        if kind:
            qs = qs.filter(kind__slug=kind)
        return qs

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['kinds'] = CreationType.objects.all()
        context['current_kind'] = self.request.GET.get('tipo', '')
        return context


class _CreationFormMixin(SellerMixin, TagPickerMixin):
    model = Creation
    form_class = CreationForm
    template_name = 'catalog/creations/form.html'
    success_url = reverse_lazy('catalog:creation_list')

    def get_initial(self):
        initial = super().get_initial()
        kind = CreationType.objects.filter(slug=self.request.GET.get('tipo', '')).first()
        if kind:
            initial['kind'] = kind
        return initial

    def form_valid(self, form):
        messages.success(self.request, f'«{form.instance.name}» guardada en la tienda.')
        return super().form_valid(form)


class CreationCreateView(_CreationFormMixin, CreateView):
    pass


class CreationUpdateView(_CreationFormMixin, UpdateView):
    pass


class CreationDeleteView(_DeleteView):
    model = Creation
    success_url = reverse_lazy('catalog:creation_list')
