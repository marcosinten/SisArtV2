import logging

from django.db import transaction
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
import base64
import uuid
from apps.catalog.models import Flower, BouquetSize, Wrapper
from apps.bouquet.models import Bouquet, BouquetItem
from apps.discounts.models import Coupon
from apps.orders.models import Order
from django.conf import settings
from decimal import Decimal


logger = logging.getLogger(__name__)

def create_order(request, *, user=None, guest_data=None, size_code, flowers_data, wrap_data=None, coupon_code=None, wrapper_id=None):
    """
    Orchestrates the order creation process with server-side price validation.
    """
    
    # 1. Validate Bouquet Size
    try:
        size = BouquetSize.objects.get(code=size_code)
    except BouquetSize.DoesNotExist:
        raise ValidationError(f"El tamaño de ramo '{size_code}' no existe.")

    # 2. Validate Tier Limits and fetch DB prices
    tier_counts = {'l': 0, 'm': 0, 's': 0}
    flower_ids = [f['flower_id'] for f in flowers_data]
    flowers_db = {f.id: f for f in Flower.objects.filter(id__in=flower_ids, is_active=True)}
    
    for f_data in flowers_data:
        flower = flowers_db.get(f_data['flower_id'])
        if not flower:
            raise ValidationError(f"Flor con ID {f_data['flower_id']} no existe o no está activa.")
        tier_counts[flower.tier] += 1

    # Stock: cuenta cuántas veces se repite cada flor (5 anémonas necesitan 5 en stock)
    from collections import Counter
    for flower_id, needed in Counter(flower_ids).items():
        flower = flowers_db[flower_id]
        if flower.stock < needed:
            disponible = f"solo quedan {flower.stock}" if flower.stock else "no quedan"
            raise ValidationError(f"Lo sentimos, {disponible} de {flower.name}.")

    if size.code == 'personalizado':
        has_minimum = tier_counts['l'] >= 1 or tier_counts['m'] >= 2 or tier_counts['s'] >= 3
        if not has_minimum:
            raise ValidationError(
                "El ramo personalizado necesita al menos 1 flor grande, "
                "2 medianas o 3 pequeñas."
            )
    else:
        expected_counts = {
            'l': size.max_large,
            'm': size.max_medium,
            's': size.max_small,
        }
        tier_names = {'l': 'grandes', 'm': 'medianas', 's': 'pequeñas'}
        invalid_tiers = [
            f"{tier_names[tier]}: esperadas {expected_counts[tier]}, recibidas {tier_counts[tier]}"
            for tier in ('l', 'm', 's')
            if tier_counts[tier] != expected_counts[tier]
        ]
        if invalid_tiers:
            raise ValidationError(
                "La composición debe coincidir con el tamaño seleccionado. "
                + "; ".join(invalid_tiers)
                + "."
            )

    # 2.5 Envoltura: debe existir y estar visible. Sin elección se usa la primera activa.
    wrappers = Wrapper.objects.filter(is_active=True)
    if wrapper_id not in (None, ''):
        try:
            wrapper = wrappers.get(pk=int(wrapper_id))
        except (Wrapper.DoesNotExist, ValueError, TypeError):
            raise ValidationError("La envoltura elegida ya no está disponible. Elige otra, por favor.")
    else:
        wrapper = wrappers.first()

    with transaction.atomic():
        # 3. Create Bouquet
        bouquet = Bouquet.objects.create(
            size=size,
            user=user,
            wrapper=wrapper,
            wrapper_name=wrapper.name if wrapper else '',
            wrapper_price=wrapper.price if wrapper else Decimal('0.00'),
        )
        
        total_flowers_price = Decimal('0.00')
        for f_data in flowers_data:
            flower = flowers_db[f_data['flower_id']]
            
            # Stock management validation only (decrement moved to confirmation)
            if f_data.get('color') and not flower.allows_color:
                raise ValidationError(f"La flor {flower.name} no se puede pedir en otro color.")

            BouquetItem.objects.create(
                bouquet=bouquet,
                flower=flower,
                x=f_data['x'],
                y=f_data['y'],
                scale=f_data.get('scale', 1.0),
                rotation=f_data.get('rotation', 0.0),
                color=f_data.get('color', ''),
                price_snapshot=flower.price
            )
            total_flowers_price += flower.price
        
        bouquet.total_price = size.base_price + total_flowers_price + bouquet.wrapper_price
        bouquet.save()

        # 4. Handle Discount/Coupon Logic
        discount_amount = Decimal('0.00')
        coupon = None
        
        # Best applicable discount logic
        discount_amount = _calculate_best_discount(bouquet, coupon_code)

        # 5. Create Order
        # UUID is handled by default in the model now
        order = Order.objects.create(
            user=user,
            guest_name=guest_data.get('name') if guest_data else None,
            guest_email=guest_data.get('email') if guest_data else None,
            guest_phone=guest_data.get('phone') if guest_data else None,
            bouquet=bouquet,
            total_amount=bouquet.total_price,
            discount_amount=discount_amount,
            final_amount=bouquet.total_price - discount_amount
        )

        # 5.5 Generate Bouquet Image server-side using Pillow
        try:
            img_file = _generate_bouquet_image_pillow(order.bouquet, str(order.tracking_token), wrap_data)
            if img_file:
                order.bouquet_image.save(img_file[0], img_file[1], save=True)
        except Exception as e:
            logger.error("No se pudo guardar la foto del ramo del pedido #%s: %s", order.id, e)

    # 6. Generate WhatsApp Message
    whatsapp_message_text = _generate_whatsapp_message(request, order)

    return order, whatsapp_message_text 

def _calculate_best_discount(bouquet, coupon_code):
    """Descuento del ramo, igual al que el cliente ve en el diseñador:
    cada flor con su mejor oferta (la misma función que pinta los precios).
    Un cupón válido se usa si descuenta más. Nunca supera el total."""
    from django.utils import timezone
    from apps.discounts.models import Coupon
    from apps.discounts.services import get_discounted_price_info
    now = timezone.now()

    items_discount = sum(
        (get_discounted_price_info(item.flower)['discount_amount'] for item in bouquet.items.select_related('flower')),
        Decimal('0.00'),
    )
    best = items_discount
    if coupon_code:
        coupon = Coupon.objects.filter(code=coupon_code, is_active=True, valid_from__lte=now, valid_to__gte=now).first()
        if coupon:
            best = max(best, bouquet.total_price * coupon.discount_percentage / 100)
    best = min(best, bouquet.total_price)
    return Decimal(best).quantize(Decimal('0.01'))

def _generate_whatsapp_message(request, order):
    from collections import Counter
    client_name = order.user.get_full_name() if order.user else (order.guest_name or "Invitado")
    size_name = order.bouquet.size.name if order.bouquet and order.bouquet.size else "Estándar"

    from apps.bouquet.colors import color_name
    flower_counts = Counter(
        (item.flower.name, color_name(item.color)) for item in order.bouquet.items.all()
    )
    flower_lines = "\n".join(
        f"  - {name}{f' ({color.lower()})' if color else ''}: {count}"
        for (name, color), count in flower_counts.items()
    )

    wrapper_line = ''
    if order.bouquet and order.bouquet.wrapper_name:
        wrapper_line = f"  - Envoltura: {order.bouquet.wrapper_name} (${order.bouquet.wrapper_price:.2f})\n"

    price_lines = f"  Subtotal: ${order.total_amount:.2f}"
    if order.discount_amount > 0:
        price_lines += f"\n  Descuento: -${order.discount_amount:.2f}"
    price_lines += f"\n  Total: ${order.final_amount:.2f}"

    if design_photo_url(request, order):
        photo_line = f"Foto de mi diseño: {order_photo_page_url(request, order)}\n\n"
    else:
        photo_line = f"Seguimiento: {order_track_url(request, order)}\n\n"

    msg = (
        f"Hola, soy {client_name} y me gustaría confirmar mi pedido.\n\n"
        f"*Ramo personalizado · Tamaño {size_name}*\n"
        f"{flower_lines}\n"
        f"{wrapper_line}\n"
        f"{price_lines}\n\n"
        f"{photo_line}"
        f"Mi número de pedido es el *#{order.id}*. ¿Me podrías confirmar el pedido, por favor?"
    )
    return msg


def design_photo_url(request, order):
    """URL absoluta de la foto del ramo diseñado (Cloudinary ya la da absoluta)."""
    if not order.bouquet_image:
        return ''
    try:
        url = order.bouquet_image.url
    except Exception:
        return ''
    if url.startswith('http'):
        return url
    return request.build_absolute_uri(url) if request is not None else url


def order_photo_page_url(request, order):
    """Página de Sisart con la foto del pedido. Es el enlace que va en el
    WhatsApp: muestra la dirección del sitio y una vista previa con la foto,
    en vez de la dirección larga de Cloudinary."""
    from django.urls import reverse
    path = reverse('order_photo', args=[order.tracking_token])
    return request.build_absolute_uri(path) if request is not None else path


def order_track_url(request, order):
    """Enlace al seguimiento del pedido (va en el WhatsApp si no hay foto)."""
    from django.urls import reverse
    path = reverse('orders:track', args=[order.tracking_token])
    return request.build_absolute_uri(path) if request is not None else path


def share_image_url(url):
    """Versión cuadrada y liviana de la foto para la vista previa de WhatsApp
    (Cloudinary la genera al vuelo; otras direcciones se dejan igual)."""
    marker = '/image/upload/'
    if 'res.cloudinary.com' in url and marker in url:
        return url.replace(marker, marker + 'c_pad,w_600,h_600,b_rgb:FBF7F4,q_auto:good,f_jpg/', 1)
    return url


def order_photo_url(request, order):
    """Foto del pedido, sea un ramo del diseñador o un producto de la tienda."""
    return design_photo_url(request, order) or item_photo_url(request, order)


def item_photo_url(request, order, fallback=None):
    """URL absoluta de la foto de un pedido de la tienda: la copia guardada en el
    pedido o, si no se pudo copiar, la del producto."""
    for field in (order.item_image, fallback):
        if not field or not getattr(field, 'name', ''):
            continue
        try:
            url = field.url
        except Exception:
            continue
        if url.startswith('http'):
            return url
        return request.build_absolute_uri(url) if request is not None else url
    return ''


def _generate_bouquet_image_pillow(bouquet, tracking_token, wrap_data=None):
    """
    Generate a bouquet image server-side using Pillow.
    Composites wrap (back), flower PNG images, and wrap (front) onto a beige canvas.
    """
    try:
        from PIL import Image, ImageDraw, ImageColor, ImageChops, ImageEnhance
        import io, os
        from django.conf import settings

        # Match frontend 400x650 aspect ratio (1.625)
        # Using 600x975 (600 * 1.625 = 975)
        W, H = 600, 975
        # Si el diseñador envía el tamaño real del lienzo, la foto conserva su
        # proporción (en móvil el lienzo es más alargado que en escritorio)
        stage_w = float(wrap_data.get('stage_w') or 0) if wrap_data else 0
        stage_h = float(wrap_data.get('stage_h') or 0) if wrap_data else 0
        if stage_w >= 150 and stage_h >= 150:
            H = int(max(780, min(1300, W * stage_h / stage_w)))
        box = wrap_data.get('box') if wrap_data else None
        # Light beige background
        base = Image.new('RGBA', (W, H), (253, 249, 244, 255))

        wrapper = getattr(bouquet, 'wrapper', None)
        front_top = (wrapper.front_top if wrapper else 40) / 100
        front_dip = (wrapper.front_dip if wrapper else 68) / 100

        # Envoltura subida por el vendedor: se usa tal cual (sin teñir)
        def get_photo_wrap_layer():
            if not wrapper or not wrapper.image:
                return None
            try:
                url = getattr(wrapper.image, 'url', '')
                if url.startswith('http'):
                    import urllib.request
                    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
                    with urllib.request.urlopen(req, timeout=20) as response:
                        return Image.open(io.BytesIO(response.read())).convert('RGBA')
                with wrapper.image.open('rb') as fh:
                    return Image.open(fh).convert('RGBA')
            except Exception as exc:
                print(f"No se pudo cargar la envoltura {wrapper.pk}: {exc}")
                return None

        # Helper to load and process wrap color
        def get_wrap_layer(color_hex):
            photo = get_photo_wrap_layer()
            if photo is not None:
                return photo
            if not color_hex: color_hex = "#e8dfcc"
            
            # The wrapper is a static asset not tracked in media on prod, load it from the static folder locally.
            texture_path = os.path.join(settings.BASE_DIR, "apps", "bouquet", "static", "bouquet", "img", "envoltura.png")
            if not os.path.exists(texture_path):
                # Fallback to media just in case someone deletes it from static
                texture_path = os.path.join(settings.MEDIA_ROOT, "envoltura.png")
                if not os.path.exists(texture_path):
                    return None
            
            texture = Image.open(texture_path).convert('RGBA')
            rgb = ImageColor.getrgb(color_hex)
            color_layer = Image.new('RGBA', texture.size, rgb + (255,))
            mult_rgb = ImageChops.multiply(texture.convert('RGB'), color_layer.convert('RGB'))
            result = mult_rgb.convert('RGBA')
            result.putalpha(texture.getchannel('A'))
            return result

        wrap_color = wrap_data.get('color') if wrap_data else "#e8dfcc"
        wrap_scale = float(wrap_data.get('scale', 1.0)) if wrap_data else 1.0
        wrap_x_off = float(wrap_data.get('x', 0)) if wrap_data else 0
        wrap_y_off = float(wrap_data.get('y', 0)) if wrap_data else 0
        wrap_layout = wrap_data.get('layout') if wrap_data else None

        # Draw Wrap Back
        wrap_img = get_wrap_layer(wrap_color)
        pos_x, pos_y = 0, 0
        sw, sh = 0, 0
        if wrap_img and box:
            # Posición y tamaño exactos que tenía la envoltura en pantalla
            sw = max(1, int(W * box['w'] / 100))
            sh = max(1, int(H * box['h'] / 100))
            wrap_img_scaled = wrap_img.resize((sw, sh), Image.LANCZOS)
            back_img = ImageEnhance.Brightness(wrap_img_scaled).enhance(0.85)
            pos_x = int(W * box['x'] / 100)
            pos_y = int(H * box['y'] / 100)
            base.paste(back_img, (pos_x, pos_y), back_img)
        elif wrap_img:
            # Base width before scaling in frontend is 400px (matches .wrap-part width)
            base_w = 400 * 1.5
            sw = int(base_w * wrap_scale)
            # Find aspect ratio of raw image to calculate height
            aspect = wrap_img.height / wrap_img.width
            sh = int(sw * aspect)
            
            # Desktop reserves a safe area below the wrap. Keep the legacy
            # anchor for mobile and older orders so their composition is unchanged.
            # Unscaled frontend height = 400 * aspect
            frontend_bottom = 24 if wrap_layout == 'desktop' else -50
            frontend_bottom_edge = 650 - frontend_bottom
            frontend_unscaled_h = 400 * aspect
            frontend_cy = frontend_bottom_edge - (frontend_unscaled_h / 2)
            
            # Convert to backend coordinates
            cy = frontend_cy * 1.5
            
            wrap_img_scaled = wrap_img.resize((sw, sh), Image.LANCZOS)
            back_img = ImageEnhance.Brightness(wrap_img_scaled).enhance(0.85)
            
            # Calculate final positions
            pos_x = int((W / 2) - (sw / 2) + (wrap_x_off * 1.5))
            pos_y = int(cy - (sh / 2) + (wrap_y_off * 1.5))
            base.paste(back_img, (pos_x, pos_y), back_img)

        # Draw Flowers
        import urllib.request
        items = list(bouquet.items.all().select_related('flower'))
        for item in items:
            flower = item.flower
            if not flower.image or not flower.image.name: continue
            
            try:
                image_data = None
                image_url = getattr(flower.image, 'url', None)
                
                if image_url and image_url.startswith('http'):
                    req = urllib.request.Request(image_url, headers={'User-Agent': 'Mozilla/5.0'})
                    with urllib.request.urlopen(req) as response:
                        image_data = response.read()
                else:
                    # Fallback for local files
                    if hasattr(flower.image, 'path') and os.path.exists(flower.image.path):
                        with open(flower.image.path, 'rb') as f:
                            image_data = f.read()
                    else:
                        with flower.image.open('rb') as f:
                            image_data = f.read()
                            
                if not image_data: continue
                f_img = Image.open(io.BytesIO(image_data)).convert('RGBA')
                if getattr(item, 'color', ''):
                    from apps.bouquet.recolor import recolor
                    f_img = recolor(f_img, item.color)
            except Exception as e:
                print(f"Error loading flower image {flower.name}: {e}")
                continue
            
            # Intelligent Stem Hiding (Gradient Mask)
            # Replicates CSS: mask-image: linear-gradient(to bottom, black 35%, transparent 68%)
            w, h = f_img.size
            # Vectorized gradient using numpy (much faster than pixel-by-pixel loop)
            try:
                import numpy as np
                ys = np.arange(h, dtype=np.float32)
                alphas = np.where(
                    ys < 0.35 * h, 255,
                    np.where(
                        ys > 0.68 * h, 0,
                        (255 * (1 - (ys - 0.35 * h) / (0.68 * h - 0.35 * h))).astype(np.float32)
                    )
                ).clip(0, 255).astype(np.uint8)
                col_mask = Image.fromarray(alphas[:, np.newaxis], mode='L')
            except ImportError:
                # Fallback: still use pixel loop if numpy is unavailable
                col_mask = Image.new('L', (1, h), 255)
                for y in range(h):
                    if y < 0.35 * h:
                        alpha = 255
                    elif y > 0.68 * h:
                        alpha = 0
                    else:
                        ratio = (y - 0.35 * h) / (0.68 * h - 0.35 * h)
                        alpha = int(255 * (1 - ratio))
                    col_mask.putpixel((0, y), alpha)

            mask = col_mask.resize((w, h), Image.NEAREST)
            f_img.putalpha(ImageChops.multiply(f_img.getchannel('A'), mask))

            base_size = 200
            scaled_size = int(base_size * float(item.scale) * (W / (stage_w if stage_w >= 150 else 400)))
            scaled_size = max(30, min(scaled_size, W))
            f_img = f_img.resize((scaled_size, scaled_size), Image.LANCZOS)
            f_img = f_img.rotate(-float(item.rotation), expand=True, resample=Image.BICUBIC)
            
            cx, cy = int((float(item.x)/100)*W), int((float(item.y)/100)*H)
            base.paste(f_img, (cx - f_img.width//2, cy - f_img.height//2), f_img)

        # Draw Wrap Front (Clipped)
        if wrap_img:
            front_img = wrap_img_scaled 
            mask = Image.new('L', front_img.size, 0)
            draw = ImageDraw.Draw(mask)
            w_pts, h_pts = front_img.size
            poly = [
                (0, h_pts * front_top),
                (w_pts * 0.48, h_pts * front_dip),
                (w_pts * 0.52, h_pts * front_dip),
                (w_pts, h_pts * front_top),
                (w_pts, h_pts),
                (0, h_pts)
            ]
            draw.polygon(poly, fill=255)
            final_mask = ImageChops.multiply(front_img.getchannel('A'), mask)
            base.paste(front_img, (pos_x, pos_y), final_mask)

        # Save to bytes
        output = io.BytesIO()
        base.convert('RGB').save(output, format='JPEG', quality=90)
        output.seek(0)
        filename = f"bouquet_{tracking_token}.jpg"
        return (filename, ContentFile(output.read(), name=filename))

    except Exception as e:
        print(f"Pillow compositing error: {e}")
        import traceback
        traceback.print_exc()
        return None
