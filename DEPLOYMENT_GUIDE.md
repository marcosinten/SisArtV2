# 🚀 Guía Rápida para Desplegar Sysarte en Render

Tu proyecto está **100% configurado** para un despliegue de **1 solo clic en Render**.

---

## 📋 Pasos para Desplegar en Render:

### **Paso 1: Subir tus últimos cambios a GitHub**
Desde tu terminal en Visual Studio Code / Git executa:
```bash
git add .
git commit -m "Preparado para produccion Render y Cloudinary"
git push origin main
```

---

### **Paso 2: Conectar en Render**
1. Entra a tu cuenta en [dashboard.render.com](https://dashboard.render.com/).
2. Haz clic en el botón **New +** (arriba a la derecha) y selecciona **Web Service**.
3. Conecta tu repositorio de GitHub `Sysarte-main`.

---

### **Paso 3: Configuración del Web Service (Si Render te pide llenar campos manualmente)**

- **Name:** `sysarte-estudio-floral` *(o el nombre que prefieras)*
- **Environment:** `Python 3`
- **Build Command:** `./build.sh`
- **Start Command:** `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT --workers 2 --timeout 120`

---

### **Paso 4: Variables de Entorno en Render (Environment Variables)**

Agrega estas 4 variables principales en la pestaña **Environment**:

| Key / Clave | Value / Valor |
|---|---|
| `DJANGO_ENV` | `production` |
| `CLOUDINARY_URL` | `cloudinary://515527241573746:muZr4eFOsOpYuF282hoss3MFFHg@dzfovowgt` |
| `DJANGO_SECRET_KEY` | *(Ingresa una clave secreta larga y aleatoria)* |
| `DATABASE_URL` | *(Pega la URL de tu PostgreSQL en Render o Supabase)* |
| `ALLOWED_HOSTS` | `.onrender.com` |

---

## ✨ ¿Qué ejecutará Render automáticamente?

Al recibir tu código, el script `build.sh` ejecutará en secuencia:
1. `pip install -r requirements.txt` (Instala Django, Gunicorn, Cloudinary, etc.)
2. `python manage.py collectstatic --no-input` (Empaqueta tus archivos estáticos)
3. `python manage.py migrate` (Aplica la estructura de base de datos)
4. `python manage.py seed_flowers` (Carga las flores, imágenes y ramos con el modo **Personalizado de 999 flores**)

¡El proyecto estará en vivo y listo para recibir clientes! 🎉
