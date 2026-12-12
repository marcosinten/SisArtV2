from django.contrib.contenttypes.fields import GenericForeignKey, GenericRelation
from django.contrib.contenttypes.models import ContentType
from django.db import models
from django.utils.text import slugify

from .icons import DEFAULT_ICON, TAG_ICON_CHOICES

class BouquetSize(models.Model):
    name = models.CharField(max_length=50) # Grande, Mediano, Pequeño, Personalizado
    code = models.SlugField(unique=True)
    max_large = models.PositiveIntegerField(default=0)
    max_medium = models.PositiveIntegerField(default=0)
    max_small = models.PositiveIntegerField(default=0)
    base_price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)

    def __str__(self):
        return self.name

class Flower(models.Model):
    TIER_CHOICES = [
        ('l', 'Grande'),
        ('m', 'Mediana'),
        ('s', 'Pequeña'),
    ]
    
    name = models.CharField(max_length=100)
    tier = models.CharField(max_length=1, choices=TIER_CHOICES)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    stock = models.PositiveIntegerField(default=100) # Added stock field
    image = models.ImageField(upload_to='flowers/', null=True, blank=True)
    thumbnail = models.ImageField(upload_to='flowers/thumbs/', null=True, blank=True)
    is_active = models.BooleanField(default=True)
    is_featured = models.BooleanField(default=False)
    # El vendedor decide, viendo la vista previa, si el color se ve bien al pintarla
    allows_color = models.BooleanField('permite cambiar de color', default=True)
    tags = GenericRelation('catalog.TaggedItem')

    def __str__(self):
        return f"{self.name} ({self.get_tier_display()})"

class Service(models.Model):
    title = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    icon = models.CharField(max_length=50, help_text="Emoji o clase de icono (ej: 🧸, 💬)", blank=True, null=True)
    image = models.ImageField(upload_to='services/', null=True, blank=True)
    is_active = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['order']

    def __str__(self):
        return self.title

class PortfolioItem(models.Model):
    title = models.CharField(max_length=100, blank=True, help_text="Opcional, de referencia interna")
    image = models.ImageField(upload_to='portfolio/')
    is_active = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['order', '-created_at']

    def __str__(self):
        return self.title or f"Portafolio #{self.id}"

    def save(self, *args, **kwargs):
        if not self.pk and self.order == 0:
            last_item = PortfolioItem.objects.all().order_by('-order').first()
            if last_item:
                self.order = last_item.order + 1
            else:
                self.order = 1
        super().save(*args, **kwargs)

class PreDesignedBouquet(models.Model):
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2)
    image = models.ImageField(upload_to='pre-designed/')
    stock = models.PositiveIntegerField(default=0)
    size = models.ForeignKey(BouquetSize, on_delete=models.SET_NULL, null=True, blank=True, related_name='predesigned_bouquets')
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    tags = GenericRelation('catalog.TaggedItem')

    def __str__(self):
        return self.name

class Promotion(models.Model):
    name = models.CharField(max_length=100)
    label = models.CharField(max_length=50, default="Galería")
    price = models.DecimalField(max_digits=10, decimal_places=2)
    image = models.ImageField(upload_to='promotions/')
    stars = models.PositiveIntegerField(default=5)
    is_active = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['order']

    def __str__(self):
        return self.name


class Wrapper(models.Model):
    """Envoltura (funda) del ramo que el cliente elige en el diseñador.

    - cutout: la foto subida, ya sin fondo y recortada al contorno.
    - image: la misma funda colocada en un lienzo de 800×1200 con el mismo hueco
      que la envoltura clásica, para que encaje igual en el lienzo de escritorio,
      el de móvil y la imagen del pedido. Se genera al guardar (ver normalize()).
    - Sin imagen = envoltura clásica incluida en el sistema (admite cambiar de color).
    - front_top / front_dip: dónde se recorta la capa delantera en forma de V
      (en % del lienzo) para tapar los tallos de las flores.
    """
    CANVAS = (800, 1200)
    CONTENT_BOX = (15, 155, 792, 1100)  # hueco de la envoltura clásica

    name = models.CharField('nombre', max_length=80)
    price = models.DecimalField('precio', max_digits=10, decimal_places=2, default=0)
    cutout = models.ImageField('recorte sin fondo', upload_to='envolturas/recortes/', null=True, blank=True)
    image = models.ImageField('imagen para el lienzo', upload_to='envolturas/', null=True, blank=True)
    scale = models.FloatField('tamaño', default=1.0)
    offset_y = models.FloatField('desplazamiento vertical (%)', default=0)
    front_top = models.FloatField('inicio de la solapa delantera (%)', default=40)
    front_dip = models.FloatField('vértice de la V (%)', default=68)
    is_active = models.BooleanField('visible para clientes', default=True)
    order = models.PositiveIntegerField('orden', default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['order', 'id']
        verbose_name = 'envoltura'
        verbose_name_plural = 'envolturas'

    def __str__(self):
        return self.name

    @property
    def is_classic(self):
        return not self.image

    @property
    def flower_shift(self):
        """Cuánto bajan las flores (en % del lienzo) para salir de la boca de
        esta funda. La clásica tiene la solapa al 40 %."""
        return round((self.front_top or 40) - 40, 2)

    @classmethod
    def normalize(cls, cutout, scale=1.0, offset_y=0.0):
        """Coloca el recorte (PIL RGBA) en el lienzo estándar. Devuelve PIL RGBA."""
        from PIL import Image
        img = cutout.convert('RGBA')
        bbox = img.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
        if bbox:
            img = img.crop(bbox)
        x0, y0, x1, y1 = cls.CONTENT_BOX
        bw, bh = x1 - x0, y1 - y0
        scale = max(0.4, min(1.6, float(scale or 1)))
        fit = min(bw / img.width, bh / img.height) * scale
        # Nunca más grande que el lienzo: si no, los bordes se cortarían en recto
        fit = min(fit, cls.CANVAS[0] / img.width, cls.CANVAS[1] / img.height)
        nw, nh = max(1, round(img.width * fit)), max(1, round(img.height * fit))
        img = img.resize((nw, nh), Image.LANCZOS)
        canvas = Image.new('RGBA', cls.CANVAS, (0, 0, 0, 0))
        x = round(x0 + (bw - nw) / 2)
        y = round(y1 - nh + float(offset_y or 0) / 100 * cls.CANVAS[1])
        canvas.paste(img, (x, y), img)  # admite desplazamientos fuera del lienzo
        return canvas


# ─────────────────────────────────────────────────────────────
# Tienda: creaciones (peluches, muñequitos, manualidades…) y etiquetas
# ─────────────────────────────────────────────────────────────

class _NamedWithIcon(models.Model):
    """Nombre único sin importar mayúsculas ni tildes («Colores» = «colores»),
    con un icono propio del sistema."""
    name = models.CharField('nombre', max_length=40)
    slug = models.SlugField(unique=True, max_length=50, editable=False)
    icon = models.CharField('icono', max_length=20, choices=TAG_ICON_CHOICES, default=DEFAULT_ICON)
    order = models.PositiveIntegerField('orden', default=0)

    class Meta:
        abstract = True
        ordering = ['order', 'name']

    def __str__(self):
        return self.name

    def clean(self):
        from django.core.exceptions import ValidationError
        self.name = ' '.join((self.name or '').split())
        slug = slugify(self.name)
        if not slug:
            raise ValidationError({'name': 'Escribe un nombre.'})
        if type(self).objects.filter(slug=slug).exclude(pk=self.pk).exists():
            raise ValidationError({'name': f'Ya existe «{self.name}».'})

    def save(self, *args, **kwargs):
        self.name = ' '.join((self.name or '').split())
        self.slug = slugify(self.name)[:50]
        super().save(*args, **kwargs)


class CreationType(_NamedWithIcon):
    """Tipo de creación que define el vendedor: Peluches, Muñequitos, Manualidades…"""

    class Meta(_NamedWithIcon.Meta):
        verbose_name = 'tipo de creación'
        verbose_name_plural = 'tipos de creación'


class Tag(_NamedWithIcon):
    """Etiqueta reutilizable (Detalle, Colores, Tamaño, Popular…). Se guarda una
    sola vez y se asigna a cualquier producto con TaggedItem."""

    class Meta(_NamedWithIcon.Meta):
        verbose_name = 'etiqueta'
        verbose_name_plural = 'etiquetas'


class Creation(models.Model):
    """Cualquier otra cosa hecha a mano que se vende en la tienda."""
    name = models.CharField('nombre', max_length=100)
    kind = models.ForeignKey(CreationType, on_delete=models.PROTECT, related_name='creations', verbose_name='tipo')
    description = models.TextField('descripción', blank=True)
    price = models.DecimalField('precio', max_digits=10, decimal_places=2)
    stock = models.PositiveIntegerField('disponibles', default=1)
    image = models.ImageField('foto', upload_to='creaciones/')
    is_active = models.BooleanField('visible en la tienda', default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    tags = GenericRelation('catalog.TaggedItem')

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'creación'
        verbose_name_plural = 'creaciones'

    def __str__(self):
        return self.name


class TaggedItem(models.Model):
    """Una etiqueta puesta en un producto (ramo, flor o creación), con un valor
    opcional: «Tamaño» → «30 cm». Sin valor funciona como etiqueta suelta."""
    tag = models.ForeignKey(Tag, on_delete=models.CASCADE, related_name='items')
    content_type = models.ForeignKey(ContentType, on_delete=models.CASCADE)
    object_id = models.PositiveIntegerField()
    product = GenericForeignKey('content_type', 'object_id')
    value = models.CharField('valor', max_length=60, blank=True)

    class Meta:
        ordering = ['tag__order', 'tag__name']
        constraints = [
            models.UniqueConstraint(fields=['tag', 'content_type', 'object_id'], name='unique_tag_per_product'),
        ]
        indexes = [models.Index(fields=['content_type', 'object_id'])]

    def __str__(self):
        return f'{self.tag.name}: {self.value}' if self.value else self.tag.name
