/* Navegación pública: enlace activo, sombra al hacer scroll y menú móvil */
(function () {
  var nav = document.getElementById('sisNav');
  var links = document.getElementById('navLinksWrap');
  var btn = document.getElementById('navHamburgerBtn');
  var backdrop = document.getElementById('navMenuBackdrop');
  if (!nav || !links) return;

  /* Enlace activo según ruta y ancla */
  var items = links.querySelectorAll('a[data-nav]');
  function updateActive() {
    var path = location.pathname, hash = location.hash;
    items.forEach(function (a) {
      var key = a.getAttribute('data-nav'), on = false;
      if (key === 'home') on = path === '/' && hash !== '#servicios-adicionales';
      else if (key === 'shop') on = path.indexOf('/tienda') === 0;
      else if (key === 'services') on = path === '/' && hash === '#servicios-adicionales';
      else if (key === 'designer') on = path.indexOf('/bouquet/') === 0;
      else if (key === 'track') on = path.indexOf('/orders/track') === 0;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('hashchange', updateActive);
  updateActive();

  /* Borde y sombra solo cuando la página ya se desplazó */
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      nav.classList.toggle('is-scrolled', window.scrollY > 8);
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* Menú móvil */
  function setMenu(open) {
    // Un solo panel abierto a la vez: el menú cierra los paneles del diseñador
    if (open && window.closeMobileOverlays) window.closeMobileOverlays();
    links.classList.toggle('open', open);
    if (backdrop) backdrop.classList.toggle('is-active', open);
    if (btn) {
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
    }
  }
  window.toggleNavMenu = function (force) {
    setMenu(typeof force === 'boolean' ? force : !links.classList.contains('open'));
  };
  if (btn) btn.addEventListener('click', function () { window.toggleNavMenu(); });
  if (backdrop) backdrop.addEventListener('click', function () { setMenu(false); });
  items.forEach(function (a) {
    a.addEventListener('click', function () { setMenu(false); setTimeout(updateActive, 60); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && links.classList.contains('open')) { setMenu(false); btn && btn.focus(); }
  });
  window.addEventListener('resize', function () { if (window.innerWidth > 960) setMenu(false); });
})();
