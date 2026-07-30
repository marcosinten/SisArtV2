#!/usr/bin/env bash
# script de build para Render.com
set -o errexit

pip install -r requirements.txt
mkdir -p staticfiles
python manage.py collectstatic --no-input
python manage.py migrate
python manage.py seed_flowers
