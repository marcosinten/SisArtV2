from .base import *

# Middleware explícito para asegurar que WhiteNoise sea el primero tras SecurityMiddleware
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

# En producción DEBUG desactivado
DEBUG = False

# La clave secreta firma sesiones y enlaces de recuperación de contraseña:
# nunca puede ser una conocida. Si falta, el despliegue se detiene (Render
# mantiene la versión anterior en marcha) en lugar de arrancar inseguro.
from django.core.exceptions import ImproperlyConfigured
if not env('DJANGO_SECRET_KEY', default='') or len(SECRET_KEY) < 40:
    raise ImproperlyConfigured(
        'Define DJANGO_SECRET_KEY en Render (Environment) con al menos 40 caracteres aleatorios.'
    )

# HTTPS: Render termina TLS en su proxy y ya redirige http→https
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SECURE_HSTS_SECONDS = 60 * 60 * 24 * 365
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SECURE_HSTS_PRELOAD = False
SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'
SECURE_CROSS_ORIGIN_OPENER_POLICY = 'same-origin'
CSRF_TRUSTED_ORIGINS = env.list('CSRF_TRUSTED_ORIGINS', default=['https://*.onrender.com'])
ALLOWED_HOSTS = env.list('ALLOWED_HOSTS', default=['.onrender.com', 'localhost', '127.0.0.1'])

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
        "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
    },
}
WHITENOISE_MANIFEST_STRICT = False
WHITENOISE_USE_FINDERS = True # Fallback por si collectstatic falla o es parcial


# Configuración de Anymail para usar API de Brevo en la nube (salta el bloqueo SMTP port 587 de Render)
INSTALLED_APPS += ['anymail']
EMAIL_BACKEND = "anymail.backends.sendinblue.EmailBackend"
ANYMAIL = {
    "SENDINBLUE_API_KEY": env("BREVO_API_KEY", default=""),
}
# Avisos de `check --deploy` revisados y aceptados:
#  W008: Render ya redirige http→https en su proxy (una segunda redirección
#        aquí rompería sus comprobaciones internas por http).
#  W005/W021: HSTS para subdominios y la lista de precarga no aplican a una
#        dirección *.onrender.com que no es nuestra.
SILENCED_SYSTEM_CHECKS = ['security.W008', 'security.W005', 'security.W021']
