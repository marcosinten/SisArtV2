import io
import json
import shutil
import tempfile
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image

from apps.accounts.models import User
from apps.catalog.models import BouquetSize, Flower, Wrapper

TMP_MEDIA = tempfile.mkdtemp()


def png_upload(size=(300, 400), transparent=True, name='recorte.png'):
    mode = 'RGBA' if transparent else 'RGB'
    img = Image.new(mode, size, (0, 0, 0, 0) if transparent else (255, 255, 255))
    if transparent:
        for x in range(60, 240):
            for y in range(80, 380):
                img.putpixel((x, y), (230, 160, 170, 255))
    buf = io.BytesIO()
    img.save(buf, 'PNG' if transparent else 'JPEG')
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/png' if transparent else 'image/jpeg')


def wrapper_data(**extra):
    data = {'name': 'Corazones', 'price': '4.50', 'scale': '1', 'offset_y': '0',
            'front_top': '40', 'front_dip': '68', 'is_active': 'on', 'order': '1'}
    data.update(extra)
    return data


@override_settings(MEDIA_ROOT=TMP_MEDIA)
class WrapperAdminTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TMP_MEDIA, ignore_errors=True)

    def setUp(self):
        self.seller = User.objects.create_user('vend', 'v@example.com', 'x-Pass-123', role=User.SELLER)
        self.client.force_login(self.seller)

    def test_classic_wrapper_is_seeded(self):
        self.assertTrue(Wrapper.objects.filter(name='Clásica').exists())

    def test_create_normalizes_cutout_into_standard_canvas(self):
        resp = self.client.post('/catalog/wrappers/add/', wrapper_data(cutout_file=png_upload()))
        self.assertRedirects(resp, '/catalog/wrappers/')
        w = Wrapper.objects.get(name='Corazones')
        self.assertEqual(w.price, Decimal('4.50'))
        img = Image.open(w.image.path)
        self.assertEqual(img.size, Wrapper.CANVAS)
        x0, y0, x1, y1 = img.getbbox()
        self.assertEqual(y1, Wrapper.CONTENT_BOX[3])  # apoyada en la base del hueco

    def test_image_without_transparency_is_rejected(self):
        resp = self.client.post('/catalog/wrappers/add/', wrapper_data(cutout_file=png_upload(transparent=False, name='a.jpg')))
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(Wrapper.objects.filter(name='Corazones').exists())

    def test_new_wrapper_requires_photo(self):
        resp = self.client.post('/catalog/wrappers/add/', wrapper_data())
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(Wrapper.objects.filter(name='Corazones').exists())

    def test_changing_scale_regenerates_image(self):
        self.client.post('/catalog/wrappers/add/', wrapper_data(cutout_file=png_upload()))
        w = Wrapper.objects.get(name='Corazones')
        before = Image.open(w.image.path).getbbox()
        self.client.post(f'/catalog/wrappers/{w.pk}/edit/', wrapper_data(scale='0.7'))
        w.refresh_from_db()
        self.assertNotEqual(Image.open(w.image.path).getbbox(), before)

    def test_clients_cannot_manage_wrappers(self):
        client_user = User.objects.create_user('cli', 'c@example.com', 'x-Pass-123', role='client')
        self.client.force_login(client_user)
        self.assertEqual(self.client.get('/catalog/wrappers/').status_code, 403)


class OrderWithWrapperTests(TestCase):
    def setUp(self):
        self.size = BouquetSize.objects.create(name='Prueba', code='prueba', max_large=1, max_medium=0, max_small=0, base_price=Decimal('2.00'))
        self.flower = Flower.objects.create(name='Rosa', tier='l', price=Decimal('10.00'), stock=5)
        self.wrapper = Wrapper.objects.create(name='Kraft', price=Decimal('3.25'))

    def order(self, **extra):
        body = {'size_id': 'prueba', 'flowers': [{'flower_id': self.flower.id, 'x': 50, 'y': 50}],
                'guest_data': {'name': 'Ana'}}
        body.update(extra)
        return self.client.post('/orders/create/', json.dumps(body), content_type='application/json')

    def test_wrapper_price_is_added_and_snapshotted(self):
        resp = self.order(wrapper_id=self.wrapper.id)
        self.assertEqual(resp.status_code, 201, resp.content)
        data = resp.json()
        self.assertAlmostEqual(data['total'], 15.25)
        self.assertIn('Envoltura: Kraft ($3.25)', data['whatsapp_message'])
        self.wrapper.price = Decimal('9.00')
        self.wrapper.save()
        from apps.orders.models import Order
        self.assertEqual(Order.objects.get(id=data['id']).bouquet.wrapper_price, Decimal('3.25'))

    def test_hidden_wrapper_is_rejected(self):
        self.wrapper.is_active = False
        self.wrapper.save()
        self.assertEqual(self.order(wrapper_id=self.wrapper.id).status_code, 400)

    def test_without_choice_uses_first_active_wrapper(self):
        resp = self.order()
        self.assertEqual(resp.status_code, 201)
        from apps.orders.models import Order
        self.assertEqual(Order.objects.get(id=resp.json()['id']).bouquet.wrapper.name, 'Clásica')


@override_settings(MEDIA_ROOT=TMP_MEDIA)
class FlowerUploadTests(TestCase):
    def setUp(self):
        self.seller = User.objects.create_user('vend2', 'v2@example.com', 'x-Pass-123', role=User.SELLER)
        self.client.force_login(self.seller)

    def test_uploaded_flower_images_are_trimmed_webp(self):
        data = {'name': 'Rosa real', 'tier': 'l', 'price': '9.00', 'is_active': 'on',
                'image': png_upload(size=(300, 400), name='flor-completa-1.png'),
                'thumbnail': png_upload(size=(300, 400), name='vista-superior-1.png')}
        resp = self.client.post('/catalog/flowers/add/', data)
        self.assertEqual(resp.status_code, 302, getattr(resp, 'context', None) and resp.context['form'].errors)
        flower = Flower.objects.get(name='Rosa real')
        img = Image.open(flower.image.path)
        self.assertEqual(img.format, 'WEBP')
        self.assertEqual(img.size, (180, 300))  # solo la zona visible
        self.assertIn('flor-completa', flower.image.name)


@override_settings(MEDIA_ROOT=TMP_MEDIA, STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ShopAndTagsTests(TestCase):
    """Tienda, etiquetas normalizadas y creaciones (peluches, muñequitos…)."""

    def setUp(self):
        from apps.catalog.models import CreationType, Tag
        self.seller = User.objects.create_user('vend', password='x-pass-123', role=User.SELLER)
        self.kind = CreationType.objects.get(slug='peluches')
        self.tag = Tag.objects.get(slug='tamano')

    def make_creation(self, stock=3, active=True):
        from apps.catalog.models import Creation
        return Creation.objects.create(name='Osito', kind=self.kind, price=Decimal('12.50'), stock=stock,
                                       is_active=active, image=png_upload(transparent=False, name='o.jpg'))

    def test_tag_name_is_normalized_and_duplicates_rejected(self):
        self.client.login(username='vend', password='x-pass-123')
        resp = self.client.post('/catalog/etiquetas/nueva/', {'name': '  Día   de  la Madre ', 'icon': 'corazon'})
        self.assertEqual(resp.status_code, 302)
        from apps.catalog.models import Tag
        tag = Tag.objects.get(slug='dia-de-la-madre')
        self.assertEqual(tag.name, 'Día de la Madre')
        resp = self.client.post('/catalog/etiquetas/nueva/', {'name': 'dia de la madre', 'icon': 'lazo'})
        self.assertEqual(resp.status_code, 200)
        self.assertContains(resp, 'Ya existe')
        self.assertEqual(Tag.objects.filter(slug='dia-de-la-madre').count(), 1)

    def test_unknown_icon_is_refused(self):
        self.client.login(username='vend', password='x-pass-123')
        resp = self.client.post('/catalog/etiquetas/nueva/', {'name': 'Rara', 'icon': '../../x'})
        self.assertEqual(resp.status_code, 200)
        from apps.catalog.models import Tag
        self.assertFalse(Tag.objects.filter(name='Rara').exists())

    def test_customer_cannot_manage_tags(self):
        User.objects.create_user('cli', password='x-pass-123', role=User.CUSTOMER)
        self.client.login(username='cli', password='x-pass-123')
        resp = self.client.post('/catalog/etiquetas/nueva/', {'name': 'Hack', 'icon': 'lazo'})
        self.assertIn(resp.status_code, (302, 403))
        from apps.catalog.models import Tag
        self.assertFalse(Tag.objects.filter(name='Hack').exists())

    def test_creation_saved_with_tag_value(self):
        self.client.login(username='vend', password='x-pass-123')
        resp = self.client.post('/catalog/creaciones/nueva/', {
            'name': 'Muñeco', 'kind': self.kind.pk, 'price': '9.00', 'stock': '2', 'description': '',
            'is_active': 'on', 'image': png_upload(transparent=False, name='m.jpg'),
            f'tag_{self.tag.pk}': 'on', f'tagval_{self.tag.pk}': ' 20 cm '})
        self.assertEqual(resp.status_code, 302, resp.content[:300])
        from apps.catalog.models import Creation
        item = Creation.objects.get(name='Muñeco').tags.get()
        self.assertEqual((item.tag, item.value), (self.tag, '20 cm'))

    def test_shop_lists_active_creations_only(self):
        self.make_creation()
        hidden = self.make_creation(active=False); hidden.name = 'Oculto'; hidden.save()
        resp = self.client.get('/tienda/')
        self.assertEqual(resp.status_code, 200)
        keys = [p['key'] for p in resp.context['products']]
        self.assertIn(f'creacion-{self.kind.creations.get(name="Osito").pk}', keys)
        self.assertNotIn(f'creacion-{hidden.pk}', keys)

    def test_quick_order_for_creation_checks_stock(self):
        from apps.orders.models import Order
        c = self.make_creation(stock=1)
        body = {'product_type': 'creation', 'product_id': c.pk, 'quantity': 2, 'guest_data': {'name': 'Ana'}}
        resp = self.client.post('/orders/quick-order/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 400)
        body['quantity'] = 1
        resp = self.client.post('/orders/quick-order/', json.dumps(body), content_type='application/json')
        self.assertEqual(resp.status_code, 201, resp.content)
        order = Order.objects.get(pk=resp.json()['id'])
        order.status = 'confirmed'; order.save()
        c.refresh_from_db()
        self.assertEqual(c.stock, 0)


@override_settings(MEDIA_ROOT=TMP_MEDIA, STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class EncargoTests(TestCase):
    """Las manualidades del portafolio se consultan por WhatsApp desde la portada y la tienda."""

    def test_portfolio_items_open_as_encargos(self):
        from apps.catalog.models import PortfolioItem
        item = PortfolioItem.objects.create(title='ref interna', image=png_upload(transparent=False, name='p.jpg'))
        for url, ctx_key in (('/', 'sheet_products'), ('/tienda/', 'products')):
            resp = self.client.get(url)
            entry = next(p for p in resp.context[ctx_key] if p['key'] == f'encargo-{item.pk}')
            self.assertEqual((entry['cta'], entry['price']), ('ask', ''))
            self.assertEqual(entry['name'], 'Creación con limpiapipas')   # el título es interno
            self.assertEqual(entry['ref'], 'ref interna')
