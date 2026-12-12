from django.shortcuts import render, redirect
from django.views.generic import ListView, CreateView, UpdateView, DeleteView, TemplateView
from django.urls import reverse_lazy
from django.contrib.auth.mixins import LoginRequiredMixin, UserPassesTestMixin
from django.contrib import messages
from django.db.models import F
from .forms import FlowerForm
from .tagging import TagPickerMixin
from .models import Flower, Service, Promotion, PreDesignedBouquet, BouquetSize, Wrapper

class SellerRequiredMixin(UserPassesTestMixin):
    def test_func(self):
        return self.request.user.is_authenticated and self.request.user.is_seller

class HomeView(TemplateView):
    template_name = 'catalog/home.html'

    def dispatch(self, request, *args, **kwargs):
        if request.user.is_authenticated:
            if request.user.is_seller:
                return redirect('dahsboard:seller_dashboard')
            elif request.user.is_customer:
                return redirect('dahsboard:client_catalog')
        return super().dispatch(request, *args, **kwargs)

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        from .models import PortfolioItem
        context['featured_flowers'] = Flower.objects.filter(is_active=True, is_featured=True)[:8]
        context['portfolio_items'] = PortfolioItem.objects.filter(is_active=True)
        context['services'] = Service.objects.all()
        context['predesigned_bouquets'] = PreDesignedBouquet.objects.filter(is_active=True)
        context['promotions'] = Promotion.objects.filter(is_active=True)

        # Datos de la ficha que se abre desde cada tarjeta de la portada
        from .shop import product_entry
        sheet = [product_entry(b, kind='ramo', group='ramos', label=f'Ramo {b.size.name.lower()}' if b.size else 'Ramo',
                               order_type='predesigned', desc=b.description, stock=b.stock)
                 for b in context['predesigned_bouquets'].select_related('size').prefetch_related('tags__tag')]
        sheet += [product_entry(f, kind='flor', group='flores', label=f'Flor {f.get_tier_display().lower()}', order_type='flower',
                                desc='Hecha a mano con limpiapipas. Úsala en tu ramo desde el diseñador.', cta='design')
                  for f in context['featured_flowers']]
        sheet += [product_entry(p, kind='oferta', group='ofertas', label=p.label or 'Oferta', order_type='promotion')
                  for p in context['promotions'][:4]]
        from .shop import encargo_products
        sheet += encargo_products()
        context['sheet_products'] = sheet

        # Ramo del hero con las flores reales del inventario (destacadas primero).
        # Cada flor ocupa un hueco fijo de la composición.
        hero_slots = [
            {'x': 30, 'y': 6, 'h': 46, 'r': -14},
            {'x': 70, 'y': 4, 'h': 48, 'r': 12},
            {'x': 51, 'y': 0, 'h': 50, 'r': -2},
            {'x': 36, 'y': 15, 'h': 42, 'r': -24},
            {'x': 63, 'y': 14, 'h': 42, 'r': 20},
            {'x': 47, 'y': 20, 'h': 40, 'r': -8},
            {'x': 57, 'y': 22, 'h': 38, 'r': 6},
        ]
        # Solo fotos reales subidas con el recorte automático (llegan recortadas
        # al contorno y con nombre «flor-completa-…»); si aún no hay al menos 4,
        # se mantiene el ramo de la portada tal cual.
        real_flowers = list(
            Flower.objects.filter(is_active=True, image__icontains='flor-completa')
            .order_by('-is_featured', 'tier', 'id')[:len(hero_slots)]
        )
        if len(real_flowers) >= 4:
            # La más vistosa (destacada) va en el centro, arriba
            order = [2, 1, 0, 4, 3, 5, 6]
            context['hero_flowers'] = [
                dict(hero_slots[order[i]], flower=f, d=i) for i, f in enumerate(real_flowers)
            ]
        hero_wrapper = Wrapper.objects.filter(is_active=True).exclude(image='').first()
        context['hero_wrapper'] = hero_wrapper
        # En la portada el lienzo de la envoltura mide el 96 % del alto del ramo
        if hero_wrapper and hero_wrapper.flower_shift:
            context['hero_flower_shift'] = f'{hero_wrapper.flower_shift * 0.96:.2f}'
        return context

class CatalogIndexView(LoginRequiredMixin, SellerRequiredMixin, TemplateView):
    template_name = 'catalog/catalog_index.html'

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['total_flowers'] = Flower.objects.count()
        context['active_flowers'] = Flower.objects.filter(is_active=True).count()
        context['total_bouquets'] = PreDesignedBouquet.objects.count()
        context['active_bouquets'] = PreDesignedBouquet.objects.filter(is_active=True).count()
        context['total_services'] = Service.objects.count()
        
        # Featured items list
        context['featured_flowers'] = Flower.objects.filter(is_featured=True)
        return context

# Flower CRUD
class FlowerListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = Flower
    template_name = 'catalog/flower_list.html'
    context_object_name = 'flowers'
    paginate_by = 10

    def get_queryset(self):
        queryset = Flower.objects.all().order_by('name')
        
        search_query = self.request.GET.get('q', '').strip()
        if search_query:
            queryset = queryset.filter(name__icontains=search_query)
            
        tier_filter = self.request.GET.get('tier', '').strip()
        if tier_filter and tier_filter in dict(Flower.TIER_CHOICES):
            queryset = queryset.filter(tier=tier_filter)
            
        status_filter = self.request.GET.get('status', '').strip()
        if status_filter == 'active':
            queryset = queryset.filter(is_active=True)
        elif status_filter == 'inactive':
            queryset = queryset.filter(is_active=False)
            
        return queryset

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['search_query'] = self.request.GET.get('q', '')
        context['current_tier'] = self.request.GET.get('tier', '')
        context['current_status'] = self.request.GET.get('status', '')
        context['tier_choices'] = Flower.TIER_CHOICES
        return context

class FlowerColorPreviewMixin:
    """La paleta del limpiapipas, para la vista previa de colores del formulario."""
    def get_context_data(self, **kwargs):
        from apps.bouquet.colors import palette_for_js
        context = super().get_context_data(**kwargs)
        context['flower_colors'] = palette_for_js()
        return context


class FlowerCreateView(TagPickerMixin, FlowerColorPreviewMixin, LoginRequiredMixin, SellerRequiredMixin, CreateView):
    model = Flower
    form_class = FlowerForm
    template_name = 'catalog/flower_form.html'
    success_url = reverse_lazy('catalog:flower_list')

    def form_valid(self, form):
        messages.success(self.request, "Flor creada exitosamente.")
        return super().form_valid(form)

class FlowerUpdateView(TagPickerMixin, FlowerColorPreviewMixin, LoginRequiredMixin, SellerRequiredMixin, UpdateView):
    model = Flower
    form_class = FlowerForm
    template_name = 'catalog/flower_form.html'
    success_url = reverse_lazy('catalog:flower_list')

    def form_valid(self, form):
        messages.success(self.request, "Flor actualizada correctamente.")
        return super().form_valid(form)

class FlowerDeleteView(LoginRequiredMixin, SellerRequiredMixin, DeleteView):
    model = Flower
    template_name = 'catalog/flower_confirm_delete.html'
    success_url = reverse_lazy('catalog:flower_list')

    def delete(self, request, *args, **kwargs):
        messages.success(self.request, "Flor eliminada.")
        return super().delete(request, *args, **kwargs)

# Service CRUD
class ServiceListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = Service
    template_name = 'catalog/service_list.html'
    context_object_name = 'services'
    paginate_by = 10

    def get_queryset(self):
        queryset = Service.objects.all().order_by('order')
        search_query = self.request.GET.get('q', '').strip()
        if search_query:
            queryset = queryset.filter(title__icontains=search_query)
        return queryset

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['search_query'] = self.request.GET.get('q', '')
        return context

class ServiceCreateView(LoginRequiredMixin, SellerRequiredMixin, CreateView):
    model = Service
    fields = ['title', 'description', 'icon', 'image', 'is_active', 'order']
    template_name = 'catalog/service_form.html'
    success_url = reverse_lazy('catalog:service_list')

class ServiceUpdateView(LoginRequiredMixin, SellerRequiredMixin, UpdateView):
    model = Service
    fields = ['title', 'description', 'icon', 'image', 'is_active', 'order']
    template_name = 'catalog/service_form.html'
    success_url = reverse_lazy('catalog:service_list')

class ServiceDeleteView(LoginRequiredMixin, SellerRequiredMixin, DeleteView):
    model = Service
    template_name = 'catalog/service_confirm_delete.html'
    success_url = reverse_lazy('catalog:service_list')

# PreDesignedBouquet CRUD
class PreDesignedBouquetListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = PreDesignedBouquet
    template_name = 'catalog/predesigned_list.html'
    context_object_name = 'bouquets'
    paginate_by = 10

    def get_queryset(self):
        queryset = PreDesignedBouquet.objects.all().order_by('-id')
        
        search_query = self.request.GET.get('q', '').strip()
        if search_query:
            queryset = queryset.filter(name__icontains=search_query)
            
        size_filter = self.request.GET.get('size', '').strip()
        if size_filter:
            queryset = queryset.filter(size_id=size_filter)
            
        status_filter = self.request.GET.get('status', '').strip()
        if status_filter == 'active':
            queryset = queryset.filter(is_active=True)
        elif status_filter == 'inactive':
            queryset = queryset.filter(is_active=False)
            
        return queryset

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['search_query'] = self.request.GET.get('q', '')
        context['current_size'] = self.request.GET.get('size', '')
        context['current_status'] = self.request.GET.get('status', '')
        context['sizes'] = BouquetSize.objects.all()
        return context

class _PreDesignedLabelsMixin:
    """Etiquetas en español para los campos que el modelo deja en inglés."""
    LABELS = {'size': 'Tamaño', 'is_active': 'Visible en la tienda'}

    def get_form(self, form_class=None):
        form = super().get_form(form_class)
        for name, label in self.LABELS.items():
            if name in form.fields:
                form.fields[name].label = label
        return form


class PreDesignedBouquetCreateView(_PreDesignedLabelsMixin, TagPickerMixin, LoginRequiredMixin, SellerRequiredMixin, CreateView):
    model = PreDesignedBouquet
    fields = ['name', 'description', 'price', 'image', 'stock', 'size', 'is_active']
    template_name = 'catalog/predesigned_form.html'
    success_url = reverse_lazy('catalog:predesigned_list')

class PreDesignedBouquetUpdateView(_PreDesignedLabelsMixin, TagPickerMixin, LoginRequiredMixin, SellerRequiredMixin, UpdateView):
    model = PreDesignedBouquet
    fields = ['name', 'description', 'price', 'image', 'stock', 'size', 'is_active']
    template_name = 'catalog/predesigned_form.html'
    success_url = reverse_lazy('catalog:predesigned_list')

class PreDesignedBouquetDeleteView(LoginRequiredMixin, SellerRequiredMixin, DeleteView):
    model = PreDesignedBouquet
    template_name = 'catalog/predesigned_confirm_delete.html'
    success_url = reverse_lazy('catalog:predesigned_list')

# Bulk Pricing
class BulkPriceUpdateView(LoginRequiredMixin, SellerRequiredMixin, TemplateView):
    template_name = 'catalog/price_update.html'

    def post(self, request, *args, **kwargs):
        tier = request.POST.get('tier')
        change_type = request.POST.get('change_type') # 'percent' or 'amount'
        operation = request.POST.get('operation')    # 'add' or 'sub'
        from decimal import Decimal
        value_dec = Decimal(str(request.POST.get('value', 0)))

        flowers = Flower.objects.all()
        if tier != 'all':
            flowers = flowers.filter(tier=tier)

        if change_type == 'percent':
            factor = Decimal('1.0') + (value_dec / Decimal('100.0')) if operation == 'add' else Decimal('1.0') - (value_dec / Decimal('100.0'))
            flowers.update(price=F('price') * factor)
        else:
            delta = value_dec if operation == 'add' else -value_dec
            flowers.update(price=F('price') + delta)

        messages.success(request, "Precios actualizados dinámicamente.")
        return redirect('catalog:flower_list')

# PortfolioItem CRUD
from .models import PortfolioItem

class PortfolioItemListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = PortfolioItem
    template_name = 'catalog/portfolio_list.html'
    context_object_name = 'items'
    paginate_by = 10

    def get_queryset(self):
        queryset = PortfolioItem.objects.all().order_by('order')
        
        search_query = self.request.GET.get('q', '').strip()
        if search_query:
            queryset = queryset.filter(title__icontains=search_query)
            
        status_filter = self.request.GET.get('status', '').strip()
        if status_filter == 'active':
            queryset = queryset.filter(is_active=True)
        elif status_filter == 'inactive':
            queryset = queryset.filter(is_active=False)
            
        return queryset

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        context['search_query'] = self.request.GET.get('q', '')
        context['current_status'] = self.request.GET.get('status', '')
        return context

class PortfolioItemCreateView(LoginRequiredMixin, SellerRequiredMixin, CreateView):
    model = PortfolioItem
    fields = ['title', 'image', 'is_active', 'order']
    template_name = 'catalog/portfolio_form.html'
    success_url = reverse_lazy('catalog:portfolio_list')

class PortfolioItemUpdateView(LoginRequiredMixin, SellerRequiredMixin, UpdateView):
    model = PortfolioItem
    fields = ['title', 'image', 'is_active', 'order']
    template_name = 'catalog/portfolio_form.html'
    success_url = reverse_lazy('catalog:portfolio_list')

class PortfolioItemDeleteView(LoginRequiredMixin, SellerRequiredMixin, DeleteView):
    model = PortfolioItem
    template_name = 'catalog/portfolio_confirm_delete.html'
    success_url = reverse_lazy('catalog:portfolio_list')


# ── Envolturas ──────────────────────────────────────────────────────────────
from django.contrib import messages
from .forms import WrapperForm
from .models import Wrapper


class WrapperListView(LoginRequiredMixin, SellerRequiredMixin, ListView):
    model = Wrapper
    template_name = 'catalog/wrapper_list.html'
    context_object_name = 'wrappers'


class WrapperEditMixin(LoginRequiredMixin, SellerRequiredMixin):
    model = Wrapper
    form_class = WrapperForm
    template_name = 'catalog/wrapper_form.html'
    success_url = reverse_lazy('catalog:wrapper_list')

    def form_valid(self, form):
        response = super().form_valid(form)
        messages.success(self.request, f'Envoltura «{self.object.name}» guardada.')
        return response


class WrapperCreateView(WrapperEditMixin, CreateView):
    pass


class WrapperUpdateView(WrapperEditMixin, UpdateView):
    pass


class WrapperDeleteView(LoginRequiredMixin, SellerRequiredMixin, DeleteView):
    model = Wrapper
    template_name = 'catalog/wrapper_confirm_delete.html'
    success_url = reverse_lazy('catalog:wrapper_list')
