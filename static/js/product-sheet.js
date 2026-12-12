/* Ficha de producto · se abre desde cualquier tarjeta con data-product-key.
 *
 * Movimiento (con propósito: que se entienda de dónde viene la ficha):
 *  - La foto de la tarjeta viaja hasta su sitio en la ficha (misma proporción,
 *    solo transform: fluido en iPhone y Android). El fondo se oscurece y el
 *    texto entra escalonado cuando la foto ya casi llegó.
 *  - Al cerrar, la foto vuelve exactamente a su tarjeta.
 *  - Escritorio más amplio (480 ms); móvil más corto (380 ms).
 *  - "Reducir movimiento": sin viaje, solo aparece.
 * Cierre: X, Esc, tocar fuera, deslizar hacia abajo (móvil) o botón Atrás.
 */
(function () {
  'use strict';

  var root = document.getElementById('productSheet');
  var dataEl = document.getElementById('sheetProducts');
  if (!root || !dataEl) return;

  var PRODUCTS = {};
  try {
    JSON.parse(dataEl.textContent).forEach(function (p) { PRODUCTS[p.key] = p; });
  } catch (e) { return; }

  var NS = 'http://www.w3.org/2000/svg';
  var EASE = 'cubic-bezier(.32, .72, 0, 1)';
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  var MOBILE = window.matchMedia('(max-width: 760px)');
  var ICONS = root.dataset.icons;
  var IS_GUEST = root.dataset.guest === '1';

  var panel = root.querySelector('.psheet-panel');
  var scrim = root.querySelector('.psheet-scrim');
  var surface = root.querySelector('.psheet-surface');
  var media = root.querySelector('[data-sheet-media]');
  var img = media.querySelector('.psheet-img');
  var closeBtn = root.querySelector('.psheet-close');
  var bar = root.querySelector('.psheet-bar');
  var form = root.querySelector('[data-ps="order"]');
  var nameInput = form.querySelector('input[name="name"]');
  var cta = root.querySelector('[data-ps="cta"]');
  var ctaText = root.querySelector('[data-ps="cta-text"]');
  var designLink = root.querySelector('[data-ps="design"]');

  var st = { p: null, card: null, cardMedia: null, qty: 1, open: false, busy: false, pushed: false, scrollY: 0, lastFocus: null };

  function $(name) { return root.querySelector('[data-ps="' + name + '"]'); }
  function timing() { return MOBILE.matches ? { open: 380, close: 300 } : { open: 480, close: 380 }; }
  function money(v) { return '$' + v; }

  function tagIcon(key) {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'tg-icon');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(NS, 'use');
    use.setAttribute('href', ICONS + '#tg-' + key);
    svg.appendChild(use);
    return svg;
  }

  /* ── Contenido ── */
  function fill(p) {
    $('label').textContent = p.label;
    $('name').textContent = p.name;
    $('price').textContent = p.price ? money(p.price) : 'Precio a convenir';
    $('price').classList.toggle('is-ask', !p.price);
    var old = $('old');
    old.textContent = p.old_price ? money(p.old_price) : '';
    old.hidden = !p.old_price;
    var badge = $('discount');
    badge.textContent = p.discount || '';
    badge.hidden = !p.discount;

    var desc = $('desc');
    desc.textContent = p.desc || '';
    desc.hidden = !p.desc;

    var specs = $('specs'), chips = $('tags');
    specs.replaceChildren(); chips.replaceChildren();
    (p.tags || []).forEach(function (t) {
      if (t.value) {
        var row = document.createElement('div');
        row.className = 'psheet-spec';
        var dt = document.createElement('dt');
        dt.append(tagIcon(t.icon), document.createTextNode(t.name));
        var dd = document.createElement('dd');
        dd.textContent = t.value;
        row.append(dt, dd);
        specs.appendChild(row);
      } else {
        var li = document.createElement('li');
        li.className = 'tag-chip';
        var span = document.createElement('span');
        span.textContent = t.name;
        li.append(tagIcon(t.icon), span);
        chips.appendChild(li);
      }
    });
    specs.hidden = !specs.children.length;
    chips.hidden = !chips.children.length;

    var stock = $('stock');
    var out = p.stock === 0;
    stock.hidden = p.stock === null || p.stock === undefined;
    stock.textContent = out ? 'Agotado por ahora' : p.stock + (p.stock === 1 ? ' disponible' : ' disponibles');
    stock.classList.toggle('is-out', out);

    var orderable = p.cta === 'order';
    var ask = p.cta === 'ask';
    form.hidden = !orderable || out;
    var note = $('note');
    if (note) note.hidden = !orderable || out;
    cta.hidden = !orderable && !ask;
    cta.disabled = out;
    ctaText.textContent = out ? 'Agotado' : (ask ? 'Consultar por WhatsApp' : 'Pedir por WhatsApp');
    designLink.hidden = orderable || ask;
    designLink.href = root.dataset.designer;

    var bp = $('bar-price');
    bp.replaceChildren(document.createTextNode(p.price ? money(p.price) : 'A convenir'));
    bp.classList.toggle('is-ask', !p.price);
    if (p.old_price) { var s = document.createElement('s'); s.textContent = money(p.old_price); bp.appendChild(s); }

    media.classList.toggle('is-cutout', p.kind === 'flor');
    media.classList.toggle('is-empty', !p.image);
    img.alt = p.name;
    if (p.image) img.src = p.image; else img.removeAttribute('src');

    st.qty = 1;
    updateQty();
    if (nameInput) {
      nameInput.removeAttribute('aria-invalid');
      $('name-error').hidden = true;
    }
    $('order-error').hidden = true;
  }

  function maxQty() { return st.p && st.p.stock ? Math.min(st.p.stock, 50) : 50; }
  function updateQty() {
    $('qty').textContent = st.qty;
    form.querySelector('[data-qty="-1"]').disabled = st.qty <= 1;
    form.querySelector('[data-qty="1"]').disabled = st.qty >= maxQty();
  }
  form.addEventListener('click', function (e) {
    var b = e.target.closest('[data-qty]');
    if (!b) return;
    st.qty = Math.max(1, Math.min(maxQty(), st.qty + Number(b.dataset.qty)));
    updateQty();
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); order(); });

  /* ── Fondo bloqueado (sin saltos, también en iOS Safari) ── */
  function lock() {
    st.scrollY = window.scrollY;
    var gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.top = -st.scrollY + 'px';
    if (gap > 0) document.body.style.paddingRight = gap + 'px';
    document.documentElement.classList.add('psheet-lock');
  }
  function unlock() {
    document.documentElement.classList.remove('psheet-lock');
    document.body.style.top = '';
    document.body.style.paddingRight = '';
    window.scrollTo(0, st.scrollY);
  }

  /* ── Viaje de la foto ── */
  function radii(el) {
    var cs = getComputedStyle(el);
    return [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(parseFloat);
  }
  function radiusAt(r, scale) { return r.map(function (v) { return (v / scale).toFixed(2) + 'px'; }).join(' '); }
  function visible(rect) {
    return rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  }
  // Transform que lleva la foto de la ficha (en su sitio) a otro rectángulo de pantalla
  function mapTo(rect, home) {
    var s = rect.width / home.width;
    return { t: 'translate(' + (rect.left - home.left) + 'px,' + (rect.top - home.top) + 'px) scale(' + s + ')', s: s };
  }
  function cardRadii() {
    // La foto ocupa la parte de arriba de la tarjeta: hereda sus esquinas superiores
    var c = radii(st.card);
    var m = radii(st.cardMedia);
    return [Math.max(c[0], m[0]), Math.max(c[1], m[1]), m[2], m[3]];
  }

  function reveal(els, d, delay, step) {
    els.forEach(function (el, i) {
      el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
        { duration: d, delay: delay + i * step, easing: EASE, fill: 'backwards' });
    });
  }

  function open(key, card, opts) {
    var p = PRODUCTS[key];
    if (!p || st.open || st.busy) return;
    opts = opts || {};
    st.p = p; st.card = card || null;
    st.cardMedia = card ? card.querySelector('[data-sheet-media]') : null;
    st.lastFocus = document.activeElement;
    fill(p);
    lock();
    root.hidden = false;
    panel.scrollTop = 0;
    st.open = true;

    var t = timing();
    var from = st.cardMedia ? st.cardMedia.getBoundingClientRect() : null;
    var fly = !REDUCED.matches && !opts.instant && from && visible(from);

    if (REDUCED.matches || opts.instant) {
      root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: opts.instant ? 0 : 160 });
    } else {
      st.busy = true;
      var home = media.getBoundingClientRect();
      scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: t.open * .8, easing: 'ease-out', fill: 'backwards' });
      surface.animate(MOBILE.matches
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }],
        { duration: t.open * .75, delay: 40, easing: EASE, fill: 'backwards' });
      var mediaAnim;
      if (fly) {
        var m = mapTo(from, home);
        mediaAnim = media.animate([
          { transform: m.t, borderRadius: radiusAt(cardRadii(), m.s) },
          { transform: 'none', borderRadius: radiusAt(radii(media), 1) }
        ], { duration: t.open, easing: EASE });
        st.cardMedia.style.visibility = 'hidden';
      } else {
        mediaAnim = media.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }],
          { duration: t.open * .8, easing: EASE });
      }
      closeBtn.animate([{ opacity: 0, transform: 'rotate(-45deg) scale(.8)' }, { opacity: 1, transform: 'none' }],
        { duration: 280, delay: t.open * .35, easing: EASE, fill: 'backwards' });
      var items = Array.prototype.filter.call(root.querySelectorAll('[data-reveal]'), function (el) {
        return !el.hidden && el.offsetParent !== null;
      });
      items.push(bar);
      reveal(items, MOBILE.matches ? 240 : 300, t.open * .3, MOBILE.matches ? 28 : 36);
      mediaAnim.finished.then(function () { st.busy = false; }, function () { st.busy = false; });
    }

    if (!opts.fromHash) {
      history.pushState({ psheet: key }, '', location.pathname + location.search + '#' + key);
      st.pushed = true;
    }
    setTimeout(function () { (MOBILE.matches ? panel : closeBtn).focus({ preventScroll: true }); }, opts.instant ? 0 : 60);
  }

  function finish() {
    root.getAnimations({ subtree: true }).forEach(function (a) { a.cancel(); });
    root.hidden = true;
    panel.style.transform = '';
    scrim.style.opacity = '';
    if (st.cardMedia) st.cardMedia.style.visibility = '';
    unlock();
    if (st.lastFocus && st.lastFocus.focus) st.lastFocus.focus({ preventScroll: true });
    st.open = false; st.busy = false; st.p = null;
  }

  function close(fromHistory) {
    if (!st.open || (st.busy && !fromHistory)) return;
    // Cerrar con la X o deslizando = volver atrás: así el botón Atrás de
    // Android/iOS y la X hacen lo mismo y el historial queda limpio
    if (st.pushed && !fromHistory) { st.pushed = false; history.back(); return; }
    if (!st.pushed && location.hash) history.replaceState(null, '', location.pathname + location.search);
    st.pushed = false;

    if (REDUCED.matches) {
      root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140 }).finished.then(finish, finish);
      return;
    }
    st.busy = true;
    var t = timing();
    var now = media.getBoundingClientRect();        // donde está la foto ahora (quizá arrastrada)
    media.getAnimations().forEach(function (a) { a.cancel(); });
    var home = media.getBoundingClientRect();
    var to = st.cardMedia ? st.cardMedia.getBoundingClientRect() : null;
    var fade = { duration: 140, easing: 'ease-out', fill: 'forwards' };

    Array.prototype.forEach.call(root.querySelectorAll('.psheet-info, .psheet-bar, .psheet-close'), function (el) {
      el.animate([{ opacity: 1 }, { opacity: 0 }], fade);
    });
    surface.animate(MOBILE.matches
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }],
      { duration: t.close * .7, easing: EASE, fill: 'forwards' });
    scrim.animate([{ opacity: getComputedStyle(scrim).opacity }, { opacity: 0 }], { duration: t.close, easing: 'ease-in', fill: 'forwards' });

    var a = mapTo(now, home);
    var last;
    if (to && visible(to)) {
      var b = mapTo(to, home);
      last = media.animate([
        { transform: a.t, borderRadius: radiusAt(radii(media), a.s) },
        { transform: b.t, borderRadius: radiusAt(cardRadii(), b.s) }
      ], { duration: t.close, easing: EASE, fill: 'forwards' });
    } else {
      last = media.animate([
        { transform: a.t, opacity: 1 },
        { transform: a.t + ' scale(.92)', opacity: 0 }
      ], { duration: t.close * .8, easing: EASE, fill: 'forwards' });
    }
    last.finished.then(finish, finish);
  }

  /* ── Encargo: sin precio fijo, se consulta directo por WhatsApp ── */
  function ask(p) {
    var cfg = window.SISART_CONFIG || {};
    var pic = p.image && p.image.charAt(0) === '/' ? location.origin + p.image : p.image;
    var text = 'Hola Sisart, me interesa esta creación por encargo' + (p.ref ? ' (ref. ' + p.ref + ')' : '') + '.' +
      (pic ? '\n' + pic : '') + '\n¿Me cuentan el precio y cuándo estaría lista?';
    window.open('https://wa.me/' + cfg.whatsappNumber + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
  }

  /* ── Pedido rápido ── */
  function order() {
    var p = st.p;
    if (p && p.cta === 'ask') { ask(p); return; }
    if (!p || p.cta !== 'order' || cta.disabled) return;
    var err = $('order-error');
    err.hidden = true;
    var guest = null;
    if (IS_GUEST) {
      var name = nameInput.value.trim();
      if (!name) {
        nameInput.setAttribute('aria-invalid', 'true');
        $('name-error').hidden = false;
        nameInput.focus();
        nameInput.scrollIntoView({ block: 'center', behavior: REDUCED.matches ? 'auto' : 'smooth' });
        return;
      }
      nameInput.removeAttribute('aria-invalid');
      $('name-error').hidden = true;
      guest = { name: name };
    }
    var cfg = window.SISART_CONFIG || {};
    // La pestaña de WhatsApp se abre ya, dentro del toque: si se abre después
    // de la respuesta del servidor, Safari en iPhone la bloquea
    var win = window.open('', '_blank');
    cta.disabled = true;
    ctaText.textContent = 'Preparando tu pedido…';
    fetch('/orders/quick-order/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': cfg.csrfToken },
      body: JSON.stringify({ product_type: p.order_type, product_id: p.id, quantity: st.qty, guest_data: guest })
    })
      .then(function (r) { return r.json().then(function (data) { return { ok: r.ok, data: data }; }); })
      .then(function (res) {
        if (!res.ok || res.data.status !== 'success') throw new Error(res.data.error || 'No se pudo enviar el pedido. Inténtalo de nuevo.');
        var wa = 'https://wa.me/' + cfg.whatsappNumber + '?text=' + encodeURIComponent(res.data.whatsapp_message || '');
        var track = '/orders/track/' + res.data.tracking_token + '/';
        if (win) { win.location.href = wa; window.location.href = track; }
        else window.location.href = wa;
      })
      .catch(function (e) {
        if (win) win.close();
        err.textContent = e && e.message && e.message !== 'Failed to fetch' ? e.message : 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
        err.hidden = false;
        cta.disabled = false;
        ctaText.textContent = 'Pedir por WhatsApp';
      });
  }
  cta.addEventListener('click', order);

  /* ── Deslizar hacia abajo para cerrar (móvil) ── */
  var drag = null;
  panel.addEventListener('touchstart', function (e) {
    if (!MOBILE.matches || !st.open || st.busy || panel.scrollTop > 0) return;
    if (e.target.closest('input, textarea, select, button, a')) return;
    drag = { y0: e.touches[0].clientY, t0: performance.now(), dy: 0, on: false };
  }, { passive: true });
  panel.addEventListener('touchmove', function (e) {
    if (!drag) return;
    var dy = e.touches[0].clientY - drag.y0;
    if (!drag.on) {
      if (dy > 8 && panel.scrollTop <= 0) drag.on = true;
      else { if (dy < -8) drag = null; return; }
    }
    e.preventDefault();
    drag.dy = Math.max(0, dy);
    panel.style.transform = 'translateY(' + drag.dy + 'px)';
    scrim.style.opacity = String(1 - Math.min(.7, drag.dy / 500));
  }, { passive: false });
  function endDrag() {
    if (!drag) return;
    var d = drag; drag = null;
    if (!d.on) return;
    var speed = d.dy / Math.max(1, performance.now() - d.t0);
    if (d.dy > 110 || speed > .6) { close(); return; }
    panel.animate([{ transform: 'translateY(' + d.dy + 'px)' }, { transform: 'none' }], { duration: 260, easing: EASE });
    panel.style.transform = '';
    scrim.style.opacity = '';
  }
  panel.addEventListener('touchend', endDrag);
  panel.addEventListener('touchcancel', endDrag);

  /* ── Abrir y cerrar ── */
  document.addEventListener('click', function (e) {
    var card = e.target.closest('[data-product-key]');
    if (card && !root.contains(card)) { e.preventDefault(); open(card.dataset.productKey, card); return; }
    if (e.target.closest('[data-sheet-close]') && root.contains(e.target)) close();
  });
  document.addEventListener('keydown', function (e) {
    if (!st.open) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    // El foco no sale de la ficha
    var f = Array.prototype.filter.call(panel.querySelectorAll('a[href], button:not([disabled]), input, [tabindex="0"]'),
      function (el) { return !el.hidden && el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], lastEl = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); lastEl.focus(); }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
  });
  window.addEventListener('popstate', function () { if (st.open) close(true); });

  // Enlace directo a un producto (#ramo-3): se abre al cargar
  var initial = decodeURIComponent(location.hash.slice(1));
  if (initial && PRODUCTS[initial]) {
    var card = document.querySelector('[data-product-key="' + initial + '"]');
    open(initial, card, { instant: true, fromHash: true });
  }

  window.ProductSheet = { open: open, close: close };
})();
