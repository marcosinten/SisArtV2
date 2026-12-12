from django.urls import path
from . import tag_views, views

app_name = 'catalog'

urlpatterns = [
    path('', views.CatalogIndexView.as_view(), name='index'),
    # Flowers
    path('flowers/', views.FlowerListView.as_view(), name='flower_list'),
    path('flowers/add/', views.FlowerCreateView.as_view(), name='flower_create'),
    path('flowers/<int:pk>/edit/', views.FlowerUpdateView.as_view(), name='flower_update'),
    path('flowers/<int:pk>/delete/', views.FlowerDeleteView.as_view(), name='flower_delete'),
    
    # Services
    path('services/', views.ServiceListView.as_view(), name='service_list'),
    path('services/add/', views.ServiceCreateView.as_view(), name='service_create'),
    path('services/<int:pk>/edit/', views.ServiceUpdateView.as_view(), name='service_update'),
    path('services/<int:pk>/delete/', views.ServiceDeleteView.as_view(), name='service_delete'),

    # Pre-designed Bouquets
    path('predesigned/', views.PreDesignedBouquetListView.as_view(), name='predesigned_list'),
    path('predesigned/add/', views.PreDesignedBouquetCreateView.as_view(), name='predesigned_create'),
    path('predesigned/<int:pk>/edit/', views.PreDesignedBouquetUpdateView.as_view(), name='predesigned_update'),
    path('predesigned/<int:pk>/delete/', views.PreDesignedBouquetDeleteView.as_view(), name='predesigned_delete'),

    # Bulk Pricing
    path('flowers/update-prices/', views.BulkPriceUpdateView.as_view(), name='price_update'),

    # Portfolio
    path('wrappers/', views.WrapperListView.as_view(), name='wrapper_list'),
    path('wrappers/add/', views.WrapperCreateView.as_view(), name='wrapper_create'),
    path('wrappers/<int:pk>/edit/', views.WrapperUpdateView.as_view(), name='wrapper_update'),
    path('wrappers/<int:pk>/delete/', views.WrapperDeleteView.as_view(), name='wrapper_delete'),
    # Tienda: etiquetas, tipos de creación y creaciones
    path('etiquetas/', tag_views.TagHubView.as_view(), name='tag_hub'),
    path('etiquetas/nueva/', tag_views.TagCreateView.as_view(), name='tag_create'),
    path('etiquetas/<int:pk>/editar/', tag_views.TagUpdateView.as_view(), name='tag_update'),
    path('etiquetas/<int:pk>/eliminar/', tag_views.TagDeleteView.as_view(), name='tag_delete'),
    path('tipos/nuevo/', tag_views.CreationTypeCreateView.as_view(), name='kind_create'),
    path('tipos/<int:pk>/editar/', tag_views.CreationTypeUpdateView.as_view(), name='kind_update'),
    path('tipos/<int:pk>/eliminar/', tag_views.CreationTypeDeleteView.as_view(), name='kind_delete'),
    path('creaciones/', tag_views.CreationListView.as_view(), name='creation_list'),
    path('creaciones/nueva/', tag_views.CreationCreateView.as_view(), name='creation_create'),
    path('creaciones/<int:pk>/editar/', tag_views.CreationUpdateView.as_view(), name='creation_update'),
    path('creaciones/<int:pk>/eliminar/', tag_views.CreationDeleteView.as_view(), name='creation_delete'),

    path('portfolio/', views.PortfolioItemListView.as_view(), name='portfolio_list'),
    path('portfolio/add/', views.PortfolioItemCreateView.as_view(), name='portfolio_create'),
    path('portfolio/<int:pk>/edit/', views.PortfolioItemUpdateView.as_view(), name='portfolio_update'),
    path('portfolio/<int:pk>/delete/', views.PortfolioItemDeleteView.as_view(), name='portfolio_delete'),
]
