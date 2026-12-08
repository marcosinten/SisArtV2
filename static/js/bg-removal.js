/* Quitar el fondo de una foto en el navegador (módulo compartido)
   Usa @imgly/background-removal: segmenta la foto real; no genera ni inventa
   imagen. El modelo se descarga la primera vez y queda en la caché del navegador. */

const LIB_URL = 'https://esm.sh/@imgly/background-removal@1.7.0';
const MODEL_URL = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/';
export const MAX_SIDE = 1600;

export function loadBitmap(src) {
  if (window.createImageBitmap && src instanceof Blob) return createImageBitmap(src);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = typeof src === 'string' ? src : URL.createObjectURL(src);
  });
}

export function toCanvas(img, maxSide = MAX_SIDE) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** ¿La imagen ya trae fondo transparente? (PNG/WebP recortados) */
export function hasTransparency(canvas) {
  try {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let transparent = 0, samples = 0;
    for (let i = 3; i < d.length; i += 4 * 61) { samples++; if (d[i] < 250) transparent++; }
    return transparent / samples > 0.04;
  } catch (e) { return false; }
}

/** Recorta al contorno de lo visible. Devuelve null si quedó vacío. */
export function trim(canvas, pad = 4) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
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
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** Foto → canvas sin fondo y recortado. onProgress(texto, fracción|null) */
export async function removeBackground(file, onProgress = () => {}) {
  const bmp = await loadBitmap(file);
  const source = toCanvas(bmp);
  if (hasTransparency(source)) return trim(source); // ya venía recortada

  onProgress('Preparando la herramienta (solo la primera vez)…', 0);
  const lib = await import(/* webpackIgnore: true */ LIB_URL);
  const lowMem = (navigator.deviceMemory && navigator.deviceMemory <= 4) || window.matchMedia('(max-width: 700px)').matches;
  const input = await new Promise((r) => source.toBlob(r, 'image/png'));
  const blob = await lib.removeBackground(input, {
    publicPath: MODEL_URL,
    model: lowMem ? 'isnet_quint8' : 'isnet_fp16',
    output: { format: 'image/png' },
    progress: (key, current, total) => {
      if (String(key).startsWith('fetch') && total) onProgress(`Descargando la herramienta… ${Math.round(current / total * 100)} %`, current / total);
      else onProgress('Quitando el fondo…', null);
    }
  });
  const cut = await loadBitmap(blob);
  const out = document.createElement('canvas');
  out.width = source.width; out.height = source.height;
  out.getContext('2d').drawImage(cut, 0, 0, source.width, source.height);
  return trim(out);
}

/** La "vista superior" a partir de la flor completa: la cabeza de la flor. */
export function cropHead(canvas) {
  const w = canvas.width, h = canvas.height;
  const headH = Math.min(h, Math.round(Math.max(w * 1.05, h * 0.32)));
  const c = document.createElement('canvas');
  c.width = w; c.height = headH;
  c.getContext('2d').drawImage(canvas, 0, 0, w, headH, 0, 0, w, headH);
  return trim(c) || c;
}

/** Canvas → File WebP (PNG si el navegador no exporta WebP) */
export function canvasToFile(canvas, baseName) {
  return new Promise((resolve) => {
    canvas.toBlob((b) => {
      const done = (blob) => resolve(new File([blob], `${baseName}.${blob.type === 'image/webp' ? 'webp' : 'png'}`, { type: blob.type }));
      if (b && b.type === 'image/webp') done(b);
      else canvas.toBlob(done, 'image/png');
    }, 'image/webp', 0.9);
  });
}
