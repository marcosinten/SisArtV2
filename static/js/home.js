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
        if (show) visible++;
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
