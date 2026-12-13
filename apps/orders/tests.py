import json
from decimal import Decimal

from django.core.cache import cache
from django.core.management import call_command
from django.test import Client, TestCase

from apps.accounts.models import User
from apps.catalog.models import BouquetSize, Flower, PreDesignedBouquet
from apps.orders.models import Order


class OrderSecurityTests(TestCase):
    def setUp(self):
        cache.clear()
        self.size = BouquetSize.objects.create(name='S', code='s', max_large=1, max_medium=0, max_small=0)
        self.flower = Flower.objects.create(name='Rosa', tier='l', price=Decimal('10.00'), stock=5)

    def body(self, **extra):
        data = {'size_id': 's', 'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 50}],
                'guest_data': {'name': 'Ana'}}
        data.update(extra)
        return json.dumps(data)

    def test_order_api_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        resp = client.post('/orders/create/', self.body(), content_type='application/json')
        self.assertEqual(resp.status_code, 403)
        resp = client.post('/orders/quick-order/', '{}', content_type='application/json')
        self.assertEqual(resp.status_code, 403)

    def test_order_api_works_with_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        client.get('/bouquet/design/')  # la página entrega la cookie CSRF
        token = client.cookies['csrftoken'].value
        resp = client.post('/orders/create/', self.body(), content_type='application/json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(resp.status_code, 201, resp.content)

    def test_bad_input_returns_400_not_500(self):
        cases = [
            self.body(flowers=[{'flower_id': 'abc', 'x': 1, 'y': 1}]),
            self.body(flowers=[{'flower_id': self.flower.id, 'x': 'NaN', 'y': 1}]),
            self.body(flowers='nada'),
            self.body(flowers=[{'flower_id': self.flower.id, 'x': 1, 'y': 1}] * 500),
            self.body(guest_data={'name': 'x' * 300}),
            self.body(guest_data={'name': '   '}),
            self.body(wrapper_id='uno'),
            '[1, 2, 3]',
        ]
        for body in cases:
            resp = self.client.post('/orders/create/', body, content_type='application/json')
            self.assertEqual(resp.status_code, 400, body[:80])

    def test_quick_order_bad_quantity_is_400(self):
        product = PreDesignedBouquet.objects.create(name='R', price=Decimal('20'), image='x.jpg', stock=3)
        for qty in ('mucho', 0, 999):
            resp = self.client.post('/orders/quick-order/', json.dumps({
                'product_type': 'predesigned', 'product_id': product.id, 'quantity': qty, 'guest_data': {'name': 'Ana'}
            }), content_type='application/json')
            self.assertEqual(resp.status_code, 400, qty)

    def test_too_many_orders_from_same_ip_are_limited(self):
        Flower.objects.filter(pk=self.flower.pk).update(stock=999)
        codes = [self.client.post('/orders/create/', self.body(), content_type='application/json').status_code
                 for _ in range(12)]
        self.assertEqual(codes[:10], [201] * 10)
        self.assertEqual(codes[10:], [429, 429])

    def test_internal_errors_do_not_leak_details(self):
        resp = self.client.post('/orders/create/', self.body(size_id='no-existe'), content_type='application/json')
        self.assertEqual(resp.status_code, 400)
        self.assertNotIn('Traceback', resp.content.decode())

    def test_registered_customer_order_needs_owner_login(self):
        owner = User.objects.create_user('ana', 'ana@example.com', 'x-Pass-123')
        other = User.objects.create_user('beto', 'beto@example.com', 'x-Pass-123')
        self.client.force_login(owner)
        token = self.client.post('/orders/create/', self.body(), content_type='application/json').json()['tracking_token']
        self.client.logout()
        self.assertEqual(self.client.get(f'/orders/track/{token}/').status_code, 403)
        self.client.force_login(other)
        self.assertEqual(self.client.get(f'/orders/track/{token}/').status_code, 403)
        self.client.force_login(owner)
        self.assertEqual(self.client.get(f'/orders/track/{token}/').status_code, 200)

    def test_guest_order_is_visible_with_its_token(self):
        token = self.client.post('/orders/create/', self.body(), content_type='application/json').json()['tracking_token']
        self.assertEqual(self.client.get(f'/orders/track/{token}/').status_code, 200)


class AccountSecurityTests(TestCase):
    def setUp(self):
        cache.clear()
        User.objects.create_user('ana', 'ana@example.com', 'x-Pass-123')

    def test_login_is_locked_after_repeated_failures(self):
        for _ in range(8):
            self.client.post('/accounts/login/', {'username': 'ana', 'password': 'mal'}, HTTP_X_REQUESTED_WITH='XMLHttpRequest')
        resp = self.client.post('/accounts/login/', {'username': 'ana', 'password': 'x-Pass-123'}, HTTP_X_REQUESTED_WITH='XMLHttpRequest')
        self.assertEqual(resp.status_code, 429)

    def test_successful_login_still_works(self):
        resp = self.client.post('/accounts/login/', {'username': 'ana', 'password': 'x-Pass-123'}, HTTP_X_REQUESTED_WITH='XMLHttpRequest')
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['status'], 'success')

    def test_seed_seller_never_uses_a_default_password(self):
        import os
        old = os.environ.pop('SELLER_PASSWORD', None)
        try:
            call_command('seed_seller', stdout=open(os.devnull, 'w'))
        finally:
            if old is not None:
                os.environ['SELLER_PASSWORD'] = old
        self.assertFalse(User.objects.filter(role=User.SELLER).exists())


import shutil
import tempfile

from django.test import override_settings

_MEDIA = tempfile.mkdtemp(prefix='sisart-test-media-')


@override_settings(MEDIA_ROOT=_MEDIA, STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class DesignPhotoTests(TestCase):
    """La foto del ramo diseñado: se enlaza en WhatsApp y el vendedor puede borrarla."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(_MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()
        BouquetSize.objects.create(name='S', code='s', max_large=1, max_medium=0, max_small=0)
        self.flower = Flower.objects.create(name='Rosa', tier='l', price=Decimal('10.00'), stock=5)

    def create_order(self):
        body = {'size_id': 's', 'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30}],
                'guest_data': {'name': 'Ana'},
                'wrap_data': {'box': {'x': -2, 'y': 10, 'w': 104, 'h': 86}, 'stage_w': 357, 'stage_h': 647,
                              'layout': 'mobile'}}
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 201, resp.content)
        from apps.orders.models import Order
        return Order.objects.get(pk=resp.json()['id']), resp.json()

    def test_whatsapp_message_links_the_design_photo(self):
        order, data = self.create_order()
        self.assertTrue(order.bouquet_image, 'no se generó la foto del diseño')
        # El WhatsApp lleva la página de Sisart con la foto, no la dirección del archivo
        page = f'http://testserver/foto/{order.tracking_token}/'
        self.assertIn(f'Foto de mi diseño: {page}', data['whatsapp_message'])
        # La pantalla de «listo» del diseñador muestra la foto directa
        self.assertEqual(data['photo_url'], 'http://testserver' + order.bouquet_image.url)
        resp = self.client.get(page)
        self.assertContains(resp, 'property="og:image" content="http://testserver' + order.bouquet_image.url)
        self.assertContains(resp, 'Pedido #%d' % order.id)
        self.assertNotContains(resp, 'Ana')   # sin datos del cliente
        # Desde la foto el cliente llega a su seguimiento
        self.assertContains(resp, f'/orders/track/{order.tracking_token}/')

    def test_order_is_created_even_if_photo_fails(self):
        from unittest import mock
        with mock.patch('apps.orders.services._generate_bouquet_image_pillow', side_effect=RuntimeError('Invalid api_key')), \
                self.assertLogs('apps.orders.services', level='ERROR'):
            order, data = self.create_order()
        self.assertFalse(order.bouquet_image)
        self.assertEqual(data['photo_url'], '')
        self.assertNotIn("Foto de mi diseño", data["whatsapp_message"])
        # Sin foto, el mensaje lleva igual el enlace al seguimiento
        self.assertIn(f'Seguimiento: http://testserver/orders/track/{order.tracking_token}/', data["whatsapp_message"])
        self.assertEqual(self.client.get(f'/foto/{order.tracking_token}/').status_code, 404)

    def test_flower_color_is_saved_and_listed_in_whatsapp(self):
        body = {'size_id': 's', 'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30, 'color': 'rojo'}],
                'guest_data': {'name': 'Ana'}}
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 201, resp.content)
        from apps.orders.models import Order
        order = Order.objects.get(pk=resp.json()['id'])
        self.assertEqual(order.bouquet.items.get().color, 'rojo')
        self.assertIn('Rosa (rojo): 1', resp.json()['whatsapp_message'])

    def test_unknown_flower_color_is_rejected(self):
        body = {'size_id': 's', 'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30, 'color': 'verde-neon'}],
                'guest_data': {'name': 'Ana'}}
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 400)

    def test_color_rejected_when_seller_disabled_it(self):
        self.flower.allows_color = False
        self.flower.save()
        body = {'size_id': 's', 'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30, 'color': 'rojo'}],
                'guest_data': {'name': 'Ana'}}
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 400)
        self.assertIn('otro color', resp.json().get('error', ''))

    def test_recolor_paints_petals_and_keeps_green_stem(self):
        from PIL import Image
        from apps.bouquet.recolor import recolor
        img = Image.new('RGBA', (20, 40), (0, 0, 0, 0))
        for y in range(20):
            for x in range(20):
                img.putpixel((x, y), (250, 200, 40, 255))   # pétalo amarillo
        for y in range(20, 40):
            for x in range(8, 12):
                img.putpixel((x, y), (40, 140, 50, 255))    # tallo verde
        out = recolor(img, 'azul')
        r, g, b, _ = out.getpixel((10, 5))
        self.assertGreater(b, r)                             # el pétalo pasó a azul
        self.assertEqual(out.getpixel((10, 35)), (40, 140, 50, 255))  # el tallo no cambia

    def test_seller_deletes_photo_and_keeps_order(self):
        import os
        order, _ = self.create_order()
        path = order.bouquet_image.path
        self.assertTrue(os.path.exists(path))
        seller = User.objects.create_user('v', password='x-pass-123', role='seller')
        self.client.force_login(seller)
        resp = self.client.post(f'/bouquet/{order.bouquet_id}/photo/delete/')
        self.assertEqual(resp.status_code, 302)
        order.refresh_from_db()
        self.assertFalse(order.bouquet_image)
        self.assertFalse(os.path.exists(path))

    def test_customer_cannot_delete_photo(self):
        order, _ = self.create_order()
        customer = User.objects.create_user('c', password='x-pass-123', role='customer')
        self.client.force_login(customer)
        resp = self.client.post(f'/bouquet/{order.bouquet_id}/photo/delete/')
        self.assertIn(resp.status_code, (302, 403))
        order.refresh_from_db()
        self.assertTrue(order.bouquet_image)

    def test_deleting_order_removes_photo_file(self):
        import os
        order, _ = self.create_order()
        path = order.bouquet_image.path
        order.bouquet.delete()  # el pedido cae en cascada
        self.assertFalse(os.path.exists(path))


@override_settings(MEDIA_ROOT=_MEDIA, STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class BusinessRulesTests(TestCase):
    """Reglas de negocio: stock por cantidad, fotos del catálogo, descuentos."""

    def setUp(self):
        from datetime import timedelta
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.utils import timezone
        from io import BytesIO
        from PIL import Image
        from apps.catalog.models import BouquetSize, Flower, PreDesignedBouquet
        buf = BytesIO(); Image.new('RGB', (10, 10), 'red').save(buf, 'PNG')
        self.size = BouquetSize.objects.create(name='Pequeño', code='pequeno-t', max_small=0, max_medium=0, max_large=0, base_price=Decimal('5'))
        BouquetSize.objects.get_or_create(code='personalizado', defaults={'name': 'Personalizado'})
        self.product = PreDesignedBouquet.objects.create(
            name='Ramo prueba', price=Decimal('20'), stock=10, size=self.size,
            image=SimpleUploadedFile('ramo.png', buf.getvalue(), content_type='image/png'))
        self.flower = Flower.objects.create(name='Rosa', tier='l', price=Decimal('4'), stock=2)
        self.now = timezone.now(); self.td = timedelta

    def quick(self, qty):
        body = {'product_type': 'predesigned', 'product_id': self.product.id, 'quantity': qty, 'guest_data': {'name': 'Ana'}}
        return self.client.post('/orders/quick-order/', json.dumps(body), content_type='application/json')

    def test_quick_order_keeps_quantity_size_and_consumes_stock(self):
        resp = self.quick(3)
        self.assertEqual(resp.status_code, 201)
        order = Order.objects.get(pk=resp.json()['id'])
        self.assertEqual(order.quantity, 3)
        self.assertEqual(order.bouquet.size, self.size)
        order.status = 'confirmed'; order.save()
        self.product.refresh_from_db()
        self.assertEqual(self.product.stock, 7)

    def test_quick_order_message_links_the_product_photo(self):
        resp = self.quick(1)
        order = Order.objects.get(pk=resp.json()['id'])
        msg = resp.json()['whatsapp_message']
        self.assertIn(f'Foto: http://testserver/foto/{order.tracking_token}/', msg)
        resp = self.client.get(f'/foto/{order.tracking_token}/')
        self.assertContains(resp, order.item_image.url)
        self.assertContains(resp, 'Ramo prueba')

    def test_deleting_order_keeps_catalog_photo(self):
        import os
        order = Order.objects.get(pk=self.quick(1).json()['id'])
        self.assertNotEqual(order.item_image.name, self.product.image.name)
        order.delete()
        self.assertTrue(os.path.exists(self.product.image.path))

    def test_repeated_flower_needs_enough_stock(self):
        body = {'size_id': 'personalizado', 'guest_data': {'name': 'Ana'},
                'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30} for _ in range(3)]}
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 400)
        self.assertIn('solo quedan 2', resp.json().get('error', ''))

    def test_fixed_discount_applies_per_flower_like_the_designer(self):
        from apps.discounts.models import Discount
        from apps.discounts import services as ds
        Discount.objects.create(name='Rosa -1', type='product', flower_target=self.flower, fixed_amount=Decimal('1'),
                                valid_from=self.now - self.td(days=1), valid_to=self.now + self.td(days=1))
        ds._discount_cache = None
        body = {'size_id': 'personalizado', 'guest_data': {'name': 'Ana'},
                'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30} for _ in range(2)]}
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 201, resp.content)
        order = Order.objects.latest('id')
        self.assertEqual(order.discount_amount, Decimal('2.00'))   # 1 $ por cada rosa, como muestra el diseñador


@override_settings(MEDIA_ROOT=_MEDIA, STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class SharePhotoTests(TestCase):
    def test_cloudinary_preview_is_square_and_light(self):
        from apps.orders.services import share_image_url
        url = 'https://res.cloudinary.com/demo/image/upload/v1/media/orders/bouquets/b.jpg'
        self.assertEqual(share_image_url(url),
                         'https://res.cloudinary.com/demo/image/upload/c_pad,w_600,h_600,b_rgb:FBF7F4,q_auto:good,f_jpg/v1/media/orders/bouquets/b.jpg')
        self.assertEqual(share_image_url('http://testserver/media/b.jpg'), 'http://testserver/media/b.jpg')

    def test_unknown_token_is_404(self):
        self.assertEqual(self.client.get('/foto/00000000-0000-0000-0000-000000000000/').status_code, 404)


class DesignDeleteTests(TestCase):
    """El vendedor elimina un diseño con su pedido, salvo si el pedido está en marcha."""

    def setUp(self):
        cache.clear()   # el límite de pedidos seguidos no debe cruzarse entre pruebas
        BusinessRulesTests.setUp(self)
        User.objects.create_user('vend', password='x-pass-123', role=User.SELLER)
        self.order = Order.objects.get(pk=BusinessRulesTests.quick(self, 1).json()['id'])
        self.client.login(username='vend', password='x-pass-123')

    def delete(self):
        return self.client.post(f'/bouquet/{self.order.bouquet_id}/delete/', {'next': '/bouquet/list/'})

    def test_pending_design_is_deleted_with_its_order(self):
        resp = self.delete()
        self.assertRedirects(resp, '/bouquet/list/', fetch_redirect_response=False)
        self.assertFalse(Order.objects.filter(pk=self.order.pk).exists())

    def test_order_in_progress_blocks_delete(self):
        self.order.status = 'confirmed'; self.order.save()
        self.delete()
        self.assertTrue(Order.objects.filter(pk=self.order.pk).exists())

    def test_shop_orders_are_not_listed_as_customer_designs(self):
        resp = self.client.get('/bouquet/list/')
        self.assertNotIn(self.order.bouquet, list(resp.context['bouquets']))

    def _design_order(self):
        """Un pedido hecho en el diseñador (sin item_type), como los de «Diseños de clientes»."""
        body = {'size_id': 'personalizado', 'guest_data': {'name': 'Luz'},
                'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 30}]}
        self.client.logout(); cache.clear()
        resp = self.client.post('/orders/create/', json.dumps(body), content_type='application/json')
        self.client.login(username='vend', password='x-pass-123')
        return Order.objects.get(pk=resp.json()['id'])

    def test_bulk_delete_skips_orders_in_progress(self):
        done, busy = self._design_order(), self._design_order()
        done.status = 'delivered'; done.save()
        busy.status = 'confirmed'; busy.save()
        self.client.post('/bouquet/list/delete/', {'ids': [done.bouquet_id, busy.bouquet_id], 'next': '/bouquet/list/'})
        self.assertFalse(Order.objects.filter(pk=done.pk).exists())
        self.assertTrue(Order.objects.filter(pk=busy.pk).exists())

    def test_bulk_delete_all_matching_respects_state_filter(self):
        a, b = self._design_order(), self._design_order()
        a.status = 'cancelled'; a.save()
        self.client.post('/bouquet/list/delete/', {'all_matching': '1', 'estado': 'cancelado'})
        self.assertFalse(Order.objects.filter(pk=a.pk).exists())
        self.assertTrue(Order.objects.filter(pk=b.pk).exists())   # pendiente: otro filtro
        self.assertTrue(Order.objects.filter(pk=self.order.pk).exists())   # pedido de la tienda: no es diseño

    def test_list_shows_only_designer_orders_and_counts_states(self):
        d = self._design_order()
        resp = self.client.get('/bouquet/list/')
        ids = [b.pk for b in resp.context['bouquets']]
        self.assertIn(d.bouquet_id, ids)
        self.assertNotIn(self.order.bouquet_id, ids)
        tabs = {k: n for k, _, n in resp.context['state_tabs']}
        self.assertEqual(tabs['no-entregado'], 1)

    def test_marking_pending_order_delivered_consumes_stock_once(self):
        d = self._design_order()
        self.flower.refresh_from_db(); before = self.flower.stock
        self.client.post(f'/orders/management/{d.pk}/status/', {'status': 'delivered'})
        self.flower.refresh_from_db()
        self.assertEqual(self.flower.stock, before - 1)
        d.refresh_from_db(); d.save()   # un segundo guardado no vuelve a descontar
        self.flower.refresh_from_db()
        self.assertEqual(self.flower.stock, before - 1)


class TrackingTimelineTests(TestCase):
    """Línea de seguimiento: cada cambio de estado queda con su hora."""

    def setUp(self):
        from apps.bouquet.models import Bouquet
        size = BouquetSize.objects.create(name='T', code='tl-t', max_large=1, max_medium=0, max_small=0)
        self.order = Order.objects.create(
            bouquet=Bouquet.objects.create(size=size), guest_name='Ana',
            total_amount=10, final_amount=10)

    def steps(self):
        from apps.orders.timeline import tracking_steps
        self.order.refresh_from_db()
        return {s['key']: s for s in tracking_steps(self.order)}

    def test_new_order_is_waiting_for_the_deposit(self):
        steps = self.steps()
        self.assertEqual(steps['pending']['state'], 'current')
        self.assertTrue(steps['confirmed']['is_next'])
        self.assertEqual(steps['delivered']['state'], 'todo')
        self.assertEqual(self.order.status_events.count(), 1)

    def test_each_status_change_is_recorded(self):
        for status in ('confirmed', 'preparing'):
            self.order.status = status
            self.order.save()
        self.order.save()   # guardar sin cambiar de estado no suma pasos
        self.assertEqual(list(self.order.status_events.values_list('status', flat=True)),
                         ['pending', 'confirmed', 'preparing'])
        steps = self.steps()
        self.assertEqual(steps['confirmed']['state'], 'done')
        self.assertIsNotNone(steps['confirmed']['time'])
        self.assertEqual(steps['preparing']['state'], 'current')
        self.assertEqual(steps['ready']['state'], 'todo')

    def test_cancelled_order_stops_where_it_was(self):
        self.order.status = 'confirmed'; self.order.save()
        self.order.status = 'cancelled'; self.order.save()
        steps = self.steps()
        self.assertEqual(list(steps), ['pending', 'confirmed', 'cancelled'])
        self.assertEqual(steps['cancelled']['state'], 'cancelled')

    def test_tracking_page_shows_the_timeline(self):
        resp = self.client.get(f'/orders/track/{self.order.tracking_token}/')
        self.assertContains(resp, 'Solicitud enviada')
        self.assertContains(resp, 'aria-current="step"')
        self.assertContains(resp, 'Anticipo pagado')


class PagesDoNotCrashTests(TestCase):
    """Fallas encontradas en producción: no deben volver."""

    def test_seller_can_open_guest_order_tracking(self):
        from apps.bouquet.models import Bouquet
        size = BouquetSize.objects.create(name='T', code='crash-t', max_large=1, max_medium=0, max_small=0)
        order = Order.objects.create(bouquet=Bouquet.objects.create(size=size),
                                     total_amount=10, final_amount=10)   # sin cuenta y sin nombre
        seller = User.objects.create_user('v1', 'v1@x.com', 'x', role='seller', is_staff=True)
        self.client.force_login(seller)
        resp = self.client.get(f'/orders/track/{order.tracking_token}/')
        self.assertEqual(resp.status_code, 200)
        self.assertContains(resp, 'Cliente')

    def test_portfolio_delete_asks_first(self):
        from apps.catalog.models import PortfolioItem
        item = PortfolioItem.objects.create(title='Prueba', image='x.jpg')
        seller = User.objects.create_user('v2', 'v2@x.com', 'x', role='seller', is_staff=True)
        self.client.force_login(seller)
        resp = self.client.get(f'/catalog/portfolio/{item.pk}/delete/')
        self.assertContains(resp, '¿Eliminar «Prueba»?')
        self.client.post(f'/catalog/portfolio/{item.pk}/delete/')
        self.assertFalse(PortfolioItem.objects.filter(pk=item.pk).exists())
