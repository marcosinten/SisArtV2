/* ==========================================================================
   Portada · interacción y movimiento
   ========================================================================== */

function handleImageError(img) { img.style.display = 'none'; }

var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function icon(name) {
  return window.SisIcons ? window.SisIcons.make(name) : document.createTextNode('');
}

/* ── Entrada del hero: espera a que la envoltura y las flores estén listas ── */
(function heroEntrance() {
  var root = document.documentElement;
  var imgs = Array.prototype.slice.call(document.querySelectorAll('.hero-stage img'));
  var done = false;
  function start() { if (done) return; done = true; requestAnimationFrame(function () { root.classList.add('is-loaded'); }); }
  if (REDUCED || !imgs.length) { start(); return; }
  Promise.all(imgs.map(function (img) {
    if (img.complete) return Promise.resolve();
    return (img.decode ? img.decode() : new Promise(function (r) { img.onload = r; })).catch(function () {});
  })).then(start);
  setTimeout(start, 1500); // si la red va lenta, no dejamos el hero vacío
})();

/* ── Catálogo: pestañas y carruseles ── */
(function catalog() {
  var tabs = document.querySelectorAll('#js-tabs .tab-btn');
  var cards = document.querySelectorAll('#track-ramos .product-card');
  var emptyMsg = document.getElementById('empty-ramos-msg');
  var wrap = document.getElementById('wrap-ramos');
  var track = document.getElementById('track-ramos');

  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      var cat = t.getAttribute('data-cat');
      tabs.forEach(function (b) { var on = b === t; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
      var visible = 0;
      cards.forEach(function (card) {
        var show = cat === 'all' || card.getAttribute('data-size') === cat;
        card.hidden = !show;
        if (show) {
          // Entrada corta y escalonada: deja claro que la lista cambió
          if (!REDUCED && card.animate) card.animate(
            [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
            { duration: 240, delay: Math.min(visible, 4) * 40, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }
          );
          visible++;
        }
      });
      if (cards.length) {
        emptyMsg.hidden = visible !== 0;
        wrap.hidden = visible === 0;
      }
      if (track) { track.scrollLeft = 0; track.dispatchEvent(new Event('scroll')); }
    });
  });

  function setupCarousel(trackId, prevId, nextId) {
    var tr = document.getElementById(trackId), prev = document.getElementById(prevId), next = document.getElementById(nextId);
    if (!tr || !prev || !next) return;
    function step() { var c = tr.firstElementChild; return c ? c.getBoundingClientRect().width + 20 : 280; }
    function update() {
      prev.disabled = tr.scrollLeft <= 8;
      next.disabled = tr.scrollLeft >= tr.scrollWidth - tr.clientWidth - 8;
    }
    prev.addEventListener('click', function () { tr.scrollBy({ left: -step(), behavior: REDUCED ? 'auto' : 'smooth' }); });
    next.addEventListener('click', function () { tr.scrollBy({ left: step(), behavior: REDUCED ? 'auto' : 'smooth' }); });
    tr.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }
  setupCarousel('track-ramos', 'prev-ramos', 'next-ramos');
  setupCarousel('track-portfolio', 'prev-portfolio', 'next-portfolio');
})();

/* ── Frase de "Nuestra historia": se entinta palabra a palabra al pasar ── */
(function inkStatement() {
  var el = document.querySelector('[data-ink]');
  if (!el) return;
  // Envolver cada palabra en <span class="w"> conservando <strong>
  (function wrap(node) {
    Array.prototype.slice.call(node.childNodes).forEach(function (child) {
      if (child.nodeType === 3) {
        var frag = document.createDocumentFragment();
        child.textContent.split(/(\s+)/).forEach(function (part) {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
          var s = document.createElement('span'); s.className = 'w'; s.textContent = part; frag.appendChild(s);
        });
        child.replaceWith(frag);
      } else if (child.nodeType === 1) { wrap(child); }
    });
  })(el);
  var words = el.querySelectorAll('.w');
  if (REDUCED) { words.forEach(function (w) { w.classList.add('on'); }); return; }

  var active = false, raf = 0;
  function paint() {
    raf = 0;
    var r = el.getBoundingClientRect(), vh = window.innerHeight;
    // 0 cuando la frase asoma por abajo; 1 cuando su final llega a la parte alta
    // de la pantalla (así se completa aunque la página termine poco después)
    var p = (vh * 0.9 - r.top) / (r.height + vh * 0.2);
    p = Math.max(0, Math.min(1, p));
    var n = Math.round(p * words.length);
    for (var i = 0; i < words.length; i++) words[i].classList.toggle('on', i < n);
  }
  function onScroll() { if (active && !raf) raf = requestAnimationFrame(paint); }
  new IntersectionObserver(function (entries) {
    active = entries[0].isIntersecting;
    if (active) paint();
  }).observe(el);
  window.addEventListener('scroll', onScroll, { passive: true });
})();

/* ── Modales accesibles (Escape, foco y fondo) ── */
var _lastFocus = null;
function openModal(id) {
  var m = document.getElementById(id);
  if (!m) return;
  _lastFocus = document.activeElement;
  m.hidden = false;
  document.body.style.overflow = 'hidden';
  var f = m.querySelector('input, button:not(.sis-modal-close)');
  setTimeout(function () { (f || m).focus({ preventScroll: true }); }, 30);
}
function closeModal(id) {
  var m = document.getElementById(id);
  if (!m || m.hidden) return;
  m.hidden = true;
  document.body.style.overflow = '';
  if (_lastFocus && _lastFocus.focus) _lastFocus.focus({ preventScroll: true });
}
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  closeModal('gcOverlay');
  closeModal('ssOverlay');
});
['gcOverlay', 'ssOverlay'].forEach(function (id) {
  var m = document.getElementById(id);
  if (m) m.addEventListener('click', function (e) { if (e.target === m) closeModal(id); });
});

/* ── Detalle de producto ── */
var _pmCurrent = null;
var _pdQty = 1;
var _homeScrollY = 0;

function openProductModal(type, id, name, label, price, imgUrl, desc, stars, stock) {
  _pmCurrent = { type: type, id: id, name: name, price: price };
  _homeScrollY = window.scrollY;
  _pdQty = 1;

  document.getElementById('pdBreadcrumbLabel').textContent = name;
  document.getElementById('pdInfoLabel').textContent = label || '';
  document.getElementById('pdInfoName').textContent = name;
  document.getElementById('pdInfoPrice').textContent = price;

  var midEl = document.getElementById('pdBreadcrumbMid');
  var sep2El = document.getElementById('pdSep2');
  var isService = type === 'service';
  midEl.textContent = isService ? 'Servicios adicionales' : '';
  midEl.style.display = isService ? '' : 'none';
  sep2El.style.display = isService ? '' : 'none';

  var starsEl = document.getElementById('pdInfoStars');
  var n = parseInt(stars, 10);
  if (n > 0) { starsEl.textContent = '★★★★★'.slice(0, Math.min(5, n)); starsEl.style.display = ''; }
  else starsEl.style.display = 'none';

  var descEl = document.getElementById('pdInfoDesc');
  descEl.textContent = desc || '';
  descEl.style.display = desc ? '' : 'none';

  var stockEl = document.getElementById('pdInfoStock');
  if (stock && stock !== '0') {
    document.getElementById('pdStockNum').textContent = stock;
    stockEl.style.display = '';
  } else stockEl.style.display = 'none';

  var imgBox = document.getElementById('pdImgBox');
  imgBox.replaceChildren();
  function placeholder() {
    var p = document.createElement('div');
    p.className = 'pd-img-placeholder';
    p.appendChild(icon('flower-2'));
    imgBox.replaceChildren(p);
  }
  if (imgUrl) {
    var image = document.createElement('img');
    image.src = imgUrl; image.alt = name; image.decoding = 'async';
    image.addEventListener('error', placeholder, { once: true });
    imgBox.appendChild(image);
  } else placeholder();

  document.getElementById('pdQtyNum').textContent = '1';
  hidePdFlowPanel();

  var buyBtn = document.getElementById('pdBuyBtn');
  var qtyRow = document.getElementById('pdQtyRow');
  if (type === 'flower') {
    buyBtn.textContent = 'Usar esta flor en mi ramo';
    buyBtn.onclick = function () { window.location.href = '/bouquet/design/'; };
    qtyRow.style.display = 'none';
  } else {
    buyBtn.textContent = 'Comprar ahora';
    buyBtn.onclick = showPdFlowPanel;
    qtyRow.style.display = '';
  }
  document.getElementById('pdFlowGuest').onclick = function () { hidePdFlowPanel(); openGc(); };

  document.body.classList.add('product-detail-open');
  var pdSec = document.getElementById('pdSection');
  pdSec.classList.add('visible');
  requestAnimationFrame(function () {
    pdSec.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    document.getElementById('pdInfoName').focus({ preventScroll: true });
  });
}

function closePdSection() {
  document.getElementById('pdSection').classList.remove('visible');
  document.body.classList.remove('product-detail-open');
  requestAnimationFrame(function () { window.scrollTo({ top: _homeScrollY, behavior: REDUCED ? 'auto' : 'smooth' }); });
}
function pdChangeQty(delta) {
  _pdQty = Math.max(1, _pdQty + delta);
  document.getElementById('pdQtyNum').textContent = _pdQty;
}
function showPdFlowPanel() {
  document.getElementById('pdFlowPanel').hidden = false;
  document.getElementById('pdBuyBtn').style.display = 'none';
}
function hidePdFlowPanel() {
  document.getElementById('pdFlowPanel').hidden = true;
  document.getElementById('pdBuyBtn').style.display = '';
}
function goToServices() {
  document.getElementById('pdSection').classList.remove('visible');
  document.body.classList.remove('product-detail-open');
  setTimeout(function () {
    var sec = document.getElementById('servicios-adicionales');
    if (sec) sec.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
  }, 80);
}

/* ── Compra como invitado ── */
function openGc() {
  if (!_pmCurrent) return;
  document.getElementById('gcProductName').textContent = _pmCurrent.name + (_pdQty > 1 ? ' × ' + _pdQty : '');
  document.getElementById('gcProductPrice').textContent = _pmCurrent.price;
  var input = document.getElementById('gcName');
  input.value = '';
  input.removeAttribute('aria-invalid');
  document.getElementById('gcNameError').hidden = true;
  openModal('gcOverlay');
}
function closeGc() { closeModal('gcOverlay'); }
function closeGcIfBackground(e) { if (e.target === document.getElementById('gcOverlay')) closeGc(); }

function _submitQuickOrder() {
  var input = document.getElementById('gcName');
  var err = document.getElementById('gcNameError');
  var name = input.value.trim();
  if (!name) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', 'gcNameError');
    err.hidden = false;
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  err.hidden = true;

  var waBtn = document.getElementById('gcBtnWa');
  var label = waBtn.querySelector('span');
  waBtn.disabled = true;
  label.textContent = 'Preparando tu pedido…';

  fetch('/orders/quick-order/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': window.SISART_CONFIG.csrfToken },
    body: JSON.stringify({ product_type: _pmCurrent.type, product_id: _pmCurrent.id, quantity: _pdQty, guest_data: { name: name } })
  })
    .then(function (r) { return r.json(); })
    .then(function (result) {
      if (result.status === 'success') {
        closeGc();
        if (result.whatsapp_message) {
          var wa = window.SISART_CONFIG.whatsappNumber;
          window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(result.whatsapp_message), '_blank');
        }
        setTimeout(function () { window.location.href = '/orders/track/' + result.tracking_token + '/'; }, 1200);
      } else {
        alert('No se pudo procesar el pedido: ' + (result.error || 'inténtalo de nuevo.'));
      }
    })
    .catch(function () { alert('Sin conexión. Revisa tu internet e inténtalo de nuevo.'); })
    .finally(function () { waBtn.disabled = false; label.textContent = 'Enviar pedido por WhatsApp'; });
}
(function () {
  var b = document.getElementById('gcBtnWa');
  if (b) b.addEventListener('click', _submitQuickOrder);
  var i = document.getElementById('gcName');
  if (i) i.addEventListener('keydown', function (e) { if (e.key === 'Enter') _submitQuickOrder(); });
})();

/* ── Servicios ── */
var SERVICE_ICONS = { '🧸': 'hand-heart', '✏️': 'pencil-simple', '🚚': 'truck', '💬': 'whatsapp-logo' };
function openStaticService(title, description, emoji, imageUrl) {
  var box = document.getElementById('ssIcon');
  box.replaceChildren();
  if (imageUrl) {
    var img = document.createElement('img'); img.src = imageUrl; img.alt = ''; box.appendChild(img);
  } else {
    box.appendChild(icon(SERVICE_ICONS[emoji] || 'gift'));
  }
  document.getElementById('ssTitle').textContent = title;
  document.getElementById('ssDesc').textContent = description || '';
  document.getElementById('ssContact').onclick = function () { handleServiceContact(title); };
  openModal('ssOverlay');
}
function handleServiceContact(serviceName) {
  var wa = window.SISART_CONFIG.whatsappNumber;
  var message = 'Hola Sisart, me gustaría más información sobre el servicio: ' + serviceName + '.';
  window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(message), '_blank');
}
function closeStaticService() { closeModal('ssOverlay'); }
function closeStaticServiceIfBg(e) { if (e.target === document.getElementById('ssOverlay')) closeStaticService(); }

/* ==========================================================================
   Mariposas del hero
   Las trayectorias se calculan en cada vuelta con el tamaño real del ramo y se
   reproducen con Web Animations (transform), que el navegador ejecuta en la
   gráfica: el hilo principal queda libre incluso en móviles modestos.
   ========================================================================== */
(function butterflies() {
  var stage = document.querySelector('.hero-stage');
  var hero = document.querySelector('.hero');
  if (!stage || !hero || !stage.animate) return;
  var A = stage.querySelector('[data-butterfly="a"]');
  var B = stage.querySelector('[data-butterfly="b"]');
  var LOW = document.documentElement.classList.contains('low-power');
  var running = [];

  function track(anim) { running.push(anim); anim.finished.catch(function () {}).then(function () { running = running.filter(function (a) { return a !== anim; }); }); return anim; }

  // Punto de aterrizaje: la parte alta del girasol
  function landingSpot() {
    var s = stage.getBoundingClientRect();
    var g = stage.querySelector('.h-flower[data-flower*="girasol"]') || stage.querySelector('.h-flower');
    var r = g.getBoundingClientRect();
    return { x: r.left - s.left + r.width * 0.5, y: r.top - s.top + r.height * 0.07 };
  }

  // Zona segura: el hero recorta lo que sale de él (overflow: hidden) y en móvil
  // el ramo queda cerca de los bordes. Se mide el centro de la mariposa, así que
  // se deja medio ancho girado (~40 px) más aire para que ningún borde la toque.
  var EDGE = 52;
  function bounds() {
    var s = stage.getBoundingClientRect(), hr = hero.getBoundingClientRect();
    var narrow = s.width < hr.width * 0.7; // móvil: el ramo no ocupa todo el ancho
    return {
      top: hr.top - s.top + EDGE,
      left: narrow ? hr.left - s.left + EDGE : -Infinity,
      right: narrow ? hr.left + hero.clientWidth - s.left - EDGE : Infinity
    };
  }

  // Curva Catmull-Rom → keyframes de transform (posición + rumbo + leve vaivén).
  // fade: aparece/desaparece en los extremos en vez de cortarse contra el borde.
  function pathFrames(points, landUpright, fade) {
    var box = bounds();
    var frames = [], N = 36, i, t, seg, p0, p1, p2, p3, u, x, y, heading;
    var pts = [points[0]].concat(points, [points[points.length - 1]]);
    for (i = 0; i <= N; i++) {
      t = i / N * (pts.length - 3);
      seg = Math.min(Math.floor(t), pts.length - 4);
      u = t - seg;
      p0 = pts[seg]; p1 = pts[seg + 1]; p2 = pts[seg + 2]; p3 = pts[seg + 3];
      x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * u + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u * u + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u * u * u);
      y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * u + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u * u + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u * u * u);
      y += Math.sin(i * 1.7) * 3;
      frames.push({ x: Math.min(box.right, Math.max(box.left, x)), y: Math.max(box.top, y) });
    }
    return frames.map(function (f, k) {
      var prev = frames[Math.max(0, k - 1)], next = frames[Math.min(frames.length - 1, k + 1)];
      heading = Math.atan2(next.y - prev.y, next.x - prev.x) * 180 / Math.PI + 90;
      if (heading > 180) heading -= 360;
      heading = Math.max(-70, Math.min(70, heading)); // nunca boca abajo
      if (landUpright && k > frames.length * 0.82) heading = heading * (frames.length - 1 - k) / (frames.length * 0.18);
      var kf = { transform: 'translate(' + f.x.toFixed(1) + 'px,' + f.y.toFixed(1) + 'px) rotate(' + heading.toFixed(1) + 'deg)' };
      if (fade) {
        var o = 1, last = frames.length - 1;
        if (fade.in) o = Math.min(o, k / 5);
        if (fade.out) o = Math.min(o, (last - k) / 5);
        kf.opacity = Math.max(0, Math.min(1, o));
      }
      return kf;
    });
  }

  function flap(bf, rate) {
    var r = bf.querySelector('.bf-wing--r'), l = bf.querySelector('.bf-wing--l');
    var opts = { duration: 150, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' };
    var a1 = track(r.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(74deg)' }], opts));
    var a2 = track(l.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-74deg)' }], opts));
    a1.playbackRate = a2.playbackRate = rate || 1;
    return [a1, a2];
  }
  function setRate(wings, rate) { wings.forEach(function (a) { a.updatePlaybackRate ? a.updatePlaybackRate(rate) : (a.playbackRate = rate); }); }

  function fly(bf, points, duration, upright, fade) {
    bf.style.opacity = '1';
    return track(bf.animate(pathFrames(points, upright, fade), { duration: duration, easing: 'linear', fill: 'forwards' })).finished;
  }

  // Mariposa rosa: entra, revolotea, se posa en el girasol, descansa y se va
  function cycleA(wings) {
    var w = stage.clientWidth, h = stage.clientHeight, land = landingSpot();
    setRate(wings, 1);
    return fly(A, [
      { x: w * 1.15, y: -h * 0.06 }, { x: w * 0.86, y: h * 0.22 }, { x: w * 0.64, y: h * 0.1 },
      { x: w * 0.78, y: -h * 0.02 }, { x: land.x + 6, y: land.y - 22 }, { x: land.x, y: land.y }
    ], 5200, true, { in: true }).then(function () {
      setRate(wings, 0.1); // abre y cierra las alas despacio, posada
      return wait(3600);
    }).then(function () {
      setRate(wings, 1);
      var p = landingSpot();
      return fly(A, [
        { x: p.x, y: p.y }, { x: p.x - w * 0.12, y: p.y - h * 0.08 }, { x: w * 0.22, y: h * 0.06 },
        { x: w * 0.05, y: h * 0.3 }, { x: -w * 0.25, y: h * 0.12 }
      ], 4200, false, { out: true });
    }).then(function () { A.style.opacity = '0'; return wait(2600); }).then(function () { return cycleA(wings); });
  }

  // Mariposa dorada: revoloteo continuo por la izquierda del ramo
  function cycleB() {
    var w = stage.clientWidth, h = stage.clientHeight, pts = [], i, rnd = Math.random;
    var first = !B._last, last = B._last || { x: -w * 0.2, y: h * 0.45 };
    pts.push(last);
    for (i = 0; i < 4; i++) pts.push({ x: w * (0.04 + rnd() * 0.4), y: h * (0.12 + rnd() * 0.5) });
    B._last = pts[pts.length - 1];
    return fly(B, pts, 6400 + rnd() * 1800, false, first ? { in: true } : null).then(cycleB);
  }

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function perchStill() { // "Reducir movimiento": una mariposa quieta posada
    var p = landingSpot();
    A.style.opacity = '1';
    A.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
  }

  function start() {
    if (REDUCED) {
      // Esperar a que las flores estén en su sitio antes de medir
      setTimeout(perchStill, 150);
      window.addEventListener('resize', perchStill);
      return;
    }
    var wingsA = flap(A);
    cycleA(wingsA);
    if (!LOW && B) setTimeout(function () { flap(B, 1.15); cycleB(); }, 2400);
  }

  // Empieza cuando las flores ya han caído en la envoltura
  var begun = false;
  function begin() { if (begun) return; begun = true; setTimeout(start, REDUCED ? 0 : 1900); }
  if (document.documentElement.classList.contains('is-loaded')) begin();
  else new MutationObserver(function (m, obs) {
    if (document.documentElement.classList.contains('is-loaded')) { obs.disconnect(); begin(); }
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  // Pausar todo cuando el hero no está en pantalla
  new IntersectionObserver(function (entries) {
    var visible = entries[0].isIntersecting;
    hero.classList.toggle('is-paused', !visible);
    running.forEach(function (a) { visible ? a.play() : a.pause(); });
  }, { threshold: 0.05 }).observe(hero);
})();

/* ── Flores favoritas: se revelan girando una vez ── */
(function flipReveal() {
  var grids = document.querySelectorAll('[data-flip-reveal]');
  if (!grids.length) return;
  if (REDUCED || !('IntersectionObserver' in window)) { grids.forEach(function (g) { g.classList.add('is-revealed'); }); return; }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-revealed'); io.unobserve(e.target); } });
  }, { threshold: 0.35 });
  grids.forEach(function (g) { io.observe(g); });
})();
