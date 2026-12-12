from pathlib import Path

from django import forms
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import UploadedFile

from .models import Flower, Wrapper


class FlowerForm(forms.ModelForm):
    IMAGE_FIELDS = ("thumbnail", "image")
    ALLOWED_EXTENSIONS = {".png", ".webp"}
    ALLOWED_FORMATS = {"PNG", "WEBP"}

    class Meta:
        model = Flower
        fields = [
            "name",
            "tier",
            "price",
            "thumbnail",
            "image",
            "is_active",
            "is_featured",
            "allows_color",
        ]
        labels = {
            "name": "Nombre",
            "tier": "Tamaño",
            "price": "Precio",
            "thumbnail": "Vista superior de la flor",
            "image": "Flor completa",
            "is_active": "Flor activa",
            "is_featured": "Especie destacada",
            "allows_color": "Permite cambiar de color",
        }
        widgets = {
            "thumbnail": forms.FileInput(
                attrs={
                    "accept": ".png,.webp,image/png,image/webp",
                    "class": "flower-upload-input",
                }
            ),
            "image": forms.FileInput(
                attrs={
                    "accept": ".png,.webp,image/png,image/webp",
                    "class": "flower-upload-input",
                }
            ),
        }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        is_create = not self.instance.pk

        required_messages = {
            "thumbnail": "Debes subir una vista superior de la flor.",
            "image": "Debes subir una imagen de la flor completa.",
        }
        invalid_messages = {
            "thumbnail": "La vista superior no es una imagen valida. Usa un archivo PNG o WebP.",
            "image": "La flor completa no es una imagen valida. Usa un archivo PNG o WebP.",
        }

        for field_name in self.IMAGE_FIELDS:
            field = self.fields[field_name]
            field.required = is_create
            field.error_messages["required"] = required_messages[field_name]
            field.error_messages["invalid_image"] = invalid_messages[field_name]

    def _clean_image_field(self, field_name):
        uploaded_file = self.cleaned_data.get(field_name)

        # Existing FieldFile values must remain valid when no replacement is sent.
        if not isinstance(uploaded_file, UploadedFile):
            return uploaded_file

        if uploaded_file.size > 12 * 1024 * 1024:
            raise ValidationError('La imagen pesa demasiado (máximo 12 MB).', code='file_too_large')

        extension = Path(uploaded_file.name).suffix.lower()
        image_format = getattr(getattr(uploaded_file, "image", None), "format", "").upper()
        if extension not in self.ALLOWED_EXTENSIONS or image_format not in self.ALLOWED_FORMATS:
            raise ValidationError(
                "Formato no permitido. Selecciona una imagen PNG o WebP.",
                code="invalid_image_format",
            )

        return uploaded_file

    def clean_thumbnail(self):
        return self._clean_image_field("thumbnail")

    def clean_image(self):
        return self._clean_image_field("image")

    def save(self, commit=True):
        """Recorta al contorno las imágenes nuevas y limita su tamaño, para que
        todas las flores encajen igual en el lienzo y en la portada."""
        import io
        from django.core.files.base import ContentFile
        from PIL import Image

        flower = super().save(commit=False)
        for field_name in self.IMAGE_FIELDS:
            upload = self.cleaned_data.get(field_name)
            if not isinstance(upload, UploadedFile):
                continue
            upload.seek(0)
            img = Image.open(upload).convert("RGBA")
            bbox = img.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
            if bbox:
                img = img.crop(bbox)
            img.thumbnail((1400, 1400), Image.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, "WEBP", quality=90, method=5)
            stem = Path(upload.name).stem or field_name
            getattr(flower, field_name).save(f"{stem}.webp", ContentFile(buf.getvalue()), save=False)
        if commit:
            flower.save()
        return flower


class WrapperForm(forms.ModelForm):
    """Envoltura: el recorte sin fondo llega ya procesado desde el navegador
    (quitar fondo + borrador). Aquí se valida, se recorta al contorno y se genera
    la versión normalizada para el lienzo."""
    MAX_UPLOAD = 12 * 1024 * 1024

    cutout_file = forms.ImageField(required=False, widget=forms.ClearableFileInput(attrs={'accept': 'image/png,image/webp'}))

    class Meta:
        model = Wrapper
        fields = ['name', 'price', 'scale', 'offset_y', 'front_top', 'front_dip', 'is_active', 'order']
        widgets = {
            'name': forms.TextInput(attrs={'placeholder': 'Ej. Corazones rosa', 'maxlength': 80, 'autocomplete': 'off'}),
            'price': forms.NumberInput(attrs={'min': 0, 'step': '0.01', 'inputmode': 'decimal'}),
            'order': forms.NumberInput(attrs={'min': 0, 'step': 1, 'inputmode': 'numeric'}),
            'scale': forms.NumberInput(attrs={'type': 'range', 'min': 0.6, 'max': 1.4, 'step': 0.01}),
            'offset_y': forms.NumberInput(attrs={'type': 'range', 'min': -20, 'max': 20, 'step': 0.5}),
            'front_top': forms.NumberInput(attrs={'type': 'range', 'min': 15, 'max': 70, 'step': 0.5}),
            'front_dip': forms.NumberInput(attrs={'type': 'range', 'min': 30, 'max': 92, 'step': 0.5}),
        }
        labels = {
            'name': 'Nombre',
            'price': 'Precio',
            'is_active': 'Visible para los clientes',
            'order': 'Orden en la lista',
        }

    def clean_price(self):
        price = self.cleaned_data.get('price')
        if price is not None and price < 0:
            raise forms.ValidationError('El precio no puede ser negativo.')
        return price

    def clean(self):
        cleaned = super().clean()
        for field, lo, hi in (('scale', 0.4, 1.6), ('offset_y', -30, 30), ('front_top', 10, 80), ('front_dip', 20, 95)):
            value = cleaned.get(field)
            if value is not None:
                cleaned[field] = max(lo, min(hi, value))
        if cleaned.get('front_top') is not None and cleaned.get('front_dip') is not None \
                and cleaned['front_dip'] <= cleaned['front_top']:
            cleaned['front_dip'] = min(95, cleaned['front_top'] + 5)
        if not self.instance.pk and not cleaned.get('cutout_file'):
            self.add_error(None, 'Sube la foto del ramo envuelto y espera a que se quite el fondo antes de guardar.')
        return cleaned

    def clean_cutout_file(self):
        f = self.cleaned_data.get('cutout_file')
        if not f:
            return f
        if f.size > self.MAX_UPLOAD:
            raise forms.ValidationError('La imagen pesa demasiado (máximo 12 MB).')
        from PIL import Image
        try:
            f.seek(0)
            img = Image.open(f)
            img.load()
        except Exception:
            raise forms.ValidationError('No se pudo leer la imagen. Prueba con otra foto.')
        if 'A' not in img.getbands():
            raise forms.ValidationError('La imagen no tiene fondo transparente. Quita el fondo antes de guardar.')
        alpha = img.getchannel('A')
        if not alpha.point(lambda a: 255 if a > 8 else 0).getbbox():
            raise forms.ValidationError('La imagen quedó vacía. Restaura parte de la funda con el pincel.')
        f.seek(0)
        return f

    def save(self, commit=True):
        import io
        from django.core.files.base import ContentFile
        from PIL import Image

        wrapper = super().save(commit=False)
        upload = self.cleaned_data.get('cutout_file')
        geometry_changed = any(k in self.changed_data for k in ('scale', 'offset_y'))

        cutout_img = None
        if upload:
            upload.seek(0)
            cutout_img = Image.open(upload).convert('RGBA')
            bbox = cutout_img.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
            if bbox:
                cutout_img = cutout_img.crop(bbox)
            cutout_img.thumbnail((1400, 1400), Image.LANCZOS)
            buf = io.BytesIO()
            cutout_img.save(buf, 'WEBP', quality=92, method=5)
            wrapper.cutout.save('recorte.webp', ContentFile(buf.getvalue()), save=False)
        elif wrapper.cutout and (geometry_changed or not wrapper.image):
            with wrapper.cutout.open('rb') as fh:
                cutout_img = Image.open(fh).convert('RGBA')

        if cutout_img is not None:
            canvas = wrapper.normalize(cutout_img, wrapper.scale, wrapper.offset_y)
            buf = io.BytesIO()
            canvas.save(buf, 'WEBP', quality=88, method=5)
            wrapper.image.save('envoltura.webp', ContentFile(buf.getvalue()), save=False)

        if commit:
            wrapper.save()
        return wrapper


# ── Tienda: etiquetas, tipos y creaciones ──

from .icons import TAG_ICONS
from .models import Creation, CreationType, Tag


class _IconNameForm(forms.ModelForm):
    """Nombre + icono del sistema (el selector de iconos se pinta en la plantilla)."""

    class Meta:
        fields = ['name', 'icon']
        widgets = {
            'name': forms.TextInput(attrs={'autocomplete': 'off', 'maxlength': 40}),
            'icon': forms.RadioSelect,
        }

    icon_list = TAG_ICONS


class TagForm(_IconNameForm):
    class Meta(_IconNameForm.Meta):
        model = Tag
        labels = {'name': 'Nombre de la etiqueta', 'icon': 'Icono'}


class CreationTypeForm(_IconNameForm):
    class Meta(_IconNameForm.Meta):
        model = CreationType
        labels = {'name': 'Nombre del tipo', 'icon': 'Icono'}


class CreationForm(forms.ModelForm):
    class Meta:
        model = Creation
        fields = ['name', 'kind', 'price', 'stock', 'description', 'image', 'is_active']
        widgets = {
            'description': forms.Textarea(attrs={'rows': 4}),
            'image': forms.FileInput(attrs={'accept': 'image/*'}),
            'price': forms.NumberInput(attrs={'step': '0.01', 'min': '0', 'inputmode': 'decimal'}),
            'stock': forms.NumberInput(attrs={'min': '0', 'inputmode': 'numeric'}),
        }

    def clean_image(self):
        image = self.cleaned_data.get('image')
        if image and getattr(image, 'size', 0) > 12 * 1024 * 1024:
            raise ValidationError('La foto pesa demasiado (máximo 12 MB).')
        return image
