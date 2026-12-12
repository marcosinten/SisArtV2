import os
import time

from django.conf import settings
from apps.dahsboard.services import get_menu_for_user
from apps.dahsboard.store import whatsapp_number

# Versión de los archivos estáticos: cambia en cada despliegue (commit de Render)
# o al reiniciar el servidor, no en cada visita. Así el navegador puede guardar
# el CSS/JS en caché entre páginas.
ASSET_VERSION = (os.environ.get('RENDER_GIT_COMMIT') or '')[:8] or str(int(time.time()))


def _dev_asset_version():
    """En desarrollo, la versión cambia cuando cambia cualquier CSS/JS."""
    latest = 0
    for folder in getattr(settings, 'STATICFILES_DIRS', []):
        for root, _dirs, files in os.walk(folder):
            for name in files:
                if name.endswith(('.css', '.js', '.svg')):
                    latest = max(latest, os.path.getmtime(os.path.join(root, name)))
    return str(int(latest)) or ASSET_VERSION

def menu_context(request):
    """
    Makes the dynamic menu and global config available in all templates.
    """
    return {
        'side_menu': get_menu_for_user(request.user),
        'whatsapp_number': whatsapp_number(),
        'ASSET_V': _dev_asset_version() if settings.DEBUG else ASSET_VERSION,
    }
