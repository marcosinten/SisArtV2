from apps.bouquet.colors import palette_for_js
from django.contrib import messages
from django.db.models import Q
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

class BouquetListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = Bouquet
    template_name = 'bouquet/bouquet_list.html'
    context_object_name = 'bouquets'
    paginate_by = 10

    def get_queryset(self):
        # Solo los ramos armados en el diseñador. Los pedidos rápidos de la tienda
        # (ramos del catálogo, ofertas, creaciones) guardan su tipo en item_type
        # y se gestionan en Gestión de Pedidos, no aquí.
        queryset = (Bouquet.objects.select_related('size', 'user', 'order')
                    .filter(Q(order__item_type__isnull=True) | Q(order__item_type=''))
                    .order_by('-created_at'))
        
        search_query = self.request.GET.get('q', '').strip()
        if search_query:
            if search_query.isdigit():
                queryset = queryset.filter(id=search_query)
            else:
                queryset = queryset.filter(user__username__icontains=search_query)
                
        size_filter = self.request.GET.get('size', '').strip()
        if size_filter:
            queryset = queryset.filter(size_id=size_filter)
            
        return queryset

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['search_query'] = self.request.GET.get('q', '')
        context['current_size'] = self.request.GET.get('size', '')
        context['sizes'] = BouquetSize.objects.all()
        return context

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
    DELETABLE = ('pending', 'delivered', 'cancelled')

    def _back(self):
        next_url = self.request.POST.get('next') or ''
        if next_url.startswith('/') and not next_url.startswith('//'):
            return next_url
        return str(self.success_url)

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
