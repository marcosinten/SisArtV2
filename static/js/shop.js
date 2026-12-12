/* Tienda: filtros por tipo y por etiqueta (sin recargar). */
(function () {
  'use strict';
  var grid = document.querySelector('[data-shop-grid]');
  if (!grid) return;
  if (window.lucide) window.lucide.createIcons();

  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cards = Array.prototype.slice.call(grid.querySelectorAll('.shop-card'));
  var groupBtns = Array.prototype.slice.call(document.querySelectorAll('[data-group]:not(.shop-card)'));
  var tagBtns = Array.prototype.slice.call(document.querySelectorAll('[data-tag]'));
  var count = document.querySelector('[data-shop-count]');
  var countLabel = count && count.parentNode;
  var empty = document.querySelector('[data-shop-empty]');
  var state = { group: 'all', tag: null };

  function press(btns, active) {
    btns.forEach(function (b) {
      var on = b === active;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function apply() {
    var shown = 0;
    var revealed = [];
    cards.forEach(function (card) {
      var okGroup = state.group === 'all' || card.dataset.group === state.group;
      var okTag = !state.tag || (' ' + card.dataset.tags).indexOf(' ' + state.tag + ' ') !== -1;
      var show = okGroup && okTag;
      if (show && card.hidden) revealed.push(card);
      card.hidden = !show;
      if (show) shown++;
    });
    countLabel.lastChild.textContent = shown === 1 ? ' producto' : ' productos';
    count.textContent = shown;
    empty.hidden = shown > 0;
    // Lo que aparece entra corto y escalonado: se ve qué cambió
    if (!REDUCED) {
      revealed.slice(0, 12).forEach(function (card, i) {
        card.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
          { duration: 240, delay: i * 35, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' });
      });
    }
    var params = new URLSearchParams(location.search);
    if (state.group === 'all') params.delete('tipo'); else params.set('tipo', state.group);
    if (state.tag) params.set('etiqueta', state.tag); else params.delete('etiqueta');
    var qs = params.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  groupBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      state.group = b.dataset.group;
      press(groupBtns, b);
      apply();
    });
  });
  tagBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      state.tag = state.tag === b.dataset.tag ? null : b.dataset.tag;
      press(tagBtns, state.tag ? b : null);
      apply();
    });
  });
  var reset = document.querySelector('[data-shop-reset]');
  if (reset) reset.addEventListener('click', function () {
    state = { group: 'all', tag: null };
    press(groupBtns, groupBtns[0]);
    press(tagBtns, null);
    apply();
  });

  // Filtros desde la dirección (?tipo=peluches&etiqueta=popular)
  var params = new URLSearchParams(location.search);
  var g = groupBtns.filter(function (b) { return b.dataset.group === params.get('tipo'); })[0];
  var t = tagBtns.filter(function (b) { return b.dataset.tag === params.get('etiqueta'); })[0];
  if (g || t) {
    if (g) { state.group = g.dataset.group; press(groupBtns, g); }
    if (t) { state.tag = t.dataset.tag; press(tagBtns, t); }
    apply();
  }
})();
