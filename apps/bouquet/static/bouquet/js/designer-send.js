/* Pantalla de envío del diseñador.
 *
 * Mientras el pedido se guarda (y el servidor arma la foto del ramo) tapa el
 * diseñador por completo: nada se puede tocar, así no se mueven flores a medio
 * enviar ni se envía dos veces. Al terminar muestra la foto que se guardó y
 * deja elegir qué hacer: enviar por WhatsApp, ver el seguimiento o volver.
 *
 *   DesignerSend.loading('whatsapp' | 'save')
 *   DesignerSend.success({ kind, orderId, photoUrl, waUrl, nextUrl, nextLabel })
 *   DesignerSend.error(message, { retry, back })
 */
(function () {
  'use strict';

  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  var ov, card, body, inertNodes = [], lastFocus = null, onEscape = null;

  var ICONS = {
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="dsend-check" d="M5 12.5l4.2 4.2L19 7"/></svg>',
    alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".6" fill="currentColor"/><path d="M10.3 3.9L2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
    wa: '<i data-lucide="whatsapp-logo" aria-hidden="true"></i>'
  };

  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }

  function text(tag, cls, value) {
    var n = el(tag, cls);
    n.textContent = value;
    return n;
  }

  function build() {
    if (ov) return;
    ov = el('div', 'dsend');
    ov.id = 'sendOv';
    ov.hidden = true;
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'dsendTitle');
    card = el('div', 'dsend-card');
    body = el('div', 'dsend-body');
    body.setAttribute('aria-live', 'polite');
    card.appendChild(body);
    ov.appendChild(card);
    document.body.appendChild(ov);
    document.addEventListener('keydown', function (e) {
      if (ov.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); if (onEscape) onEscape(); }
      if (e.key === 'Tab') trapTab(e);
    });
  }

  function trapTab(e) {
    var f = card.querySelectorAll('button, a[href]');
    if (!f.length) { e.preventDefault(); return; }
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* Todo lo que no es la pantalla de envío queda inerte (ni toques ni teclado) */
  function isolate(on) {
    if (on) {
      inertNodes = Array.prototype.filter.call(document.body.children, function (n) {
        return n !== ov && !n.inert && n.tagName !== 'SCRIPT';
      });
      inertNodes.forEach(function (n) { n.inert = true; });
      document.documentElement.classList.add('dsend-lock');
    } else {
      inertNodes.forEach(function (n) { n.inert = false; });
      inertNodes = [];
      document.documentElement.classList.remove('dsend-lock');
    }
  }

  function open() {
    build();
    if (!ov.hidden) return;
    lastFocus = document.activeElement;
    ov.hidden = false;
    isolate(true);
    if (!REDUCED.matches && ov.animate) {
      ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      card.animate([{ opacity: 0, transform: 'translateY(10px) scale(.98)' }, { opacity: 1, transform: 'none' }],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }

  function close() {
    if (!ov || ov.hidden) return;
    var done = function () {
      ov.hidden = true;
      isolate(false);
      onEscape = null;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    };
    if (REDUCED.matches || !ov.animate) { done(); return; }
    ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in' }).finished.then(done, done);
  }

  /* Cambia el contenido de la tarjeta con un fundido corto */
  function render(state, nodes, focusSel) {
    body.className = 'dsend-body is-' + state;
    body.replaceChildren.apply(body, nodes);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    if (!REDUCED.matches && body.animate) {
      body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    }
    var target = focusSel ? card.querySelector(focusSel) : card.querySelector('h2');
    if (target) { if (target.tagName === 'H2') target.tabIndex = -1; target.focus({ preventScroll: true }); }
  }

  function loading(kind) {
    open();
    onEscape = null;   // mientras se envía no hay salida a medias
    var title = kind === 'whatsapp' ? 'Preparando tu pedido' : 'Guardando tu ramo';
    var h = text('h2', 'dsend-title', title);
    h.id = 'dsendTitle';
    render('loading', [
      el('div', 'dsend-spinner', '<span></span>'),
      h,
      text('p', 'dsend-text', 'Estamos guardando tu ramo y su foto. Tarda unos segundos; no cierres esta página.')
    ]);
    ov.setAttribute('aria-busy', 'true');
  }

  function success(o) {
    open();
    ov.removeAttribute('aria-busy');
    var nodes = [];
    if (o.photoUrl) {
      var frame = el('div', 'dsend-photo');
      var img = new Image();
      img.alt = 'Foto de tu ramo';
      img.decoding = 'async';
      img.onload = function () { frame.classList.add('is-ready'); };
      img.onerror = function () { frame.remove(); };
      img.src = o.photoUrl;
      frame.appendChild(img);
      frame.appendChild(el('span', 'dsend-badge', ICONS.check));
      nodes.push(frame);
    } else {
      nodes.push(el('div', 'dsend-icon dsend-icon--ok', ICONS.check));
    }
    var h = text('h2', 'dsend-title', '¡Listo! Pedido #' + o.orderId);
    h.id = 'dsendTitle';
    nodes.push(h);
    nodes.push(text('p', 'dsend-text', o.kind === 'whatsapp'
      ? 'Tu ramo quedó guardado. Envíanoslo por WhatsApp y te confirmamos la entrega.'
      : 'Tu ramo quedó guardado. Puedes ver cómo avanza en el seguimiento.'));
    if (!o.photoUrl) {
      nodes.push(text('p', 'dsend-note', 'No pudimos guardar la foto de tu ramo. El pedido está bien; si hace falta te la pediremos por WhatsApp.'));
    }

    var actions = el('div', 'dsend-actions');
    if (o.kind === 'whatsapp' && o.waUrl) {
      var wa = el('button', 'dsend-btn dsend-btn--primary', ICONS.wa + '<span>Enviar por WhatsApp</span>');
      wa.type = 'button';
      wa.addEventListener('click', function () {
        // WhatsApp en otra pestaña y esta pasa al seguimiento; si el navegador
        // no deja abrir otra pestaña, se abre WhatsApp aquí mismo
        var w = window.open(o.waUrl, '_blank');
        if (w) { try { w.opener = null; } catch (e) {} window.location.href = o.nextUrl; }
        else window.location.href = o.waUrl;
      });
      actions.appendChild(wa);
      actions.appendChild(link('dsend-btn dsend-btn--light', o.nextUrl, o.nextLabel));
    } else {
      actions.appendChild(link('dsend-btn dsend-btn--primary', o.nextUrl, o.nextLabel));
    }
    actions.appendChild(link('dsend-link', '/', 'Volver al inicio'));
    nodes.push(actions);
    onEscape = null;   // el pedido ya existe: se elige a dónde ir
    render('success', nodes, '.dsend-btn--primary');
  }

  function link(cls, href, label) {
    var a = el('a', cls);
    a.href = href;
    a.textContent = label;
    return a;
  }

  function error(message, o) {
    open();
    ov.removeAttribute('aria-busy');
    var h = text('h2', 'dsend-title', 'No se pudo enviar tu pedido');
    h.id = 'dsendTitle';
    var actions = el('div', 'dsend-actions');
    var retry = el('button', 'dsend-btn dsend-btn--primary', '<span>Intentar de nuevo</span>');
    retry.type = 'button';
    retry.addEventListener('click', function () { if (o && o.retry) o.retry(); });
    var back = el('button', 'dsend-btn dsend-btn--light', '<span>Volver al diseño</span>');
    back.type = 'button';
    var goBack = function () { close(); if (o && o.back) o.back(); };
    back.addEventListener('click', goBack);
    actions.appendChild(retry);
    actions.appendChild(back);
    onEscape = goBack;
    render('error', [
      el('div', 'dsend-icon dsend-icon--warn', ICONS.alert),
      h,
      text('p', 'dsend-text', message),
      text('p', 'dsend-note', 'Tu diseño sigue aquí, no se perdió nada.'),
      actions
    ], '.dsend-btn--primary');
  }

  window.DesignerSend = { loading: loading, success: success, error: error, close: close };
})();
