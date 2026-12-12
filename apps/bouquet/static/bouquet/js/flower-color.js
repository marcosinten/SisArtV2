/* Pintar flores en el navegador (prototipo).
   Mismo método que apps/bouquet/recolor.py, para que la vista previa y la foto
   del pedido coincidan:
   - pétalos = lo visible que no es tallo/hojas verdes ni tallo gris oscuro;
   - el color nuevo se modula con la luz y sombra de la foto (textura del limpiapipas).
   Cada combinación flor + color se calcula una vez y se guarda como blob URL. */
window.FlowerColor = (function () {
    const cache = new Map();
    const MAX_SIDE = 700; // suficiente para el lienzo; mantiene el cálculo en ~20 ms

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous'; // Cloudinary permite CORS; sin esto el canvas no se puede leer
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
        });
    }

    function hsv(r, g, b) {
        const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
        let h = 0;
        if (d) {
            if (max === r) h = ((g - b) / d) % 6;
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h /= 6; if (h < 0) h += 1;
        }
        return [h * 255, max ? (d / max) * 255 : 0, max];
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
        const mask = new Float32Array(n), lum = new Uint8Array(n), hist = new Uint32Array(256);
        let total = 0;
        for (let i = 0; i < n; i++) {
            const o = i * 4, r = px[o], g = px[o + 1], b = px[o + 2], a = px[o + 3];
            const L = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
            lum[i] = L;
            if (a <= 12) continue;
            const [H, S, V] = hsv(r, g, b);
            const green = H >= 43 && H <= 120 && S >= 64;
            const greyStem = S <= 92 && V <= 140;
            if (!green && !greyStem) { mask[i] = 1; hist[L]++; total++; }
        }
        if (!total) return null;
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

    return { url };
})();
