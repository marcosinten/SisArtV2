/* Diseños de clientes: elegir varios ramos y eliminarlos de una vez.
   «Seleccionar todo» marca los de esta página; si hay más páginas, ofrece
   elegir todos los del filtro (el servidor los vuelve a buscar con los mismos filtros). */
(function () {
  'use strict';
  var form = document.querySelector('[data-bulk]');
  if (!form) return;

  var boxes = Array.prototype.slice.call(document.querySelectorAll('[data-select]'));
  var all = form.querySelector('[data-select-all]');
  var label = form.querySelector('[data-bulk-label]');
  var matchingBtn = form.querySelector('[data-select-matching]');
  var allMatching = form.querySelector('[data-all-matching]');
  var del = form.querySelector('[data-bulk-delete]');
  var total = parseInt(form.dataset.total, 10) || 0;

  if (!boxes.length) { all.disabled = true; }

  function chosen() { return boxes.filter(function (b) { return b.checked; }).length; }

  function render() {
    var n = chosen();
    var everything = allMatching.value === '1';
    all.checked = boxes.length > 0 && n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
    boxes.forEach(function (b) { b.closest('[data-design]').classList.toggle('is-selected', b.checked); });

    if (everything) {
      label.textContent = 'Los ' + total + ' de este filtro';
    } else {
      label.textContent = n ? n + (n === 1 ? ' elegido' : ' elegidos') : 'Seleccionar todo';
    }
    // Solo tiene sentido ofrecer «todos los del filtro» si hay ramos fuera de esta página
    matchingBtn.hidden = everything || !all.checked || total <= boxes.length;
    del.disabled = n === 0 && !everything;
    form.classList.toggle('has-selection', n > 0 || everything);
  }

  boxes.forEach(function (b) {
    b.addEventListener('change', function () { allMatching.value = '0'; render(); });
  });

  all.addEventListener('change', function () {
    var on = all.checked;
    boxes.forEach(function (b) { b.checked = on; });
    allMatching.value = '0';
    render();
  });

  matchingBtn.addEventListener('click', function () {
    allMatching.value = '1';
    render();
  });

  form.addEventListener('submit', function (e) {
    var n = allMatching.value === '1' ? total : chosen();
    var msg = '¿Eliminar ' + (n === 1 ? 'este ramo y su pedido' : 'estos ' + n + ' ramos y sus pedidos') +
      '? No se puede deshacer.\nLos pedidos en marcha (confirmados, en preparación o listos) no se tocan.';
    if (!n || !window.confirm(msg)) e.preventDefault();
  });

  render();
})();
