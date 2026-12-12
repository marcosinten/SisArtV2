from apps.bouquet.colors import palette_for_js
from django.contrib import messages
from django.db.models import Count, Q
from django.utils.http import url_has_allowed_host_and_scheme
from django.shortcuts import get_object_or_404, redirect
from django.views import View
from django.views.generic import TemplateView, ListView, DetailView, DeleteView
from django.urls import reverse_lazy
from django.contrib.auth.mixins import LoginRequiredMixin
from apps.catalog.models import Flower, BouquetSize, Wrapper
from apps.catalog.views import SellerRequiredMixin
from .models import Bouquet

class BouquetDesignView(TemplateView):
    template_name = 'bouquet/designer.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['flowers'] = Flower.objects.filter(is_active=True).order_by('id')
        context['sizes'] = BouquetSize.objects.all()
        context['wrappers'] = Wrapper.objects.filter(is_active=True)
        context['flower_colors'] = palette_for_js()
        # Pasar whatsapp_number si existe en settings
        from django.conf import settings
        context['whatsapp_number'] = getattr(settings, 'WHATSAPP_NUMBER', '')
        return context

# Estados del pedido vistos desde el ramo: lo que el vendedor necesita saber
DELETABLE = ('pending', 'delivered', 'cancelled')   # sin stock comprometido sin entregar
STATE_FILTERS = {
    'no-entregado': ~Q(order__status__in=('delivered', 'cancelled')),
    'entregado': Q(order__status='delivered'),
    'cancelado': Q(order__status='cancelled'),
}


def designs_queryset(params):
    """Ramos armados en el diseñador, con los filtros de búsqueda, tamaño y estado.
    Los pedidos rápidos de la tienda guardan su tipo en item_type y no son diseños."""
    qs = (Bouquet.objects.select_related('size', 'user', 'order')
          .filter(Q(order__item_type__isnull=True) | Q(order__item_type=''))
          .annotate(n_items=Count('items'))
          .order_by('-created_at'))
    q = (params.get('q') or '').strip()
    if q:
        qs = qs.filter(id=q) if q.isdigit() else qs.filter(
            Q(user__username__icontains=q) | Q(user__first_name__icontains=q) | Q(order__guest_name__icontains=q))
    size = (params.get('size') or '').strip()
    if size.isdigit():
        qs = qs.filter(size_id=size)
    return qs


def _safe_next(request, fallback):
    nxt = request.POST.get('next') or ''
    if url_has_allowed_host_and_scheme(nxt, allowed_hosts={request.get_host()}, require_https=request.is_secure()):
        return nxt
    return fallback


class BouquetListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = Bouquet
    template_name = 'bouquet/bouquet_list.html'
    context_object_name = 'bouquets'
    paginate_by = 24

    def get_queryset(self):
        self.base_qs = designs_queryset(self.request.GET)
        self.state = self.request.GET.get('estado', '')
        cond = STATE_FILTERS.get(self.state)
        return self.base_qs.filter(cond) if cond is not None else self.base_qs

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        counts = self.base_qs.aggregate(
            todos=Count('id', distinct=True),
            **{k.replace('-', '_'): Count('id', filter=v, distinct=True) for k, v in STATE_FILTERS.items()})
        context['state_tabs'] = [
            ('', 'Todos', counts['todos']),
            ('no-entregado', 'No entregados', counts['no_entregado']),
            ('entregado', 'Entregados', counts['entregado']),
            ('cancelado', 'Cancelados', counts['cancelado']),
        ]
        context['current_state'] = self.state
        context['search_query'] = self.request.GET.get('q', '')
        context['current_size'] = self.request.GET.get('size', '')
        context['sizes'] = BouquetSize.objects.all()
        context['deletable_states'] = DELETABLE
        context['total_matching'] = context['paginator'].count if context.get('paginator') else len(context['bouquets'])
        return context


class BouquetBulkDeleteView(LoginRequiredMixin, SellerRequiredMixin, View):
    """Elimina varios ramos con sus pedidos de una vez: los marcados, o todos los del filtro.
    Los pedidos en marcha (confirmados, en preparación o listos) no se tocan."""

    def post(self, request):
        if request.POST.get('all_matching') == '1':
            qs = designs_queryset(request.POST)
            cond = STATE_FILTERS.get(request.POST.get('estado', ''))
            if cond is not None:
                qs = qs.filter(cond)
        else:
            ids = [int(i) for i in request.POST.getlist('ids') if str(i).isdigit()]
            qs = designs_queryset({}).filter(pk__in=ids)
        deleted = skipped = 0
        for bouquet in qs:
            order = getattr(bouquet, 'order', None)
            if order and order.status not in DELETABLE:
                skipped += 1
                continue
            bouquet.delete()   # el pedido y sus fotos se borran con él
            deleted += 1
        if deleted:
            messages.success(request, f'{deleted} ramo{"s" if deleted != 1 else ""} eliminado{"s" if deleted != 1 else ""}.')
        if skipped:
            messages.error(request, f'{skipped} no se eliminaron porque su pedido está en marcha. '
                                    'Márcalos como entregados o cancélalos primero.')
        if not deleted and not skipped:
            messages.error(request, 'No elegiste ningún ramo.')
        return redirect(_safe_next(request, str(reverse_lazy('bouquet:bouquet_list'))))


class BouquetDetailView(LoginRequiredMixin, SellerRequiredMixin, DetailView):
    model = Bouquet
    template_name = 'bouquet/bouquet_detail.html'
    context_object_name = 'bouquet'

class BouquetDeleteView(LoginRequiredMixin, SellerRequiredMixin, DeleteView):
    """Elimina el diseño y su pedido. No deja borrar un pedido en marcha
    (confirmado, en preparación o listo): su stock ya se descontó."""
    model = Bouquet
    template_name = 'bouquet/bouquet_confirm_delete.html'
    success_url = reverse_lazy('bouquet:bouquet_list')
    DELETABLE = DELETABLE

    def _back(self):
        return _safe_next(self.request, str(self.success_url))

    def form_valid(self, form):
        bouquet = self.object
        order = getattr(bouquet, 'order', None)
        if order and order.status not in self.DELETABLE:
            messages.error(self.request, f'El ramo #{bouquet.pk} tiene un pedido {order.get_status_display().lower()}. '
                                         'Cancélalo o márcalo como entregado antes de eliminarlo.')
            return redirect(self._back())
        pk = bouquet.pk
        bouquet.delete()  # el pedido y sus fotos se borran con él
        messages.success(self.request, f'Ramo #{pk} eliminado.')
        return redirect(self._back())


class BouquetPhotoDeleteView(LoginRequiredMixin, SellerRequiredMixin, View):
    """Elimina la foto del diseño (archivo y referencia en la base de datos).
    El pedido y su composición se conservan."""

    def post(self, request, pk):
        bouquet = get_object_or_404(Bouquet.objects.select_related('order'), pk=pk)
        order = getattr(bouquet, 'order', None)
        if order and order.bouquet_image:
            name = order.bouquet_image.name
            try:
                order.bouquet_image.storage.delete(name)
            except Exception:
                pass
            order.bouquet_image = None
            order.save(update_fields=['bouquet_image'])
            messages.success(request, f'Foto del ramo #{bouquet.pk} eliminada.')
        next_url = request.POST.get('next') or ''
        if next_url.startswith('/') and not next_url.startswith('//'):
            return redirect(next_url)
        return redirect('bouquet:bouquet_list')
