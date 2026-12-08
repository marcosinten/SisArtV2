/* Editor de envolturas (panel del vendedor)
   1. La foto se reduce a 1600 px y se le quita el fondo con IA en el navegador
      (@imgly/background-removal, el modelo se descarga una vez y queda en caché).
   2. Borrador / restaurar con pincel para limpiar restos.
   3. Vista previa con flores usando la misma colocación que el servidor
      (Wrapper.normalize): lienzo 800×1200 con el hueco de la envoltura clásica.
   4. Al guardar se envía solo el recorte; el servidor genera la versión final. */

const LIB_URL = 'https://esm.sh/@imgly/background-removal@1.7.0';
const MODEL_URL = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/';
const CANVAS_W = 800, CANVAS_H = 1200;
const BOX = [15, 155, 792, 1100];
const MAX_SIDE = 1600;

const $ = (id) => document.getElementById(id);
const form = $('wrapperForm');
if (form) init();

function init() {
  const isClassic = form.dataset.classic === '1';
  const els = {
    file: $('wrFile'), drop: $('wrDrop'), progress: $('wrProgress'), bar: $('wrProgressBar'), ptext: $('wrProgressText'),
    wrap: $('wrCanvasWrap'), canvas: $('wrCanvas'), cursor: $('wrCursor'), tools: $('wrTools'), hint: $('wrToolHint'),
    brush: $('wrBrush'), undo: $('wrUndo'), skip: $('wrSkip'), cutoutInput: $('wrCutoutInput'),
    back: $('wrBack'), front: $('wrFront'), stageEmpty: $('wrStageEmpty'), save: $('wrSave'),
    scale: form.querySelector('[name="scale"]'), offset: form.querySelector('[name="offset_y"]'),
    top: form.querySelector('[name="front_top"]'), dip: form.querySelector('[name="front_dip"]')
  };

  let orig = null;       // canvas con la foto original (para restaurar)
  let work = els.canvas; // canvas editable (resultado sin fondo)
  let wctx = work.getContext('2d', { willReadFrequently: true });
  let cutout = null;     // canvas recortado al contorno (lo que se guarda)
  let dirty = false;     // hay un recorte nuevo que subir
  let editable = true;
  let tool = 'erase';
  const history = [];

  if (isClassic) {
    form.querySelectorAll('[data-photo-only]').forEach((el) => { el.hidden = true; });
    const img = new Image();
    img.onload = () => { cutout = img; render(); };
    img.src = form.dataset.classicSrc;
  } else if (form.dataset.cutout) {
    loadExisting(form.dataset.cutout);
  }

  /* ── Subir foto ── */
  els.file.addEventListener('change', () => { if (els.file.files[0]) handleFile(els.file.files[0]); });
  ['dragenter', 'dragover'].forEach((ev) => els.drop.addEventListener(ev, (e) => { e.preventDefault(); els.drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => els.drop.addEventListener(ev, (e) => { e.preventDefault(); els.drop.classList.remove('is-over'); }));
  els.drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) handleFile(f); });

  async function handleFile(file) {
    if (!file.type.startsWith('image/')) return showError('Ese archivo no es una imagen.');
    const bmp = await loadBitmap(file).catch(() => null);
    if (!bmp) return showError('No se pudo abrir la imagen. Prueba con JPG o PNG.');
    orig = toCanvas(bmp, MAX_SIDE);
    els.skip.hidden = !hasTransparency(orig);
    els.skip.onclick = () => { setResult(orig); progress(false); };
    await removeBackground();
  }

  async function removeBackground() {
    progress(true, 0, 'Preparando la herramienta de IA…');
    try {
      const lib = await import(/* webpackIgnore: true */ LIB_URL);
      const lowMem = (navigator.deviceMemory && navigator.deviceMemory <= 4) || window.matchMedia('(max-width: 700px)').matches;
      const input = await new Promise((r) => orig.toBlob(r, 'image/png'));
      const blob = await lib.removeBackground(input, {
        publicPath: MODEL_URL,
        model: lowMem ? 'isnet_quint8' : 'isnet_fp16',
        output: { format: 'image/png' },
        progress: (key, current, total) => {
          if (String(key).startsWith('fetch') && total) {
            progress(true, current / total, `Descargando la herramienta (solo la primera vez)… ${Math.round(current / total * 100)} %`);
          } else {
            progress(true, null, 'Quitando el fondo…');
          }
        }
      });
      const bmp = await loadBitmap(blob);
      const res = document.createElement('canvas');
      res.width = orig.width; res.height = orig.height;
      res.getContext('2d').drawImage(bmp, 0, 0, orig.width, orig.height);
      setResult(res);
      progress(false);
    } catch (err) {
      console.error(err);
      progress(false);
      showError('No se pudo quitar el fondo automáticamente. Revisa tu conexión e inténtalo de nuevo, o sube una imagen que ya no tenga fondo.');
      els.skip.hidden = false;
    }
  }

  function setResult(source) {
    work.width = source.width; work.height = source.height;
    wctx = work.getContext('2d', { willReadFrequently: true });
    wctx.clearRect(0, 0, work.width, work.height);
    wctx.drawImage(source, 0, 0);
    editable = true; dirty = true; history.length = 0; els.undo.disabled = true;
    showEditor(true);
    updateCutout();
  }

  function loadExisting(url) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      orig = toCanvas(img, MAX_SIDE);
      work.width = orig.width; work.height = orig.height;
      wctx = work.getContext('2d', { willReadFrequently: true });
      wctx.drawImage(orig, 0, 0);
      try { wctx.getImageData(0, 0, 1, 1); editable = true; }
      catch (e) { editable = false; }
      showEditor(editable);
      els.wrap.hidden = false;
      cutout = trim(work) || img;
      render();
    };
    img.onerror = () => showError('No se pudo cargar la imagen guardada. Puedes subir la foto de nuevo.');
    img.src = url;
  }

  function showEditor(on) {
    els.wrap.hidden = false;
    els.tools.hidden = !on;
    els.hint.hidden = !on;
  }

  /* ── Pincel: borrar / restaurar ── */
  form.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
    tool = b.dataset.tool;
    form.querySelectorAll('[data-tool]').forEach((x) => {
      const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-checked', String(on));
    });
  }));

  let painting = false, last = null;
  function toLocal(e) {
    const r = work.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (work.width / r.width), y: (e.clientY - r.top) * (work.height / r.height), k: work.width / r.width };
  }
  function dab(x, y, radius) {
    if (tool === 'erase') {
      wctx.save();
      wctx.globalCompositeOperation = 'destination-out';
      wctx.beginPath(); wctx.arc(x, y, radius, 0, Math.PI * 2); wctx.fill();
      wctx.restore();
    } else if (orig) {
      const s = Math.ceil(radius * 2) + 2, sx = Math.floor(x - radius - 1), sy = Math.floor(y - radius - 1);
      wctx.save();
      wctx.beginPath(); wctx.arc(x, y, radius, 0, Math.PI * 2); wctx.clip();
      wctx.clearRect(sx, sy, s, s);
      wctx.drawImage(orig, sx, sy, s, s, sx, sy, s, s);
      wctx.restore();
    }
  }
  function stroke(p) {
    const radius = (Number(els.brush.value) / 2) * p.k;
    if (!last) { dab(p.x, p.y, radius); last = p; return; }
    const dx = p.x - last.x, dy = p.y - last.y, dist = Math.hypot(dx, dy), step = Math.max(1, radius / 3);
    for (let d = step; d <= dist; d += step) dab(last.x + dx * d / dist, last.y + dy * d / dist, radius);
    last = p;
  }
  work.addEventListener('pointerdown', (e) => {
    if (!editable || els.tools.hidden) return;
    e.preventDefault();
    work.setPointerCapture(e.pointerId);
    history.push(wctx.getImageData(0, 0, work.width, work.height));
    if (history.length > 8) history.shift();
    els.undo.disabled = false;
    painting = true; last = null; stroke(toLocal(e));
  });
  work.addEventListener('pointermove', (e) => {
    moveCursor(e);
    if (painting) stroke(toLocal(e));
  });
  const end = () => { if (!painting) return; painting = false; last = null; dirty = true; updateCutout(); };
  work.addEventListener('pointerup', end);
  work.addEventListener('pointercancel', end);
  work.addEventListener('pointerleave', () => { els.cursor.style.opacity = '0'; });
  function moveCursor(e) {
    if (e.pointerType !== 'mouse' || els.tools.hidden) return;
    const r = els.wrap.getBoundingClientRect(), size = Number(els.brush.value);
    els.cursor.style.opacity = '1';
    els.cursor.style.width = els.cursor.style.height = size + 'px';
    els.cursor.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)`;
  }
  els.undo.addEventListener('click', () => {
    const snap = history.pop();
    if (snap) { wctx.putImageData(snap, 0, 0); dirty = true; updateCutout(); }
    els.undo.disabled = history.length === 0;
  });

  /* ── Recorte al contorno y vista previa ── */
  function updateCutout() {
    cutout = trim(work);
    els.save.disabled = !cutout && !isClassic;
    render();
  }

  let raf = 0;
  function render() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      drawPreview();
      outputs();
    });
  }
  [els.scale, els.offset, els.top, els.dip].forEach((input) => input && input.addEventListener('input', render));

  function placement(src) {
    if (isClassic) return { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H };
    const [x0, y0, x1, y1] = BOX, bw = x1 - x0, bh = y1 - y0;
    const scale = Math.max(0.4, Math.min(1.6, Number(els.scale.value) || 1));
    const fit = Math.min(Math.min(bw / src.width, bh / src.height) * scale, CANVAS_W / src.width, CANVAS_H / src.height);
    const w = src.width * fit, h = src.height * fit;
    return { x: x0 + (bw - w) / 2, y: y1 - h + (Number(els.offset.value) || 0) / 100 * CANVAS_H, w, h };
  }

  function drawPreview() {
    const k = els.back.width / CANVAS_W;
    const bctx = els.back.getContext('2d'), fctx = els.front.getContext('2d');
    bctx.clearRect(0, 0, els.back.width, els.back.height);
    fctx.clearRect(0, 0, els.front.width, els.front.height);
    els.stageEmpty.hidden = !!cutout;
    if (!cutout) return;
    const p = placement(cutout);
    bctx.drawImage(cutout, p.x * k, p.y * k, p.w * k, p.h * k);
    const W = els.front.width, H = els.front.height;
    const ft = (Number(els.top.value) || 40) / 100 * H, fd = (Number(els.dip.value) || 68) / 100 * H;
    fctx.save();
    fctx.beginPath();
    fctx.moveTo(0, ft); fctx.lineTo(W * 0.48, fd); fctx.lineTo(W * 0.52, fd); fctx.lineTo(W, ft);
    fctx.lineTo(W, H); fctx.lineTo(0, H); fctx.closePath(); fctx.clip();
    fctx.drawImage(cutout, p.x * k, p.y * k, p.w * k, p.h * k);
    fctx.restore();
  }

  // Las flores bajan o suben con la solapa delantera, igual que en el diseñador
  function shiftFlowers() {
    const flowersBox = form.querySelector('.wr-flowers');
    if (!flowersBox) return;
    const shift = ((Number(els.top.value) || 40) - 40) * 600 / 650; // % del lienzo → % del escenario
    flowersBox.style.transform = `translateY(${shift.toFixed(2)}%)`;
  }

  function outputs() {
    shiftFlowers();
    const set = (id, v) => { const o = $(id); if (o) o.textContent = v; };
    if (els.scale) set('oScale', Math.round(Number(els.scale.value) * 100) + ' %');
    if (els.offset) set('oOffset', (Number(els.offset.value) > 0 ? '+' : '') + Number(els.offset.value) + ' %');
    set('oTop', Math.round(Number(els.top.value)) + ' %');
    set('oDip', Math.round(Number(els.dip.value)) + ' %');
  }
  render();

  /* ── Guardar ── */
  form.addEventListener('submit', async (e) => {
    if (!dirty || !cutout || isClassic) return; // nada nuevo que subir: envío normal
    e.preventDefault();
    els.save.disabled = true;
    const blob = await exportBlob(cutout);
    const dt = new DataTransfer();
    dt.items.add(new File([blob], blob.type === 'image/webp' ? 'recorte.webp' : 'recorte.png', { type: blob.type }));
    els.cutoutInput.files = dt.files;
    form.submit();
  });

  /* ── Utilidades ── */
  function progress(on, ratio, text) {
    els.progress.hidden = !on;
    els.drop.classList.toggle('is-busy', on);
    if (!on) return;
    els.ptext.textContent = text || '';
    els.progress.classList.toggle('is-indeterminate', ratio === null);
    if (ratio !== null) els.bar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, ratio))})`;
  }
  function showError(msg) {
    let box = form.querySelector('.wr-error');
    if (!box) { box = document.createElement('div'); box.className = 'wr-error'; box.setAttribute('role', 'alert'); form.prepend(box); }
    box.textContent = msg;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function loadBitmap(src) {
  if (window.createImageBitmap && src instanceof Blob) return createImageBitmap(src);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = typeof src === 'string' ? src : URL.createObjectURL(src);
  });
}

function toCanvas(img, maxSide) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function hasTransparency(canvas) {
  try {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < d.length; i += 4 * 97) if (d[i] < 250) return true;
  } catch (e) { /* imagen protegida */ }
  return false;
}

function trim(canvas) {
  let data;
  try { data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; }
  catch (e) { return null; }
  const w = canvas.width, h = canvas.height;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function exportBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob((b) => {
      if (b && b.type === 'image/webp') resolve(b);
      else canvas.toBlob(resolve, 'image/png'); // Safari antiguo no exporta WebP
    }, 'image/webp', 0.92);
  });
}
