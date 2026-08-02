from .base import *

# En local DEBUG siempre activo salvo que se invalide
DEBUG = env('DEBUG', default=True)

ALLOWED_HOSTS = env.list('ALLOWED_HOSTS', default=['*'])

# Si CLOUDINARY_URL está configurado, usa Cloudinary; si no, usa almacenamiento local
cloudinary_url = env('CLOUDINARY_URL', default='').strip()
if cloudinary_url:
    default_storage = "cloudinary_storage.storage.MediaCloudinaryStorage"
else:
    default_storage = "django.core.files.storage.FileSystemStorage"

STORAGES = {
    "default": {
        "BACKEND": default_storage,
    },
    "staticfiles": {
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
    },
}

