from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse

from apps.dahsboard.models import StoreSettings
from apps.dahsboard.store import normalize_phone, pretty_phone

User = get_user_model()


class NormalizePhoneTests(TestCase):
    def test_formatos(self):
        self.assertEqual(normalize_phone('+593 99 123 4567'), '593991234567')
        self.assertEqual(normalize_phone('099 123 4567'), '593991234567')
        self.assertEqual(normalize_phone('00593-99-123-4567'), '593991234567')
        self.assertEqual(normalize_phone('12345'), '')
        self.assertEqual(normalize_phone('hola'), '')
        self.assertEqual(pretty_phone('593991234567'), '+593 99 123 4567')


@override_settings(WHATSAPP_NUMBER='593900000000')
class WhatsappSettingsTests(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user('vend', 'v@example.com', 'x-Pass-123', role=User.SELLER)
        self.url = reverse('dahsboard:seller_settings')

    def test_sin_ajuste_usa_el_numero_del_servidor(self):
        resp = self.client.get('/')
        self.assertEqual(resp.context['whatsapp_number'], '593900000000')

    def test_el_vendedor_cambia_el_numero_y_se_usa_en_todo_el_sitio(self):
        self.client.force_login(self.seller)
        resp = self.client.post(self.url, {'whatsapp_number': '099 123 4567'}, follow=True)
        self.assertContains(resp, 'los pedidos llegarán al +593 99 123 4567')
        self.assertEqual(StoreSettings.load().whatsapp_number, '593991234567')
        self.client.logout()
        self.assertEqual(self.client.get('/').context['whatsapp_number'], '593991234567')
        self.assertEqual(self.client.get(reverse('bouquet:design')).context['whatsapp_number'], '593991234567')

    def test_numero_invalido_no_se_guarda(self):
        self.client.force_login(self.seller)
        resp = self.client.post(self.url, {'whatsapp_number': '123'})
        self.assertContains(resp, 'Escribe el número con código de país')
        self.assertEqual(StoreSettings.load().whatsapp_number, '')

    def test_un_cliente_no_puede_entrar(self):
        client_user = User.objects.create_user('cli', 'c@example.com', 'x-Pass-123', role='client')
        self.client.force_login(client_user)
        resp = self.client.post(self.url, {'whatsapp_number': '099 123 4567'})
        self.assertEqual(resp.status_code, 302)
        self.assertEqual(StoreSettings.load().whatsapp_number, '')
