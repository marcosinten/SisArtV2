/* Seguimiento: recuerda en este teléfono los pedidos que el cliente abrió,
 * para que no pierda el enlace aunque cierre la página sin tener cuenta.
 * Solo guarda número, nombre del producto, fecha y enlace (nada personal). */
(function () {
  'use strict';
  var KEY = 'sisart.orders';
  var MAX = 10;

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; }
  }
  function write(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch (e) {}
  }

  var save = document.querySelector('[data-save-order]');
  if (save) {
    var entry = { id: save.dataset.id, url: save.dataset.url, what: save.dataset.what, date: save.dataset.date };
    write([entry].concat(read().filter(function (o) { return o.url !== entry.url; })));
  }

  var box = document.querySelector('[data-recent-orders]');
  var list = box && box.querySelector('[data-recent-list]');
  var orders = read();
  if (!box || !list || !orders.length) return;
  orders.forEach(function (o) {
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.className = 'recent-item';
    a.href = o.url;
    var main = document.createElement('span');
    main.className = 'recent-main';
    var num = document.createElement('strong');
    num.textContent = 'Pedido #' + o.id;
    var what = document.createElement('span');
    what.textContent = o.what || '';
    main.append(num, what);
    var date = document.createElement('span');
    date.className = 'recent-date';
    date.textContent = o.date || '';
    a.append(main, date);
    li.appendChild(a);
    list.appendChild(li);
  });
  box.hidden = false;
})();
