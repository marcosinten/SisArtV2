/* Pintar flores en el navegador (prototipo).
   Mismo método que apps/bouquet/recolor.py, para que la vista previa y la foto
   del pedido coincidan:
   - pétalos = lo visible que no es tallo/hojas verdes ni tallo gris oscuro;
   - el color nuevo se modula con la luz y sombra de la foto (textura del limpiapipas).
   Cada combinación flor + color se calcula una vez y se guarda como blob URL. */
window.FlowerColor = (function () {
    const cache = new Map();
    const MAX_SIDE = 560; // la flor se ve a ~200 px CSS (×3 en móviles de alta densidad)

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous'; // Cloudinary permite CORS; sin esto el canvas no se puede leer
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
        });
    }

    // Máximo/mínimo en un cuadrado de lado 2r+1 (MaxFilter/MinFilter de Pillow).
    // Separable y con sumas acumuladas: coste fijo por píxel sea cual sea r.
    function morph(src, w, h, r, isMax) {
        const n = src.length, tmp = new Uint8Array(n), out = new Uint8Array(n);
        const line = new Int32Array(Math.max(w, h) + 1);
        const pass = (from, to, len, count, stride, step) => {
            for (let l = 0; l < count; l++) {
                const start = l * stride;
                line[0] = 0;
                for (let k = 0; k < len; k++) line[k + 1] = line[k] + from[start + k * step];
                for (let k = 0; k < len; k++) {
                    const lo = Math.max(0, k - r), hi = Math.min(len, k + r + 1);
                    const sum = line[hi] - line[lo];
                    // Fuera del borde cuenta como "vacío" para el máximo y "lleno" para el mínimo
                    to[start + k * step] = isMax ? (sum > 0 ? 1 : 0) : (sum === hi - lo ? 1 : 0);
                }
            }
        };
        pass(src, tmp, w, h, w, 1);   // filas
        pass(tmp, out, h, w, 1, w);   // columnas
        return out;
    }

    function paint(img, rgb) {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h);
        const px = data.data, n = w * h;
        // Clasificación por píxel (mismos umbrales que recolor.py, escala 0-255)
        const lum = new Uint8Array(n), alpha = new Uint8Array(n), edge = new Uint8Array(n);
        const green = new Uint8Array(n), grey = new Uint8Array(n), yGreen = new Uint8Array(n);
        let core = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
            const o = i * 4, r = px[o], g = px[o + 1], b = px[o + 2], a = px[o + 3];
            lum[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
            if (a <= 12) continue;
            alpha[i] = 1;
            if (a < 235) edge[i] = 1;
            // HSV en escala 0-255 (como Pillow), sin crear arrays por píxel
            const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
            const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
            const d = max - min, V = max, S = max ? (d * 255) / max : 0;
            let H = 0;
            if (d) {
                let hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
                if (hh < 0) hh += 6;
                H = (hh / 6) * 255;
            }
            const sat = S >= 64;
            green[i] = H >= 43 && H <= 120 && sat ? 1 : 0;
            grey[i] = S <= 92 && V <= 140 ? 1 : 0;
            yGreen[i] = H >= 43 && H <= 49 && sat ? 1 : 0;
            core[i] = !green[i] && !grey[i] ? 1 : 0;
        }
        // Fuera líneas de 1-2 px (orillas de hojas, restos del recorte)
        core = morph(morph(core, w, h, 1, false), w, h, 1, true);
        // Amarillo verdoso: pétalo solo si toca un pétalo
        const nearCore = morph(core, w, h, 3, true);
        const base = new Uint8Array(n);
        for (let i = 0; i < n; i++) base[i] = core[i] || (yGreen[i] && alpha[i] && nearCore[i]) ? 1 : 0;
        // Sombras grises de los pliegues: se pintan si el pétalo las rodea
        const closed = morph(morph(base, w, h, 2, true), w, h, 2, false);
        const m1 = new Uint8Array(n);
        for (let i = 0; i < n; i++) m1[i] = base[i] || (closed[i] && grey[i] && alpha[i]) ? 1 : 0;
        // Contorno semitransparente pegado al pétalo
        const near = morph(m1, w, h, 1, true);
        const mask = new Float32Array(n), hist = new Uint32Array(256);
        let total = 0;
        for (let i = 0; i < n; i++) {
            if (m1[i] || (edge[i] && near[i])) { mask[i] = 1; hist[lum[i]]++; total++; }
        }
        // Bordes suaves (equivale al desenfoque de 0,8 px del servidor)
        const soft = new Float32Array(n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            let sum = 0, cnt = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const yy = y + dy, xx = x + dx;
                if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
                sum += mask[yy * w + xx] * (dy || dx ? 0.6 : 1.4); cnt += dy || dx ? 0.6 : 1.4;
            }
            soft[y * w + x] = sum / cnt;
        }
        let acc = 0, ref = 255;
        for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.75) { ref = Math.max(v, 1); break; } }
        const t = rgb.map(c => c / 255), white = Math.min(...t) > 0.85;
        const lut = [new Uint8Array(256), new Uint8Array(256), new Uint8Array(256)];
        for (let v = 0; v < 256; v++) {
            const shade = Math.min(v / ref, 1.25);
            for (let c = 0; c < 3; c++) {
                let col;
                if (white) col = Math.min(1, 0.18 + 0.8 * shade) * t[c];
                else { const base = Math.min(1, t[c] * shade); col = base + (1 - base) * Math.max(0, Math.min(1, shade - 1)) * 0.6; }
                lut[c][v] = Math.max(0, Math.min(255, Math.round(col * 255)));
            }
        }
        for (let i = 0; i < n; i++) {
            const m = soft[i]; if (!m) continue;
            const o = i * 4, L = lum[i];
            px[o] = px[o] * (1 - m) + lut[0][L] * m;
            px[o + 1] = px[o + 1] * (1 - m) + lut[1][L] * m;
            px[o + 2] = px[o + 2] * (1 - m) + lut[2][L] * m;
        }
        ctx.putImageData(data, 0, 0);
        return new Promise(resolve => canvas.toBlob(blob => resolve(blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png')), 'image/png'));
    }

    function url(src, hex) {
        const key = src + '|' + hex;
        if (!cache.has(key)) {
            const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
            const job = loadImage(src).then(img => paint(img, rgb)).then(result => {
                if (!result) throw new Error('sin pétalos');
                return result;
            });
            job.catch(() => cache.delete(key)); // permite reintentar
            cache.set(key, job);
        }
        return cache.get(key);
    }

    // Prepara en segundo plano los colores de una flor (al abrir la pestaña Color):
    // así, al tocar una muestra, el resultado suele estar listo al instante.
    function warm(src, hexes) {
        const idle = window.requestIdleCallback || (fn => setTimeout(fn, 60));
        const queue = hexes.filter(hex => !cache.has(src + '|' + hex));
        const next = () => {
            const hex = queue.shift();
            if (!hex) return;
            url(src, hex).catch(() => {}).finally(() => idle(next));
        };
        idle(next);
    }

    return { url, warm };
})();
