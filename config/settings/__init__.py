import os
from pathlib import Path
import environ

# Leer .env antes de decidir si es local o producción
BASE_DIR = Path(__file__).resolve().parent.parent.parent
env_file = BASE_DIR / '.env'
if env_file.exists():
    environ.Env.read_env(env_file)

env = os.environ.get('DJANGO_ENV', 'production')

if env == 'local':
    from .local import *
else:
    from .pro import *