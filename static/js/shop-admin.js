/* Panel del vendedor · Tienda: vista previa de etiqueta,
   selector de etiquetas y foto de la creación. */
(function () {
  'use strict';

  // Las confirmaciones de borrado (form[data-confirm]) las muestra sis-confirm.js

  // Formulario de etiqueta/tipo: el chip de muestra sigue al nombre y al icono
  var nameInput = document.querySelector('.sa-form input[name="name"]');
  var previewName = document.querySelector('[data-preview-name]');
  var previewUse = document.querySelector('[data-preview-use]');
  if (nameInput && previewName) {
    nameInput.addEventListener('input', function () {
      previewName.textContent = nameInput.value.trim() || 'Nombre';
    });
  }
  if (previewUse) {
    var base = previewUse.getAttribute('href').split('#')[0];
    document.querySelectorAll('.sa-icon-option input').forEach(function (radio) {
      radio.addEventListener('change', function () {
        previewUse.setAttribute('href', base + '#tg-' + radio.value);
        if (nameInput && !nameInput.value.trim()) previewName.textContent = radio.dataset.iconLabel;
      });
    });
  }

  // Selector de etiquetas: el campo de valor aparece al marcar la etiqueta
  document.querySelectorAll('[data-tag-row]').forEach(function (row) {
    var box = row.querySelector('input[type="checkbox"]');
    var value = row.querySelector('.tag-picker-value');
    box.addEventListener('change', function () {
      row.classList.toggle('is-on', box.checked);
      value.hidden = !box.checked;
      if (box.checked) value.focus({ preventScroll: true });
    });
  });

  // Foto de la creación: vista previa inmediata
  var photo = document.querySelector('[data-photo]');
  if (photo) {
    var input = photo.querySelector('input[type="file"]');
    var img = photo.querySelector('[data-photo-preview]');
    var text = photo.querySelector('[data-photo-text]');
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      img.src = URL.createObjectURL(file);
      img.hidden = false;
      text.textContent = 'Cambiar foto';
    });
  }
})();
