from django.urls import path
from . import views

app_name = 'dahsboard'

urlpatterns = [
    path('', views.index, name='index'),
    path('seller/', views.seller_dashboard, name='seller_dashboard'),
    path('seller/whatsapp/', views.seller_settings, name='seller_settings'),
    path('client/', views.client_dashboard, name='client_dashboard'),
    path('promotions/', views.promotions_view, name='promotions_list'),
    path('catalog/', views.client_catalog_view, name='client_catalog'),
    path('coming-soon/', views.placeholder, name='placeholder'),
]
