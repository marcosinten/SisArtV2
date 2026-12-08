import os
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

User = get_user_model()

class Command(BaseCommand):
    help = 'Creates a default seller user for production initialization if none exists'

    def handle(self, *args, **options):
        # Correo, usuario y contraseña vienen del entorno (SELLER_*).
        email = os.environ.get('SELLER_EMAIL', 'sisarte8@gmail.com')
        password = os.environ.get('SELLER_PASSWORD', '')
        username = os.environ.get('SELLER_USERNAME', 'vendedor')

        # Check if the desired seller already exists
        if User.objects.filter(email=email).exists():
            self.stdout.write(self.style.SUCCESS(f'El vendedor {email} ya existe en la base de datos.'))
            return

        # Sin contraseña definida en el entorno no se crea nada: una contraseña
        # por defecto escrita en el código público daría acceso a cualquiera.
        if len(password) < 12:
            self.stdout.write(self.style.WARNING(
                'No se creó el vendedor: define SELLER_PASSWORD (mínimo 12 caracteres) en el entorno.'
            ))
            return

        # Or if someone manually assigned the SELLER role to another user
        if User.objects.filter(role=User.SELLER).exists():
            self.stdout.write(self.style.WARNING('Ya existe un usuario con el rol de VENDEDOR. Asegurando consistencia...'))

        self.stdout.write('Creando usuario vendedor por defecto...')
        try:
            # We use is_staff=True so the seller can potentially access some generic panels if necessary,
            # but is_superuser=False to prevent total system control.
            user = User.objects.create_user(
                username=username,
                email=email,
                password=password,
                role=User.SELLER,
                is_staff=True,
                is_superuser=False,
                is_email_verified=True
            )
            self.stdout.write(self.style.SUCCESS(f'Vendedor creado con éxito: {email}'))
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'Error al crear el vendedor: {str(e)}'))
