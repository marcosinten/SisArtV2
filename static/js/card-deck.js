/* Mazo de cartas para móvil
   Contenedores con [data-deck]: en pantallas estrechas sus tarjetas se apilan;
   se ve una delante y las siguientes asoman detrás. Las flechas laterales o un
   deslizamiento horizontal pasan la carta de delante al fondo del mazo.
   Solo transform/opacity: fluido también en móviles modestos. */
(function () {
  var MQ = window.matchMedia('(max-width: 760px)');
  var decks = [];

  function Deck(root) {
    this.root = root;
    this.cards = Array.prototype.filter.call(root.children, function (c) { return !c.classList.contains('deck-ctrl'); });
    this.i = 0;
    this.on = false;
    this.label = root.getAttribute('data-deck') || 'tarjetas';
    if (this.cards.length < 2) return;
    decks.push(this);
  }

  Deck.prototype.build = function () {
    var self = this;
    var prev = document.createElement('button');
    var next = document.createElement('button');
    var count = document.createElement('span');
    prev.type = next.type = 'button';
    prev.className = 'deck-ctrl deck-btn deck-btn--prev';
    next.className = 'deck-ctrl deck-btn deck-btn--next';
    prev.setAttribute('aria-label', 'Ver la tarjeta anterior de ' + this.label);
    next.setAttribute('aria-label', 'Ver la siguiente tarjeta de ' + this.label);
    prev.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
    next.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
    count.className = 'deck-ctrl deck-count';
    count.setAttribute('aria-live', 'polite');
    prev.addEventListener('click', function () { self.go(-1); });
    next.addEventListener('click', function () { self.go(1); });
    this.ctrls = [prev, next, count];
    this.count = count;

    // Deslizar con el dedo
    var x0 = null, y0 = null;
    this.onDown = function (e) { x0 = e.clientX; y0 = e.clientY; };
    this.onUp = function (e) {
      if (x0 === null) return;
      var dx = e.clientX - x0, dy = e.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) self.go(dx < 0 ? 1 : -1);
    };
  };

  Deck.prototype.enable = function () {
    if (this.on) return;
    if (!this.ctrls) this.build();
    this.on = true;
    this.root.classList.add('is-deck');
    var r = this.root;
    this.ctrls.forEach(function (c) { r.appendChild(c); });
    r.addEventListener('pointerdown', this.onDown);
    r.addEventListener('pointerup', this.onUp);
    this.render();
  };

  Deck.prototype.disable = function () {
    if (!this.on) return;
    this.on = false;
    this.root.classList.remove('is-deck');
    this.ctrls.forEach(function (c) { c.remove(); });
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointerup', this.onUp);
    this.cards.forEach(function (c) { c.removeAttribute('data-pos'); c.removeAttribute('aria-hidden'); c.inert = false; });
  };

  Deck.prototype.go = function (d) {
    var n = this.cards.length;
    this.dir = d;
    this.i = (this.i + d + n) % n;
    this.render();
  };

  Deck.prototype.render = function () {
    var n = this.cards.length, i = this.i, dir = this.dir || 1;
    this.cards.forEach(function (c, k) {
      var pos = (k - i + n) % n; // 0 = delante, 1 y 2 = detrás
      // La carta que acaba de salir se va hacia atrás por el lado correcto
      var leaving = (dir > 0 && pos === n - 1) ? 'out' : String(Math.min(pos, 3));
      c.setAttribute('data-pos', leaving);
      // Tras salir por un lado, vuelve al fondo del mazo
      if (leaving === 'out') setTimeout(function () {
        if (c.getAttribute('data-pos') === 'out') c.setAttribute('data-pos', String(Math.min(pos, 3)));
      }, 360);
      c.setAttribute('aria-hidden', pos === 0 ? 'false' : 'true');
      c.inert = pos !== 0;
    });
    this.count.textContent = (i + 1) + ' / ' + n;
  };

  function sync() { decks.forEach(function (d) { MQ.matches ? d.enable() : d.disable(); }); }

  document.querySelectorAll('[data-deck]').forEach(function (el) { new Deck(el); });
  sync();
  if (MQ.addEventListener) MQ.addEventListener('change', sync); else MQ.addListener(sync);
})();
