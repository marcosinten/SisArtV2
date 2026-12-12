/* Sisart · confirmaciones
   Sustituye el confirm() gris del navegador por una ventana con el diseño de Sisart.
   Escritorio: tarjeta centrada. Móvil: hoja que sube desde abajo (igual en iOS y Android).

   Uso en HTML (cualquier <form>):
     <form data-confirm="Texto" data-confirm-title="¿Eliminar?" data-confirm-ok="Eliminar"
           data-confirm-tone="danger|success|warning">
   Uso en JS:
     SisConfirm.ask({ title, message, ok, cancel, tone }).then(function (yes) { … });
*/
(function () {
  'use strict';

  var TONES = {
    danger:  { icon: 'trash-2' },
    success: { icon: 'check-circle' },
    warning: { icon: 'x-circle' },
    neutral: { icon: 'info' }
  };
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)');
  var MOBILE = window.matchMedia('(max-width: 560px)');
  var open = null;   // solo una a la vez

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function ask(opts) {
    opts = opts || {};
    if (open) open.close(false);
    var tone = TONES[opts.tone] ? opts.tone : 'neutral';

    return new Promise(function (resolve) {
      var lastFocus = document.activeElement;
      var root = el('div', 'sconfirm sconfirm--' + tone);
      var scrim = el('div', 'sconfirm-scrim');
      var box = el('div', 'sconfirm-box');
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-modal', 'true');

      var icon = el('span', 'sconfirm-icon');
      icon.setAttribute('aria-hidden', 'true');
      var i = el('i'); i.setAttribute('data-lucide', opts.icon || TONES[tone].icon); icon.appendChild(i);

      var title = el('h2', 'sconfirm-title', opts.title || '¿Seguro?');
      title.id = 'sconfirm-t-' + Date.now();
      box.setAttribute('aria-labelledby', title.id);
      box.append(icon, title);
      if (opts.message) {
        var msg = el('p', 'sconfirm-msg', opts.message);
        msg.id = title.id + '-m';
        box.setAttribute('aria-describedby', msg.id);
        box.appendChild(msg);
      }

      var actions = el('div', 'sconfirm-actions');
      var cancel = el('button', 'sconfirm-btn sconfirm-btn--cancel', opts.cancel || 'Cancelar');
      var ok = el('button', 'sconfirm-btn sconfirm-btn--ok', opts.ok || 'Aceptar');
      cancel.type = ok.type = 'button';
      actions.append(cancel, ok);
      box.appendChild(actions);
      root.append(scrim, box);
      document.body.appendChild(root);
      if (window.lucide) window.lucide.createIcons();
      document.documentElement.classList.add('sconfirm-lock');

      var done = false;
      function close(result) {
        if (done) return;
        done = true;
        open = null;
        document.removeEventListener('keydown', onKey, true);
        var out = animate(false);
        out.then(function () {
          root.remove();
          if (!document.querySelector('.sconfirm')) document.documentElement.classList.remove('sconfirm-lock');
          if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
        });
        resolve(result);
      }

      function animate(entering) {
        if (!box.animate) return Promise.resolve();
        var sheet = MOBILE.matches && !REDUCED.matches;
        var from = REDUCED.matches ? { opacity: 0 }
          : sheet ? { transform: 'translateY(100%)' }
          : { opacity: 0, transform: 'scale(.96) translateY(6px)' };
        var to = REDUCED.matches ? { opacity: 1 }
          : sheet ? { transform: 'translateY(0)' }
          : { opacity: 1, transform: 'none' };
        var frames = entering ? [from, to] : [to, from];
        // Entra un poco más lenta de lo que sale: la salida no debe hacer esperar
        var t = { duration: entering ? (sheet ? 320 : 200) : (sheet ? 220 : 140), easing: 'cubic-bezier(.32,.72,0,1)', fill: 'both' };
        scrim.animate(entering ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], t);
        return box.animate(frames, t).finished.catch(function () {});
      }

      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); close(false); return; }
        if (e.key === 'Tab') {   // el foco no sale de la ventana
          var f = [cancel, ok];
          var idx = f.indexOf(document.activeElement);
          e.preventDefault();
          f[(idx + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        }
      }

      cancel.addEventListener('click', function () { close(false); });
      ok.addEventListener('click', function () { close(true); });
      scrim.addEventListener('click', function () { close(false); });
      document.addEventListener('keydown', onKey, true);

      open = { close: close };
      animate(true);
      // Para borrar, el foco empieza en «Cancelar»: un Enter por error no destruye nada
      (tone === 'danger' ? cancel : ok).focus({ preventScroll: true });
    });
  }

  // Formularios con data-confirm: se envían solo si la persona acepta
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.matches || !form.matches('form[data-confirm]')) return;
    if (form.dataset.confirmed === '1') { form.dataset.confirmed = ''; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    var submitter = e.submitter;
    ask({
      title: form.dataset.confirmTitle,
      message: form.dataset.confirm,
      ok: form.dataset.confirmOk,
      cancel: form.dataset.confirmCancel,
      tone: form.dataset.confirmTone || 'danger'
    }).then(function (yes) {
      if (!yes) return;
      form.dataset.confirmed = '1';
      if (form.requestSubmit) form.requestSubmit(submitter && submitter.form === form ? submitter : undefined);
      else form.submit();
    });
  }, true);

  window.SisConfirm = { ask: ask };
})();
