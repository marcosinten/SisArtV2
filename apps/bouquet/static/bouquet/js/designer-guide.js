/* Guía del diseñador: le dice al cliente qué hacer en cada capa.
 *
 * - Mensajes que cambian con lo que falta («Te faltan 2 flores grandes»).
 * - Pasos con nombre y contador (Grandes 1/3 · Medianas 0/3 · Pequeñas 0/3).
 * - «Añadir» destacado mientras falten flores; late solo con la capa vacía.
 * - Al completar una capa sube una confirmación; nunca avanza sola.
 * - Avisos cuando intenta poner más flores de las que lleva el tamaño.
 *
 * Lee el estado del diseñador (tier, flowers, selectedSizeKey…), que vive en
 * designer.js; designer.js llama a DesignerGuide.update() en cada cambio.
 */
(function () {
  'use strict';

  var NAMES = {
    l: ['flor grande', 'flores grandes'],
    m: ['flor mediana', 'flores medianas'],
    s: ['flor pequeña', 'flores pequeñas']
  };
  var NEXT = { l: 'Pasar a las medianas', m: 'Pasar a las pequeñas' };
  var PROMPT_DELAY = 600;   // deja ver caer la última flor antes de preguntar

  var last = { tier: null, count: 0, size: null };
  var promptTimer = null;
  var card = null;
  var toastEl = null;
  var toastTimer = null;

  function qty(n, t) { return n === 1 ? '1 ' + NAMES[t][0] : n + ' ' + NAMES[t][1]; }
  function isCustom() { return selectedSizeKey === 'personalizado'; }
  function countOf(t) { return flowers.filter(function (f) { return f.tier === t; }).length; }
  function mobile() { return isMobileDesigner(); }

  /* ── Textos ── */
  function message(count, max, t) {
    t = t || tier;
    if (isCustom()) {
      if (count === 0) return mobile() ? 'Toca Añadir y elige tus ' + NAMES[t][1] : 'Elige tus ' + NAMES[t][1] + ' de la lista';
      return 'Llevas ' + qty(count, t) + '. Añade más o continúa';
    }
    if (max === 0) return 'Este tamaño no lleva ' + NAMES[t][1] + '. Toca Continuar';
    if (count === 0) return mobile() ? 'Toca Añadir y elige ' + qty(max, t) : 'Elige ' + qty(max, t) + ' de la lista';
    if (count < max) {
      var left = max - count;
      return (left === 1 ? 'Te falta ' : 'Te faltan ') + qty(left, t);
    }
    return max === 1 ? '¡Listo! Ya está tu ' + NAMES[t][0] : '¡Listo! Ya están tus ' + qty(max, t);
  }

  function limitMessage() {
    var max = getMaxForTier(tier);
    return 'Ya pusiste ' + (max === 1 ? 'la ' + NAMES[tier][0] : 'las ' + qty(max, tier)) +
      '. Para cambiar una, quita otra primero.';
  }

  function nextLabel(count, max) {
    if (isCustom()) return count ? 'Continuar' : 'Añade 1 flor';
    if (count >= max) return tier === 's' ? 'Revisar' : 'Continuar';
    return 'Faltan ' + (max - count);
  }

  /* ── Pasos con nombre y contador ── */
  function renderSteps() {
    TIER_ORDER.forEach(function (t, i) {
      var item = document.getElementById('s' + (i + 1));
      if (!item) return;
      var max = getMaxForTier(t);
      var count = countOf(t);
      var done = isCustom() ? count > 0 : count >= max;
      var badge = item.querySelector('.si-count');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'si-count';
        (item.querySelector('.sl') || item).appendChild(badge);
      }
      badge.textContent = isCustom() ? String(count) : count + '/' + max;
      item.classList.toggle('is-done', done);
      var num = item.querySelector('.sn');
      if (num) num.textContent = done && t !== tier ? '✓' : String(i + 1);
      item.setAttribute('aria-label', 'Paso ' + (i + 1) + ', ' + NAMES[t][1] + ': ' +
        (isCustom() ? count : count + ' de ' + max) + (done ? ', completo' : ''));
    });
  }

  /* ── Botón Añadir (móvil) ── */
  function renderAddButton(count, max) {
    var add = document.getElementById('mobFabFlower');
    if (!add) return;
    var complete = isCustom() ? count > 0 : count >= max;
    var drawerOpen = document.getElementById('mobFlowerDrawer')?.classList.contains('open');
    add.classList.toggle('is-cta', !complete);
    add.classList.toggle('is-pulse', count === 0 && max > 0 && !drawerOpen);
  }

  /* ── Confirmación al completar una capa ── */
  function cancelPrompt() {
    if (promptTimer) { window.clearTimeout(promptTimer); promptTimer = null; }
  }

  function schedulePrompt() {
    cancelPrompt();
    var t = tier;
    promptTimer = window.setTimeout(function () {
      promptTimer = null;
      // Si mientras tanto quitó una flor o cambió de capa, no se pregunta
      if (t !== tier || !canProceedFromCurrentTier()) return;
      if (mobile()) requestMobileStepConfirmation();
      else showDesktopPrompt();
    }, PROMPT_DELAY);
  }

  function buildCard() {
    if (card) return card;
    card = document.createElement('div');
    card.className = 'dguide-card';
    card.hidden = true;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-labelledby', 'dguideTitle');
    card.innerHTML =
      '<span class="dguide-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7"/></svg></span>' +
      '<div class="dguide-copy"><strong id="dguideTitle"></strong><span class="dguide-sub"></span></div>' +
      '<div class="dguide-actions">' +
      '<button type="button" class="dguide-btn dguide-btn--light" data-guide-stay>Seguir acomodando</button>' +
      '<button type="button" class="dguide-btn dguide-btn--primary" data-guide-go></button>' +
      '</div>';
    card.querySelector('[data-guide-stay]').addEventListener('click', hideDesktopPrompt);
    card.querySelector('[data-guide-go]').addEventListener('click', function () {
      hideDesktopPrompt();
      if (tier === 's') finishOrder();
      else step();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && card && !card.hidden) hideDesktopPrompt();
    });
    // En <body>: dentro del área del ramo heredaría el atenuado de la selección
    document.body.appendChild(card);
    return card;
  }

  function showDesktopPrompt() {
    buildCard();
    var max = getMaxForTier(tier);
    card.querySelector('#dguideTitle').textContent = tier === 's'
      ? '¡Tu ramo está completo!'
      : (max === 1 ? '¡Ya está tu ' + NAMES[tier][0] + '!' : '¡Ya están tus ' + qty(max, tier) + '!');
    card.querySelector('.dguide-sub').textContent = tier === 's'
      ? 'Revisa cómo quedó y finaliza tu pedido.'
      : 'Puedes moverlas y girarlas antes de seguir.';
    var go = card.querySelector('[data-guide-go]');
    go.textContent = tier === 's' ? 'Finalizar diseño' : NEXT[tier];
    // Centrada bajo el ramo
    var stage = document.getElementById('stage');
    if (stage) {
      var r = stage.getBoundingClientRect();
      card.style.left = (r.left + r.width / 2) + 'px';
      card.style.bottom = Math.max(16, window.innerHeight - r.bottom + 16) + 'px';
    }
    card.hidden = false;
    card.classList.remove('is-in');
    void card.offsetWidth;
    card.classList.add('is-in');
    go.focus({ preventScroll: true });
  }

  function hideDesktopPrompt() {
    if (card) card.hidden = true;
  }

  /* ── Aviso corto ── */
  function toast(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'dguide-toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastEl.classList.remove('show'); }, 2600);
  }

  /* ── Receta del tamaño (pantalla de envoltura) ── */
  function recipe(key) {
    var detail = document.getElementById('sizeDetail');
    var preset = SIZE_PRESETS[key];
    if (!detail || !preset) return;
    if (key === 'personalizado') {
      detail.classList.remove('has-recipe');
      detail.textContent = 'Tú decides cuántas flores: mínimo 1 grande, 2 medianas o 3 pequeñas.';
      return;
    }
    detail.classList.add('has-recipe');
    detail.replaceChildren();
    TIER_ORDER.forEach(function (t) {
      var n = Number(preset[t] || 0);
      var item = document.createElement('span');
      item.className = 'size-recipe-item size-recipe-item--' + t + (n ? '' : ' is-zero');
      // La misma flor del botón «Añadir», más grande o más chica según el tamaño
      var dot = window.SisIcons ? window.SisIcons.make('flower-2', 'size-recipe-flower') : document.createElement('span');
      dot.setAttribute('aria-hidden', 'true');
      var num = document.createElement('strong');
      num.textContent = n;
      var word = document.createElement('span');
      word.className = 'size-recipe-word';
      word.textContent = n === 1 ? NAMES[t][0].replace('flor ', '') : NAMES[t][1].replace('flores ', '');
      item.append(dot, num, word);
      detail.appendChild(item);
    });
    if (Number(preset.base)) {
      var base = document.createElement('span');
      base.className = 'size-recipe-base';
      base.textContent = 'Base $' + Number(preset.base).toFixed(2);
      detail.appendChild(base);
    }
  }

  /* ── Ciclo: se llama en cada cambio del diseñador ── */
  function update() {
    if (!selectedSizeKey || !SIZE_PRESETS[selectedSizeKey]) return;
    var count = countOf(tier);
    var max = getMaxForTier(tier);
    renderSteps();
    renderAddButton(count, max);

    var catTitle = document.getElementById('catTitle');
    if (catTitle) catTitle.textContent = message(count, max);

    // Un aviso de la capa anterior ya no aplica
    if (last.tier && last.tier !== tier && toastEl) toastEl.classList.remove('show');

    var complete = !isCustom() && max > 0 && count >= max;
    var sameLayer = last.tier === tier && last.size === selectedSizeKey;
    var justCompleted = sameLayer && complete && last.count < max && count > last.count;
    if (justCompleted && !restoringDraft && !isFinal) schedulePrompt();
    if (!complete || !sameLayer) { cancelPrompt(); hideDesktopPrompt(); }
    last = { tier: tier, count: count, size: selectedSizeKey };
  }

  window.DesignerGuide = {
    update: update,
    message: message,
    nextLabel: nextLabel,
    limitMessage: limitMessage,
    recipe: recipe,
    toast: toast
  };
})();
