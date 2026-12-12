function stepPrice(btn, amount) {
    const wrapper = btn.closest('.custom-number-input');
    const input = wrapper.querySelector('input[type="number"]');
    const currentString = input.value.replace(',', '.');
    let value = parseFloat(currentString) || 0;

    value = Math.max(0, value + amount);
    input.value = value.toFixed(2);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function getFlowerImageError(file) {
    if (file.type && !file.type.startsWith('image/')) {
        return 'Ese archivo no es una imagen. Sube una foto JPG, PNG o WebP.';
    }
    return '';
}

/* Quitar el fondo en el navegador (módulo compartido con envolturas) */
let bgModulePromise = null;
function loadBgModule() {
    if (!bgModulePromise) {
        const base = window.SISART_STATIC || '/static/';
        bgModulePromise = import(`${base}js/bg-removal.js`);
    }
    return bgModulePromise;
}
let pendingProcesses = 0;

function initializeFlowerImageCard(card) {
    const input = card.querySelector('input[type="file"]');
    const dropZone = card.querySelector('[data-drop-zone]');
    const changeButton = card.querySelector('[data-change-image]');
    const changeButtonLabel = changeButton.querySelector('span');
    const previewImage = card.querySelector('[data-preview-image]');
    const previewEmpty = card.querySelector('[data-preview-empty]');
    const errorBox = card.querySelector('[data-upload-error]');
    const errorText = card.querySelector('[data-upload-error-text]');
    let hasClientError = false;

    function showError(message) {
        hasClientError = true;
        errorText.textContent = message;
        errorBox.hidden = false;
        card.classList.add('has-error');
    }

    function clearError() {
        hasClientError = false;
        errorText.textContent = '';
        errorBox.hidden = true;
        card.classList.remove('has-error');
    }

    const statusBox = card.querySelector('[data-upload-status]');
    function setStatus(text) {
        if (!statusBox) return;
        statusBox.hidden = !text;
        statusBox.querySelector('span').textContent = text || '';
        card.classList.toggle('is-processing', !!text);
    }

    // Cualquier foto -> sin fondo, recortada al contorno y en WebP
    async function processFile(file) {
        if (!file) return;
        const validationError = getFlowerImageError(file);
        if (validationError) { showError(validationError); return; }
        clearError();
        pendingProcesses++;
        setStatus('Preparando la foto…');
        try {
            const mod = await loadBgModule();
            const cutout = await mod.removeBackground(file, text => setStatus(text));
            if (!cutout) throw new Error('vacía');
            const base = (card.dataset.fileBase || 'flor') + '-' + Date.now();
            const processed = await mod.canvasToFile(cutout, base);
            processed.sisProcessed = true;
            card.sisCutout = cutout;
            const transfer = new DataTransfer();
            transfer.items.add(processed);
            input.files = transfer.files;
            previewFile(processed);
            card.dispatchEvent(new CustomEvent('sis:cutout', { bubbles: true, detail: { canvas: cutout } }));
        } catch (error) {
            console.error(error);
            input.value = '';
            showError('No se pudo quitar el fondo. Revisa tu conexión o prueba con otra foto (flor centrada y con buena luz).');
        } finally {
            pendingProcesses--;
            setStatus('');
        }
    }
    card.sisSetFile = (file, canvas) => {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        card.sisCutout = canvas;
        previewFile(file);
    };

    function previewFile(file) {
        if (!file) return;

        const validationError = getFlowerImageError(file);
        if (validationError) {
            showError(validationError);
            return;
        }

        const reader = new FileReader();
        reader.addEventListener('load', () => {
            previewImage.src = reader.result;
            previewImage.hidden = false;
            previewEmpty.hidden = true;
            changeButtonLabel.textContent = 'Cambiar imagen';
            card.dataset.hasExisting = 'true';
            clearError();
        });
        reader.addEventListener('error', () => {
            showError('No se pudo leer la imagen seleccionada. Intenta con otro archivo.');
        });
        reader.readAsDataURL(file);
    }

    input.addEventListener('change', () => {
        const file = input.files[0];
        if (file && !file.sisProcessed) processFile(file);
    });
    changeButton.addEventListener('click', () => input.click());
    dropZone.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            input.click();
        }
    });

    ['dragenter', 'dragover'].forEach(eventName => {
        dropZone.addEventListener(eventName, event => {
            event.preventDefault();
            dropZone.classList.add('is-dragging');
        });
    });

    ['dragleave', 'drop'].forEach(eventName => {
        dropZone.addEventListener(eventName, event => {
            event.preventDefault();
            dropZone.classList.remove('is-dragging');
        });
    });

    dropZone.addEventListener('drop', event => {
        const files = event.dataTransfer.files;
        if (files.length !== 1) {
            showError('Selecciona una sola imagen para esta vista.');
            return;
        }

        processFile(files[0]);
    });

    return {
        card,
        dropZone,
        isValid() {
            if (hasClientError) return false;
            if (card.classList.contains('is-processing')) return false;

            const isRequired = card.dataset.required === 'true';
            const hasExistingImage = card.dataset.hasExisting === 'true';
            if (isRequired && !hasExistingImage && input.files.length === 0) {
                showError(card.dataset.requiredMessage);
                return false;
            }

            return true;
        }
    };
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.custom-number-input input[type="number"]').forEach(input => {
        input.addEventListener('blur', function formatPrice() {
            const value = parseFloat(this.value.replace(',', '.')) || 0;
            this.value = value.toFixed(2);
            this.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });

    const imageCards = [...document.querySelectorAll('[data-image-card]')]
        .map(initializeFlowerImageCard);

    // Vista superior a partir de la flor completa (la cabeza de la flor)
    const headButton = document.querySelector('[data-head-from-full]');
    const thumbCard = document.querySelector('[data-image-card="thumbnail"]');
    const fullCard = document.querySelector('[data-image-card="image"]');
    if (headButton && thumbCard && fullCard) {
        const refresh = () => { headButton.disabled = !fullCard.sisCutout && !fullCard.dataset.existingUrl; };
        fullCard.addEventListener('sis:cutout', refresh);
        refresh();
        headButton.addEventListener('click', async () => {
            const mod = await loadBgModule();
            let full = fullCard.sisCutout;
            if (!full && fullCard.dataset.existingUrl) {
                try {
                    const img = await new Promise((resolve, reject) => {
                        const i = new Image(); i.crossOrigin = 'anonymous';
                        i.onload = () => resolve(i); i.onerror = reject; i.src = fullCard.dataset.existingUrl;
                    });
                    full = mod.toCanvas(img);
                    full.getContext('2d').getImageData(0, 0, 1, 1);
                } catch (e) { full = null; }
            }
            if (!full) return;
            const head = mod.cropHead(full);
            const file = await mod.canvasToFile(head, 'vista-superior-' + Date.now());
            file.sisProcessed = true;
            thumbCard.sisSetFile(file, head);
        });
    }
    const form = document.querySelector('[data-flower-form]');

    if (form) {
        form.addEventListener('submit', event => {
            let firstInvalidCard = null;
            imageCards.forEach(controller => {
                if (!controller.isValid() && !firstInvalidCard) firstInvalidCard = controller;
            });

            if (pendingProcesses > 0) {
                event.preventDefault();
                return;
            }
            if (firstInvalidCard) {
                event.preventDefault();
                firstInvalidCard.card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                firstInvalidCard.dropZone.focus({ preventScroll: true });
            }
        });
    }

    const nameInput = document.getElementById('id_name');
    const priceInput = document.getElementById('id_price');
    const selectorName = document.querySelector('[data-selector-name]');
    const selectorPrice = document.querySelector('[data-selector-price]');

    if (nameInput && selectorName) {
        nameInput.addEventListener('input', () => {
            selectorName.textContent = nameInput.value.trim() || 'Nombre de la flor';
        });
    }

    if (priceInput && selectorPrice) {
        priceInput.addEventListener('input', () => {
            const value = parseFloat(priceInput.value.replace(',', '.')) || 0;
            selectorPrice.textContent = `$${value.toFixed(2)}`;
        });
    }
});

/* Vista previa de colores: pinta la flor completa con cada color del limpiapipas,
   con el mismo algoritmo que verá el cliente en el diseñador. */
document.addEventListener('DOMContentLoaded', () => {
    const section = document.querySelector('[data-color-preview]');
    const grid = section?.querySelector('[data-color-grid]');
    const full = document.querySelector('[data-image-card="image"] [data-preview-image]');
    const toggle = section?.querySelector('input[type="checkbox"]');
    if (!section || !grid || !full || !window.FlowerColor) return;

    let palette = [];
    try { palette = JSON.parse(document.getElementById('flowerColorsData').textContent); } catch (e) { /* sin paleta */ }
    const emptyMsg = grid.querySelector('[data-color-empty]');
    let renderId = 0;

    const tile = (src, name) => {
        const fig = document.createElement('figure');
        fig.className = 'flower-color-tile';
        const img = document.createElement('img');
        img.alt = `Flor en ${name.toLowerCase()}`;
        img.src = src;
        const cap = document.createElement('figcaption');
        cap.textContent = name;
        fig.append(img, cap);
        return fig;
    };

    // Recorta el espacio transparente para que se vean bien los pétalos
    const trim = src => new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
            const c = document.createElement('canvas');
            const s = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
            c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0, c.width, c.height);
            let d;
            try { d = ctx.getImageData(0, 0, c.width, c.height).data; } catch (e) { resolve(src); return; }
            let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
            for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
                if (d[(y * c.width + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            }
            if (x1 < 0) { resolve(src); return; }
            const out = document.createElement('canvas');
            out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
            out.getContext('2d').drawImage(c, -x0, -y0);
            resolve(out.toDataURL('image/png'));
        };
        img.onerror = () => resolve(src);
        img.src = src;
    });

    async function render() {
        const src = !full.hidden && full.getAttribute('src');
        if (!src) { grid.replaceChildren(emptyMsg); return; }
        const id = ++renderId;
        grid.setAttribute('aria-busy', 'true');
        const tiles = [tile(await trim(src), 'Original')];
        for (const c of palette) {
            try { tiles.push(tile(await trim(await FlowerColor.url(src, c.hex)), c.name)); }
            catch (e) { /* imagen sin permiso de lectura: se omite ese color */ }
            if (id !== renderId) return; // llegó otra foto mientras pintaba
        }
        grid.replaceChildren(...tiles);
        grid.removeAttribute('aria-busy');
    }

    const sync = () => section.classList.toggle('is-off', !!toggle && !toggle.checked);
    toggle?.addEventListener('change', sync);
    sync();

    new MutationObserver(render).observe(full, { attributes: true, attributeFilter: ['src', 'hidden'] });
    render();
});
