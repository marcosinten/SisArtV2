from pathlib import Path

from django import forms
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import UploadedFile

from .models import Flower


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
        ]
        labels = {
            "name": "Nombre",
            "tier": "Tamaño",
            "price": "Precio",
            "thumbnail": "Vista superior de la flor",
            "image": "Flor completa",
            "is_active": "Flor activa",
            "is_featured": "Especie destacada",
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
