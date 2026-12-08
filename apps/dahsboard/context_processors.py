import os
import time

from django.conf import settings
from apps.dahsboard.services import get_menu_for_user

# Versión de los archivos estáticos: cambia en cada despliegue (commit de Render)
# o al reiniciar el servidor, no en cada visita. Así el navegador puede guardar
# el CSS/JS en caché entre páginas.
ASSET_VERSION = (os.environ.get('RENDER_GIT_COMMIT') or '')[:8] or str(int(time.time()))

def menu_context(request):
    """
    Makes the dynamic menu and global config available in all templates.
    """
    return {
        'side_menu': get_menu_for_user(request.user),
        'whatsapp_number': getattr(settings, 'WHATSAPP_NUMBER', ''),
        'ASSET_V': ASSET_VERSION,
    }
