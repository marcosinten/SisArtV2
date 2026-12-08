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
