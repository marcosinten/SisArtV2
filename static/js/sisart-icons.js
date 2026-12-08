/* Sisart · iconos
   Las plantillas usan <i data-lucide="nombre">. Este puente sustituye Lucide:
   convierte cada uno en un icono Phosphor duotono (fuente ligera, sin SVG por
   icono) y mantiene la llamada lucide.createIcons() que ya hace el proyecto. */
(function () {
  var MAP = {
    'search': 'magnifying-glass', 'search-x': 'magnifying-glass-minus', 'package-search': 'package',
    'trash-2': 'trash', 'trash': 'trash', 'plus': 'plus', 'x': 'x', 'menu': 'list',
    'flower': 'flower', 'flower-2': 'flower-tulip', 'edit-2': 'pencil-simple', 'edit': 'pencil-simple',
    'chevron-right': 'caret-right', 'chevron-left': 'caret-left', 'chevron-down': 'caret-down',
    'arrow-right': 'arrow-right', 'arrow-left': 'arrow-left',
    'star': 'star', 'heart': 'heart', 'image': 'image', 'camera': 'camera',
    'circle-alert': 'warning-circle', 'alert-circle': 'warning-circle', 'alert-triangle': 'warning',
    'info': 'info', 'help-circle': 'question', 'check-circle': 'check-circle', 'check': 'check',
    'message-circle': 'chat-circle-dots', 'mail': 'envelope-simple', 'mail-check': 'envelope-open',
    'user': 'user', 'user-plus': 'user-plus', 'log-out': 'sign-out', 'key': 'key',
    'shield-check': 'shield-check', 'upload-cloud': 'cloud-arrow-up', 'shopping-bag': 'shopping-bag',
    'refresh-cw': 'arrows-clockwise', 'loader': 'spinner-gap', 'palette': 'palette', 'package': 'package',
    'truck': 'truck', 'trending-up': 'trend-up', 'tag': 'tag', 'gift': 'gift', 'scan': 'scan',
    'layout-dashboard': 'squares-four', 'grid': 'squares-four', 'home': 'house', 'filter': 'funnel',
    'eye': 'eye', 'dollar-sign': 'currency-dollar', 'clock': 'clock', 'history': 'clock-counter-clockwise',
    'settings': 'gear-six', 'briefcase': 'briefcase', 'book-open': 'book-open-text', 'sparkles': 'sparkle'
  };

  function sizeFrom(el) {
    var w = el.style && (el.style.width || el.style.height);
    return w && /px|rem|em/.test(w) ? w : '';
  }

  var NS = 'http://www.w3.org/2000/svg';
  var SPRITE = (window.SISART_STATIC || '/static/') + 'img/icons.svg';

  function make(name, cls) {
    var ph = MAP[name] || name;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', ((cls || '') + ' sis-icon').trim());
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('data-icon', name);
    var use = document.createElementNS(NS, 'use');
    use.setAttribute('href', SPRITE + '#ph-' + ph);
    svg.appendChild(use);
    return svg;
  }

  function render(root) {
    var scope = root && root.querySelectorAll ? root : document;
    var nodes = scope.querySelectorAll('[data-lucide]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var icon = make(el.getAttribute('data-lucide'), el.getAttribute('class'));
      var size = sizeFrom(el);
      var color = el.style && el.style.color;
      if (size) { icon.style.width = size; icon.style.height = size; }
      if (color) icon.style.color = color;
      if (el.id) icon.id = el.id;
      el.replaceWith(icon);
    }
  }

  window.SisIcons = { render: render, make: make, map: MAP };
  // Compatibilidad: el proyecto llama lucide.createIcons() en muchos sitios.
  window.lucide = { createIcons: function () { render(document); } };
})();
