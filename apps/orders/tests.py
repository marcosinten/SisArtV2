import json
from decimal import Decimal

from django.core.cache import cache
from django.core.management import call_command
from django.test import Client, TestCase

from apps.accounts.models import User
from apps.catalog.models import BouquetSize, Flower, PreDesignedBouquet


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
        self.assertIn('Foto de mi diseño: http://testserver/', data['whatsapp_message'])
        self.assertIn(order.bouquet_image.name.split('/')[-1], data['whatsapp_message'])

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
