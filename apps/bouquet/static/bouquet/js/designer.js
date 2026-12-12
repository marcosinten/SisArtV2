// Bouquet designer. Dynamic catalog and account data are injected by designer.html.

if (typeof FLOWERS === 'undefined') {
    var FLOWERS = [];
}

if (typeof SIZE_PRESETS === 'undefined') {
    var SIZE_PRESETS = {
        grande: { l: 3, m: 3, s: 3, base: 0 },
        mediano: { l: 3, m: 2, s: 3, base: 0 },
        pequeno: { l: 1, m: 2, s: 2, base: 0 },
        personalizado: { l: 4, m: 4, s: 4, base: 0 }
    };
}

const ALL_SLOTS = {
    l: [
        { x: 45, y: 55, r: -5, s: 1 },
        { x: 55, y: 55, r: 5, s: 1 },
        { x: 48, y: 50, r: -2, s: 1.1 },
        { x: 52, y: 50, r: 2, s: 1.1 }
    ],
    m: [
        { x: 46, y: 62, r: -10, s: 1 },
        { x: 50, y: 58, r: 0, s: 1.05 },
        { x: 54, y: 62, r: 10, s: 1 },
        { x: 44, y: 60, r: 15, s: 0.95 }
    ],
    s: [
        { x: 47, y: 65, r: -8, s: 0.85 },
        { x: 50, y: 66, r: 0, s: 0.85 },
        { x: 53, y: 65, r: 8, s: 0.85 },
        { x: 44, y: 67, r: -12, s: 0.8 }
    ]
};

let CONFIG = {
    l: { n: 4, slots: ALL_SLOTS.l },
    m: { n: 3, slots: ALL_SLOTS.m.slice(0, 3) },
    s: { n: 3, slots: ALL_SLOTS.s.slice(0, 3) }
};

let selectedSizeKey = null;
let selectedWrapper = null;   // envoltura elegida (ver WRAPPERS en designer.html)
let pendingWrapperId = null;
let tier = 'l';
let total = 0;
let flowers = [];
let selected = null;
let drag = null;
let sx;
let sy;
let isFinal = false;
let isProcessing = false;
let finishActionVisible = false;
let states = new Map();
let wrapState = { x: 0, y: 0, s: 1 };
let dialDragging = false;
let currentPopoverFlower = null;
let currentPopoverCard = null;
let nextInstanceNumber = 1;
let mobileEditMode = 'move';
let editorEntrySource = null;
let pendingDeleteInstanceIds = new Set();
let desktopInspectorMode = 'summary';

const money = value => `$${Number(value || 0).toFixed(2)}`;

// Cambia un precio contando hasta el nuevo valor (≈350 ms). Sin animación si
// el usuario pidió reducir movimiento.
function tweenMoney(el, to) {
    if (!el) return;
    const target = Number(to || 0);
    const from = typeof el._sisValue === 'number' ? el._sisValue : target;
    el._sisValue = target;
    if (el._sisRaf) cancelAnimationFrame(el._sisRaf);
    if (from === target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.innerText = money(target);
        return;
    }
    const start = performance.now();
    const step = now => {
        const t = Math.min(1, (now - start) / 350);
        const eased = 1 - Math.pow(1 - t, 3);
        el.innerText = money(from + (target - from) * eased);
        if (t < 1) el._sisRaf = requestAnimationFrame(step);
    };
    el.classList.remove('price-bump');
    void el.offsetWidth;
    el.classList.add('price-bump');
    el._sisRaf = requestAnimationFrame(step);
}
const isMobileDesigner = () => window.matchMedia('(max-width: 768px)').matches;
const TIER_ORDER = ['l', 'm', 's'];
const TIER_NAMES = { l: 'grandes', m: 'medianas', s: 'pequeñas' };
const MOBILE_TIER_TOP_OFFSETS = { l: 0, m: -10, s: -20 };
let previousMobileDesignerState = isMobileDesigner();

function getMaxForTier(targetTier) {
    if (selectedSizeKey === 'personalizado') return 999;
    return SIZE_PRESETS[selectedSizeKey]
        ? SIZE_PRESETS[selectedSizeKey][targetTier]
        : CONFIG[targetTier].n;
}

function getDisplayBasePrice() {
    const preset = SIZE_PRESETS[selectedSizeKey];
    return preset ? Number(preset.base || 0) : 0;
}

function getWrapperPrice() {
    return selectedWrapper ? Number(selectedWrapper.price || 0) : 0;
}

function getDisplayTotal() {
    return getDisplayBasePrice() + getWrapperPrice() + total;
}

function getTierCounts() {
    const counts = { l: 0, m: 0, s: 0 };
    flowers.forEach(flower => { counts[flower.tier] += 1; });
    return counts;
}

function getCompositionValidation() {
    const counts = getTierCounts();
    const preset = SIZE_PRESETS[selectedSizeKey];
    if (!preset) return { valid: false, counts, missingTiers: ['l'] };

    if (selectedSizeKey === 'personalizado') {
        return {
            valid: counts.l >= 1 || counts.m >= 2 || counts.s >= 3,
            counts,
            missingTiers: []
        };
    }

    const missingTiers = TIER_ORDER.filter(targetTier => counts[targetTier] !== Number(preset[targetTier]));
    return { valid: missingTiers.length === 0, counts, missingTiers };
}

function getCompositionErrorMessage(validation = getCompositionValidation()) {
    if (selectedSizeKey === 'personalizado') {
        return 'El ramo personalizado necesita 1 flor grande, 2 medianas o 3 pequeñas.';
    }
    const preset = SIZE_PRESETS[selectedSizeKey];
    const details = validation.missingTiers.map(targetTier => {
        const missing = Math.max(0, Number(preset[targetTier]) - validation.counts[targetTier]);
        return `${TIER_NAMES[targetTier]}: faltan ${missing}`;
    });
    return `Completa la composición del tamaño seleccionado. ${details.join(', ')}.`;
}

const TIER_TITLES = { l: 'Coloca tus flores grandes', m: 'Ahora tus flores medianas', s: 'Termina con las pequeñas' };
const TIER_SHORT = { l: 'Flores grandes', m: 'Flores medianas', s: 'Flores pequeñas' };

function sizeLocked() {
    return designStarted && flowers.length > 0;
}

function selectSize(key) {
    if (!SIZE_PRESETS[key]) return;
    if (sizeLocked() && key !== selectedSizeKey) return;
    selectedSizeKey = key;
    let detail = '';
    document.querySelectorAll('#sizePicker .size-chip').forEach(chip => {
        const on = chip.dataset.size === key;
        chip.classList.toggle('selected', on);
        chip.setAttribute('aria-checked', String(on));
        if (on) detail = chip.dataset.detail || '';
    });
    const detailEl = document.getElementById('sizeDetail');
    if (detailEl && detail) detailEl.textContent = detail;
    window.DesignerGuide?.recipe(key);
    syncWrapConfirm();
}

function syncWrapConfirm() {
    const ready = Boolean(selectedSizeKey && SIZE_PRESETS[selectedSizeKey]);
    const btn = document.getElementById('wrapConfirmBtn');
    if (btn) {
        btn.classList.toggle('ready', ready);
        btn.setAttribute('aria-disabled', String(!ready));
    }
}

function syncSizeLock() {
    const locked = sizeLocked();
    document.querySelectorAll('#sizePicker .size-chip').forEach(chip => {
        chip.disabled = locked && chip.dataset.size !== selectedSizeKey;
    });
    const note = document.getElementById('sizeLocked');
    if (note) note.hidden = !locked;
}

function applySizeConfig() {
    const preset = SIZE_PRESETS[selectedSizeKey];
    if (!preset) return;
    CONFIG = {
        l: { n: preset.l, slots: ALL_SLOTS.l.slice(0, preset.l) },
        m: { n: preset.m, slots: ALL_SLOTS.m.slice(0, preset.m) },
        s: { n: preset.s, slots: ALL_SLOTS.s.slice(0, preset.s) }
    };
}

/* ── Envolturas ── */
const WRAPPER_LIST = (typeof WRAPPERS !== 'undefined' && Array.isArray(WRAPPERS)) ? WRAPPERS : [];

function wrapperImage(wrapper) {
    return (wrapper && wrapper.img) || (typeof CLASSIC_WRAP_SRC !== 'undefined' ? CLASSIC_WRAP_SRC : '');
}

const CAN_VIEW_TRANSITION = typeof document.startViewTransition === 'function'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Cambio de pantalla con View Transitions: el navegador interpola entre el
// estado anterior y el nuevo (y "vuela" los elementos con el mismo nombre).
function screenSwap(update) {
    if (!CAN_VIEW_TRANSITION) return false;
    const vt = document.startViewTransition(update);
    vt.finished.finally(() => {
        document.querySelectorAll('[data-vt]').forEach(el => { el.style.viewTransitionName = ''; el.removeAttribute('data-vt'); });
    });
    return true;
}

function setScreenNow(screen, visible) {
    if (!screen) return;
    screen.classList.toggle('hide', !visible);
    screen.hidden = !visible;
    screen.style.display = visible ? '' : 'none';
}

function hideScreen(screen, after) {
    if (!screen) { if (after) after(); return; }
    screen.classList.add('hide');
    window.setTimeout(() => {
        screen.style.display = 'none';
        screen.hidden = true;
        if (after) after();
    }, 450);
}

function showScreen(screen) {
    if (!screen) return;
    screen.hidden = false;
    screen.style.display = '';
    screen.classList.add('hide');
    requestAnimationFrame(() => requestAnimationFrame(() => screen.classList.remove('hide')));
    document.documentElement.classList.add('size-screen-open');
    document.body.classList.add('size-screen-open');
}

function renderWrapperChoices() {
    const grid = document.getElementById('wrapGrid');
    if (!grid) return;
    grid.replaceChildren();
    WRAPPER_LIST.forEach(wrapper => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'sz-card';
        card.id = `wr-${wrapper.id}`;
        card.setAttribute('role', 'radio');
        card.setAttribute('aria-checked', 'false');
        card.addEventListener('click', () => selectWrapperChoice(wrapper.id));

        const check = document.createElement('span');
        check.className = 'sz-check';
        check.setAttribute('aria-hidden', 'true');
        if (window.SisIcons) check.appendChild(window.SisIcons.make('check'));

        const visual = document.createElement('span');
        visual.className = 'sz-visual';
        visual.setAttribute('aria-hidden', 'true');
        const img = document.createElement('img');
        img.src = wrapperImage(wrapper);
        img.alt = '';
        img.loading = 'lazy';
        visual.appendChild(img);

        const name = document.createElement('span');
        name.className = 'sz-name';
        name.textContent = wrapper.name;
        const price = document.createElement('span');
        price.className = 'sz-price';
        price.textContent = Number(wrapper.price) > 0 ? `+ ${money(wrapper.price)}` : 'Sin costo';

        card.append(check, visual, name, price);
        grid.appendChild(card);
    });
    const current = selectedWrapper ? selectedWrapper.id : (WRAPPER_LIST[0] && WRAPPER_LIST[0].id);
    if (current != null) selectWrapperChoice(current);
}

function selectWrapperChoice(id) {
    pendingWrapperId = id;
    document.querySelectorAll('#wrapGrid .sz-card').forEach(card => {
        const on = card.id === `wr-${id}`;
        card.classList.toggle('selected', on);
        card.setAttribute('aria-checked', String(on));
    });
    syncWrapConfirm();
}

function applyWrapper(wrapper) {
    selectedWrapper = wrapper || null;
    const stage = document.getElementById('stage');
    const isPhoto = !!(wrapper && wrapper.img);
    const src = wrapperImage(wrapper);
    document.querySelectorAll('#wb .wrap-texture, #wf .wrap-texture').forEach(img => {
        if (src && img.getAttribute('src') !== src) img.src = src;
    });
    stage?.classList.toggle('has-photo-wrap', isPhoto);
    document.body.classList.toggle('photo-wrap', isPhoto);
    const front = document.getElementById('wf');
    if (front) {
        front.style.setProperty('--ft', `${wrapper ? wrapper.ft : 40}%`);
        front.style.setProperty('--fd', `${wrapper ? wrapper.fd : 68}%`);
    }
    // Las flores bajan/suben para salir de la boca de esta funda
    // (el lienzo de la envoltura mide el 92 % del alto del escenario)
    const flowersLayer = document.getElementById('flowers');
    if (flowersLayer) {
        const shift = wrapper && wrapper.shift ? Number(wrapper.shift) * 600 / 650 : 0;
        flowersLayer.style.transform = shift ? `translateY(${shift.toFixed(2)}%)` : '';
    }
    updateWrapperSummaries();
}

function updateWrapperSummaries() {
    document.querySelectorAll('[data-wrap-summary]').forEach(box => {
        box.hidden = !selectedWrapper;
        if (!selectedWrapper) return;
        const img = box.querySelector('img');
        if (img) img.src = wrapperImage(selectedWrapper);
        const name = box.querySelector('[data-wrap-name]');
        if (name) name.textContent = selectedWrapper.name;
        const price = box.querySelector('[data-wrap-price]');
        if (price) price.textContent = Number(selectedWrapper.price) > 0 ? money(selectedWrapper.price) : 'Sin costo';
    });
}

function confirmWrapper() {
    if (!selectedSizeKey || !SIZE_PRESETS[selectedSizeKey]) {
        const detail = document.getElementById('sizeDetail');
        if (detail) {
            detail.textContent = 'Elige el tamaño de tu ramo para continuar.';
            detail.classList.remove('is-alert');
            void detail.offsetWidth;
            detail.classList.add('is-alert');
        }
        document.getElementById('sizePicker')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
    }
    if (!sizeLocked()) applySizeConfig();
    const wrapper = WRAPPER_LIST.find(w => w.id === pendingWrapperId) || WRAPPER_LIST[0] || null;
    const firstTime = !designStarted;
    const wrapScreen = document.getElementById('wrapScreen');
    const finish = () => {
        document.documentElement.classList.remove('size-screen-open');
        document.body.classList.remove('size-screen-open');
    };
    const cardImg = document.querySelector(`#wr-${pendingWrapperId} .sz-visual img`);
    const stageWrap = document.getElementById('wb');
    if (CAN_VIEW_TRANSITION && cardImg && stageWrap) {
        cardImg.style.viewTransitionName = 'sis-wrap';
        cardImg.setAttribute('data-vt', '');
        screenSwap(() => {
            cardImg.style.viewTransitionName = '';
            stageWrap.style.viewTransitionName = 'sis-wrap';
            stageWrap.setAttribute('data-vt', '');
            applyWrapper(wrapper);
            setScreenNow(wrapScreen, false);
            finish();
            if (firstTime) startDesigning(); else updateUI();
        });
        return;
    }
    applyWrapper(wrapper);
    hideScreen(wrapScreen, finish);
    if (firstTime) startDesigning(); else updateUI();
}

// El tamaño ahora se elige en la misma pantalla que la envoltura
function backToSize() { openWrapperScreen(); }

function openWrapperScreen() {
    if (isFinal) return;
    renderWrapperChoices();
    syncSizeLock();
    const wrapScreen = document.getElementById('wrapScreen');
    document.documentElement.classList.add('size-screen-open');
    document.body.classList.add('size-screen-open');
    if (screenSwap(() => setScreenNow(wrapScreen, true))) return;
    showScreen(wrapScreen);
}

let designStarted = false;
function startDesigning() {
    designStarted = true;
    renderCatalog();
    setDesktopInspectorNotice('');
    updateUI();
}

function confirmSize() { confirmWrapper(); }

function getSmartWrapBounds() {
    const stage = document.getElementById('stage');
    if (!stage) return { minS: 0.8, maxS: 1.2, centerOffsetX: 0 };

    const stageWidth = stage.offsetWidth;
    const wrapBaseWidth = 460;
    if (flowers.length === 0) return { minS: 0.8, maxS: 1.1, centerOffsetX: 0 };

    const stageRect = stage.getBoundingClientRect();
    let minLeft = Infinity;
    let maxRight = -Infinity;
    let centers = 0;

    flowers.forEach(flower => {
        const rect = flower.el.getBoundingClientRect();
        minLeft = Math.min(minLeft, rect.left - stageRect.left);
        maxRight = Math.max(maxRight, rect.right - stageRect.left);
        centers += (rect.left + rect.right) / 2 - stageRect.left;
    });

    const spread = maxRight - minLeft;
    return {
        minS: Math.max(0.78, Math.min(1.05, (spread + 100) / wrapBaseWidth)),
        maxS: Math.min(1.3, stageWidth / wrapBaseWidth * 1.15),
        centerOffsetX: ((centers / flowers.length) - (stageWidth / 2)) * 0.45
    };
}

function applySmartWrap(autoCenter = true) {
    if (isMobileDesigner()) {
        wrapState.s = 1;
        wrapState.x = 0;
        wrapState.y = 0;

        const slider = document.getElementById('wScale');
        if (slider) slider.value = wrapState.s;
        const value = document.getElementById('wScaleValText');
        if (value) value.innerText = '1.0x';
        document.querySelectorAll('.wrap-part').forEach(part => {
            part.style.setProperty('--tw', '1');
            part.style.setProperty('--tx', '0px');
            part.style.setProperty('--ty', '0px');
        });
        return;
    }

    const { minS, maxS, centerOffsetX } = getSmartWrapBounds();
    const slider = document.getElementById('wScale');
    wrapState.s = Math.max(minS, Math.min(maxS, wrapState.s));

    if (slider) {
        slider.min = minS.toFixed(2);
        slider.max = maxS.toFixed(2);
        slider.value = wrapState.s;
    }

    const value = document.getElementById('wScaleValText');
    if (value) value.innerText = `${wrapState.s.toFixed(1)}x`;
    document.querySelectorAll('.wrap-part').forEach(part => part.style.setProperty('--tw', wrapState.s));

    if (autoCenter && flowers.length > 0 && Math.abs(wrapState.x) < 40) {
        wrapState.x = centerOffsetX;
        document.querySelectorAll('.wrap-part').forEach(part => {
            part.style.setProperty('--tx', `${wrapState.x}px`);
            part.style.setProperty('--ty', `${wrapState.y}px`);
        });
    }
}

function setImageFallback(image, fallback) {
    image.onerror = function handleImageError() {
        if (!this.dataset.tried) {
            this.dataset.tried = 'true';
            this.src = this.src.replace('.webp', '.png');
            return;
        }
        this.src = fallback;
        this.onerror = null;
    };
}

function renderCatalog() {
    const list = document.getElementById('flist');
    if (!list) return;

    const title = document.getElementById('catTitle');
    if (title) title.innerText = TIER_TITLES[tier];

    const fullCount = flowers.filter(flower => flower.tier === tier).length;
    const isFull = fullCount >= getMaxForTier(tier);

    if (list.dataset.renderedTier !== tier) {
        list.replaceChildren();
        list.dataset.renderedTier = tier;

        FLOWERS.filter(flower => flower.type === tier).forEach(flower => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = `fcard${isFull ? ' locked' : ''}`;
            card.setAttribute('aria-label', `Añadir ${flower.name}, ${money(flower.p)}`);

            const image = document.createElement('img');
            image.src = flower.thumb;
            image.className = 'fcard-img';
            image.alt = flower.name;
            setImageFallback(image, 'https://placehold.co/100x100?text=Error');

            const details = document.createElement('div');
            const name = document.createElement('div');
            name.className = 'fname';
            name.textContent = flower.name;
            details.appendChild(name);

            const price = document.createElement('div');
            price.className = 'fprice';
            price.textContent = money(flower.p);

            card.append(image, details, price);
            card.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                if (flowers.filter(item => item.tier === tier).length < getMaxForTier(tier)) add(flower);
                else window.DesignerGuide?.toast(window.DesignerGuide.limitMessage());
            });
            list.appendChild(card);
        });
    } else {
        list.querySelectorAll('.fcard').forEach(card => card.classList.toggle('locked', isFull));
    }
}

function createInstanceBadge(instanceNumber) {
    const badge = document.createElement('div');
    badge.className = 'pfl-num-badge';
    badge.textContent = instanceNumber;
    badge.setAttribute('aria-hidden', 'true');
    return badge;
}

function add(flowerData, opts = {}) {
    const count = flowers.filter(flower => flower.tier === tier).length;
    if (count >= getMaxForTier(tier)) return null;

    let slot = CONFIG[tier].slots[count];
    if (!slot) {
        slot = {
            x: 50 + (Math.random() * 10 - 5),
            y: tier === 'l' ? 53 : tier === 'm' ? 60 : 66,
            r: Math.random() * 20 - 10,
            s: tier === 'l' ? 1.1 : tier === 'm' ? 0.85 : 0.55
        };
    }

    const flowersArea = document.getElementById('flowers');
    if (!flowersArea) return null;

    const instanceNumber = nextInstanceNumber++;
    const instanceId = `flower-${instanceNumber}`;
    const tierSize = tier === 'l'
        ? { width: '200px', scale: 1.1 }
        : tier === 'm'
            ? { width: '200px', scale: 0.85 }
            : { width: '200px', scale: 0.55 };

    const container = document.createElement('div');
    container.className = 'pfl-container';
    container.dataset.instanceId = instanceId;
    container.dataset.tier = tier;
    // Separación horizontal mayor: con fotos reales las cabezas se amontonaban
    container.style.left = `${(50 + (slot.x - 50) * 2.1).toFixed(2)}%`;
    // La altura se calcula con la boca real de la funda: así la cabeza de la
    // flor asoma por encima en escritorio, en móvil y con cualquier envoltura.
    const mobileTopOffset = 0;
    const finalScale = selectedSizeKey === 'personalizado' ? slot.s : tierSize.scale;
    container.style.top = `${flowerTopPercent(tier, slot, finalScale).toFixed(2)}%`;
    container.style.width = tierSize.width;
    container.style.height = tierSize.width;

    const ring = document.createElement('div');
    ring.className = 'rotation-ring';
    ring.innerHTML = '<div class="rotation-handle"><svg viewBox="0 0 12 12"><path d="M6 1.5 A4.5 4.5 0 0 1 10.5 6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></div>';

    const angleBadge = document.createElement('div');
    angleBadge.className = 'angle-badge';
    angleBadge.innerText = '0°';

    const touchRing = document.createElement('div');
    touchRing.className = 'mob-touch-ring';

    const image = document.createElement('img');
    image.src = flowerData.img;
    image.className = 'pfl';
    image.alt = flowerData.name;
    image.decoding = 'async';
    image.draggable = false;
    setImageFallback(image, 'https://placehold.co/400x600?text=Error');

    container.append(ring, angleBadge, touchRing, createInstanceBadge(instanceNumber), image);
    flowersArea.appendChild(container);

    const state = {
        instanceId,
        instanceNumber,
        el: container,
        tier,
        visualTopOffset: mobileTopOffset,
        data: flowerData,
        x: 0,
        y: 0,
        s: selectedSizeKey === 'personalizado' ? slot.s : tierSize.scale,
        r: 0,
        baseR: slot.r
    };

    flowers.push(state);
    states.set(container, state);
    total += Number(flowerData.p);
    if (!isMobileDesigner()) setDesktopInspectorNotice('');

    // La animación termina exactamente en la escala y el giro finales de la flor
    // (antes usaba slot.s y al acabar saltaba a state.s).
    const reduceMotion = opts.instant || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    container.style.setProperty('--s', state.s);
    container.style.setProperty('--r', `${state.baseR + state.r}deg`);
    transform(state);
    if (!reduceMotion) container.style.animation = 'sisFlowerIn .56s cubic-bezier(.3, 1.18, .6, 1) both';

    window.setTimeout(() => {
        if (!states.has(container)) return;
        container.style.animation = 'none';
        transform(state);
        if (!isMobileDesigner() && !opts.instant) select(container);
        applySmartWrap(!opts.instant);
    }, reduceMotion ? 0 : 580);

    updateUI();
    return state;
}

// Centro de los huecos originales de cada capa (para conservar su variación)
const TIER_BASE_Y = { l: 52.5, m: 60.5, s: 65.75 };
// Cuánto asoma la cabeza de la flor por encima de la boca de la funda
// (fracción del alto de la funda): grandes al fondo y más altas, pequeñas delante.
const TIER_HEAD_LIFT = { l: 0.17, m: 0.10, s: 0.04 };
// En las fotos reales la cabeza ocupa la parte alta y el resto es tallo
const FLOWER_HEAD_AT = 0.22;

function flowerTopPercent(targetTier, slot, scale) {
    const layer = document.getElementById('flowers');
    const front = document.getElementById('wf');
    if (!layer || !front) return slot.y;
    const lr = layer.getBoundingClientRect();
    const wr = front.getBoundingClientRect();
    if (!lr.height || !wr.height) return slot.y;
    const ft = parseFloat(getComputedStyle(front).getPropertyValue('--ft')) || 40;
    const mouth = wr.top + wr.height * ft / 100 - lr.top;
    const head = mouth - wr.height * TIER_HEAD_LIFT[targetTier];
    const center = head + 200 * scale * (0.5 - FLOWER_HEAD_AT);
    const pct = center / lr.height * 100 + (slot.y - TIER_BASE_Y[targetTier]) * 0.6;
    return Math.max(8, Math.min(85, pct));
}

function getLogicalLimits(targetTier) {
    const baseLimits = {
        l: { min: 1, max: 1.6 },
        m: { min: 0.75, max: 0.95 },
        s: { min: 0.45, max: 0.7 }
    };
    let minS = baseLimits[targetTier].min;
    let maxS = baseLimits[targetTier].max;
    const scales = { l: [], m: [], s: [] };
    flowers.forEach(flower => scales[flower.tier].push(flower.s));
    const maxOf = values => values.length ? Math.max(...values) : null;
    const minOf = values => values.length ? Math.min(...values) : null;

    if (targetTier === 'l') {
        const maxMedium = maxOf(scales.m);
        if (maxMedium !== null) minS = Math.max(minS, maxMedium + 0.05);
    } else if (targetTier === 'm') {
        const minLarge = minOf(scales.l);
        const maxSmall = maxOf(scales.s);
        if (minLarge !== null) maxS = Math.min(maxS, minLarge - 0.05);
        if (maxSmall !== null) minS = Math.max(minS, maxSmall + 0.05);
    } else {
        const minMedium = minOf(scales.m);
        if (minMedium !== null) maxS = Math.min(maxS, minMedium - 0.05);
    }

    if (minS >= maxS - 0.05) minS = Math.max(baseLimits[targetTier].min, maxS - 0.1);
    return { minS: Number(minS.toFixed(2)), maxS: Number(maxS.toFixed(2)) };
}

function getLogicalFlowerTop(state, stageHeight) {
    const visualOffset = stageHeight * Number(state.visualTopOffset || 0) / 100;
    return state.el.offsetTop + state.y - visualOffset;
}

function respectsLowerLayerBoundary(currentTop, nextTop, boundary) {
    if (boundary === null) return true;
    if (currentTop < boundary) return nextTop > currentTop;
    return nextTop >= boundary;
}

function respectsUpperLayerBoundary(currentTop, nextTop, boundary) {
    if (boundary === null) return true;
    if (currentTop > boundary) return nextTop < currentTop;
    return nextTop <= boundary;
}

function checkPositionConstraints(state, deltaY) {
    const stage = document.getElementById('stage');
    if (!stage) return true;
    const currentTop = getLogicalFlowerTop(state, stage.clientHeight);
    const nextTop = currentTop + deltaY;
    const tops = { l: [], m: [], s: [] };
    flowers.forEach(flower => {
        if (flower.el !== state.el) tops[flower.tier].push(getLogicalFlowerTop(flower, stage.clientHeight));
    });
    const minOf = values => values.length ? Math.min(...values) : null;
    const maxOf = values => values.length ? Math.max(...values) : null;

    if (state.tier === 'l') {
        const minMedium = minOf(tops.m);
        return respectsUpperLayerBoundary(currentTop, nextTop, minMedium === null ? null : minMedium - 15);
    } else if (state.tier === 'm') {
        const maxLarge = maxOf(tops.l);
        const minSmall = minOf(tops.s);
        const lowerBoundary = maxLarge === null ? null : maxLarge + 15;
        const upperBoundary = minSmall === null ? null : minSmall - 15;
        return respectsLowerLayerBoundary(currentTop, nextTop, lowerBoundary)
            && respectsUpperLayerBoundary(currentTop, nextTop, upperBoundary);
    } else {
        const maxMedium = maxOf(tops.m);
        return respectsLowerLayerBoundary(currentTop, nextTop, maxMedium === null ? null : maxMedium + 15);
    }
}

function transform(state) {
    const limits = getLogicalLimits(state.tier);
    state.s = Math.max(limits.minS, Math.min(limits.maxS, state.s));
    state.el.style.transform = `translate(-50%,-50%) translate(${state.x}px, ${state.y}px) scale(${state.s}) rotate(${state.baseR + state.r}deg)`;
    state.el.style.setProperty('--ring-rot', `${state.r}deg`);
    const badge = state.el.querySelector('.angle-badge');
    if (badge) badge.innerText = `${Math.round(state.r)}°`;
}

function syncScaleUI(state) {
    const limits = getLogicalLimits(state.tier);
    const desktopScale = document.getElementById('fScale');
    const mobileScale = document.getElementById('mobScale');
    [desktopScale, mobileScale].forEach(input => {
        if (!input) return;
        input.min = limits.minS;
        input.max = limits.maxS;
        input.value = state.s;
    });
    const desktopValue = document.getElementById('scaleValText');
    const mobileValue = document.getElementById('mobScaleValText');
    if (desktopValue) desktopValue.innerText = `${state.s.toFixed(1)}x`;
    if (mobileValue) mobileValue.innerText = `${state.s.toFixed(2)}x`;
}

function syncSelectedControls(state) {
    syncScaleUI(state);
    const rotation = document.getElementById('fRot');
    if (rotation) rotation.value = state.r;
    updateRotationUI(state.r);
}

function select(container, showControls = true) {
    if (!container) return;
    if (selected) selected.classList.remove('selected');
    selected = container;
    selected.classList.add('selected');

    const flowerEdit = document.getElementById('fEdit');
    const wrapEdit = document.getElementById('wEdit');
    const controls = document.getElementById('controls');

    if (container.classList.contains('wrap-part')) {
        if (isMobileDesigner()) {
            selected.classList.remove('selected');
            selected = null;
            return;
        }
        if (wrapEdit) wrapEdit.style.display = 'block';
        if (flowerEdit) flowerEdit.style.display = 'none';
        const title = document.getElementById('adjTitle');
        if (title) title.innerText = 'Envoltorio';
        applySmartWrap(false);
    } else {
        const state = states.get(container);
        if (!state) return;
        if (isMobileDesigner() && showControls) {
            editorEntrySource = 'canvas';
            closeMobileOverlays('editor');
        }
        if (flowerEdit) flowerEdit.style.display = 'block';
        if (wrapEdit) wrapEdit.style.display = 'none';
        const title = document.getElementById('adjTitle');
        if (title) {
            title.innerText = isMobileDesigner()
                ? `Flor ${state.instanceNumber} - ${state.data.name}`
                : `Flor: ${state.data.name}`;
        }
        syncSelectedControls(state);
        renderColorSwatches(state);
        if (isMobileDesigner()) setMobileEditMode(mobileEditMode);
    }

    controls?.classList.toggle('show', showControls);
    if (!isMobileDesigner()) {
        setDesktopInspectorMode('edit');
        document.getElementById('desktopInspector')?.classList.add('has-selection');
        renderDesktopEditList();
    }
    setStageNumberVisibility();
}

function deselectAll() {
    if (selected) selected.classList.remove('selected');
    selected = null;
    editorEntrySource = null;
    document.getElementById('controls')?.classList.remove('show');
    if (!isMobileDesigner()) {
        document.getElementById('desktopInspector')?.classList.remove('has-selection');
        renderDesktopEditList();
    }
    setStageNumberVisibility();
}

function toggleMinimize() {
    document.getElementById('controls')?.classList.toggle('minimized');
}

function applyAngle(state, angle, snap = true) {
    let nextAngle = Math.max(-180, Math.min(180, angle));
    const snaps = [0, 45, 90, 135, 180, -45, -90, -135, -180];
    if (snap) {
        for (const snapAngle of snaps) {
            if (Math.abs(nextAngle - snapAngle) < 8) {
                nextAngle = snapAngle;
                break;
            }
        }
    }
    state.r = nextAngle;
    transform(state);
    updateRotationUI(nextAngle);
}

function updateRotationUI(angle) {
    const dial = document.getElementById('dial');
    const slider = document.getElementById('fRot');
    const value = document.getElementById('rotValText');
    if (dial) dial.style.transform = `rotate(${angle}deg)`;
    if (slider) slider.value = angle;
    if (value) value.innerText = `${Math.round(angle)}°`;
    updateArc(angle);
    updateMobileRotationDial(angle);
}

function updateArc(angle) {
    const fill = document.getElementById('arcFill');
    const needle = document.getElementById('arcNeedle');
    if (!fill || !needle) return;
    const clamped = Math.max(-90, Math.min(90, angle));
    const radians = (clamped - 90) * Math.PI / 180;
    const x = 70 * Math.cos(radians);
    const y = 70 + 70 * Math.sin(radians);
    if (Math.abs(clamped) > 1) {
        fill.setAttribute('d', `M 0 0 A 70 70 0 0 ${clamped > 0 ? 1 : 0} ${x} ${y}`);
        needle.setAttribute('x2', x);
        needle.setAttribute('y2', y);
        needle.setAttribute('opacity', '0.8');
    } else {
        fill.setAttribute('d', '');
        needle.setAttribute('opacity', '0');
    }
}

function updateMobileRotationDial(angle) {
    const dial = document.getElementById('mobRotationDial');
    const knob = document.getElementById('mobRotationKnob');
    const progress = document.getElementById('mobDialProgress');
    const value = document.getElementById('mobRotationValue');
    if (!dial || !knob || !progress || !value) return;

    const normalized = (Math.max(-180, Math.min(180, angle)) + 180) / 360;
    const theta = -Math.PI + normalized * Math.PI;
    const x = 140 + 120 * Math.cos(theta);
    const y = 130 + 120 * Math.sin(theta);
    knob.style.left = `${x / 280 * 100}%`;
    knob.style.top = `${y / 145 * 100}%`;
    progress.setAttribute('d', normalized <= 0.001
        ? 'M20 130'
        : `M20 130 A120 120 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`);
    value.value = `${Math.round(angle)}°`;
    value.textContent = `${Math.round(angle)}°`;
    dial.setAttribute('aria-valuenow', String(Math.round(angle)));
}

function stepRot(delta) {
    if (!selected || !states.has(selected)) return;
    const state = states.get(selected);
    applyAngle(state, state.r + delta, false);
}

function applyQuickRot(delta) {
    stepRot(delta);
}

function setSelectedScale(value) {
    if (!selected || !states.has(selected)) return;
    const state = states.get(selected);
    const limits = getLogicalLimits(state.tier);
    state.s = Math.max(limits.minS, Math.min(limits.maxS, value));
    transform(state);
    syncScaleUI(state);
}

function stepScale(delta) {
    if (!selected || !states.has(selected)) return;
    setSelectedScale(states.get(selected).s + delta);
}

function moveFlowerBy(state, deltaX, deltaY) {
    const stage = document.getElementById('stage');
    if (!stage) return false;
    const minCenterMargin = 30;
    const nextX = Math.max(
        minCenterMargin - state.el.offsetLeft,
        Math.min(stage.clientWidth - minCenterMargin - state.el.offsetLeft, state.x + deltaX)
    );
    const nextY = Math.max(
        minCenterMargin - state.el.offsetTop,
        Math.min(stage.clientHeight - minCenterMargin - state.el.offsetTop, state.y + deltaY)
    );
    const appliedDeltaY = nextY - state.y;
    state.x = nextX;
    if (checkPositionConstraints(state, appliedDeltaY)) state.y = nextY;
    transform(state);
    return true;
}

function moveSelectedBy(deltaX, deltaY) {
    if (!selected || !states.has(selected)) return;
    moveFlowerBy(states.get(selected), deltaX, deltaY);
}

function resetSelected() {
    if (!selected || !states.has(selected)) return;
    const state = states.get(selected);
    state.x = 0;
    state.y = 0;
    state.s = 1;
    state.r = 0;
    transform(state);
    syncSelectedControls(state);
}

function setWrapColor(color, element) {
    document.querySelectorAll('.wrap-part').forEach(part => part.style.setProperty('--wc', color));
    document.querySelectorAll('.color-swatch').forEach(swatch => swatch.classList.remove('active'));
    element?.classList.add('active');
}

function removeFlowerInstances(instanceIds, showToast = false) {
    const ids = new Set(instanceIds);
    const removed = flowers.filter(flower => ids.has(flower.instanceId));
    if (!removed.length) return [];

    if (selected && removed.some(flower => flower.el === selected)) {
        selected.classList.remove('selected');
        selected = null;
        document.getElementById('controls')?.classList.remove('show');
    }

    removed.forEach(flower => {
        states.delete(flower.el);
        flower.el.remove();
        pendingDeleteInstanceIds.delete(flower.instanceId);
    });
    flowers = flowers.filter(flower => !ids.has(flower.instanceId));
    total = flowers.reduce((subtotal, flower) => subtotal + Number(flower.data.p), 0);
    editorEntrySource = null;
    if (!getCompositionValidation().valid) finishActionVisible = false;
    updateUI();
    applySmartWrap(true);
    if (showToast) showMobToast(removed.length === 1 ? `${removed[0].data.name} eliminada` : `${removed.length} flores eliminadas`);
    return removed;
}

function removeFlowerInstance(state, showToast = false) {
    if (!state || !states.has(state.el)) return [];
    return removeFlowerInstances([state.instanceId], showToast);
}

function removeSelected() {
    if (!selected || !states.has(selected)) return;
    const state = states.get(selected);
    const removed = removeFlowerInstance(state);
    if (!isMobileDesigner() && removed.length) {
        handleDesktopCompositionAfterDeletion([state.tier], removed.length);
    }
}

function clearBouquet() {
    if (flowers.length === 0) return;
    const modal = document.getElementById('clearModal');
    if (modal) modal.style.display = 'flex';
}

function hideClearModal() {
    const modal = document.getElementById('clearModal');
    if (modal) modal.style.display = 'none';
}

function confirmClearBouquet() {
    hideClearModal();
    flowers = [];
    states.clear();
    total = 0;
    selected = null;
    nextInstanceNumber = 1;
    finishActionVisible = false;
    editorEntrySource = null;
    pendingDeleteInstanceIds.clear();
    document.getElementById('flowers')?.replaceChildren();
    closeMobileOverlays();
    switchStep('l');
    updateUI();
    applySmartWrap(true);
    if (isMobileDesigner()) {
        window.setTimeout(() => {
            closeMobileOverlays('catalog');
            renderMobFlowerBar();
            document.getElementById('mobFlowerDrawer')?.classList.add('open');
            document.getElementById('mobFabFlower')?.classList.add('active');
            showMobToast('Ramo vacío. Comienza nuevamente por las flores grandes');
        }, 0);
    } else {
        setDesktopInspectorMode('summary');
        setDesktopInspectorNotice('');
    }
}

function groupFlowers() {
    const groups = new Map();
    flowers.forEach(flower => {
        const key = String(flower.data.id);
        if (!groups.has(key)) {
            groups.set(key, {
                name: flower.data.name,
                count: 0,
                price: Number(flower.data.p),
                thumb: flower.data.thumb
            });
        }
        groups.get(key).count += 1;
    });
    return [...groups.values()];
}

function setDesktopInspectorNotice(message) {
    const notice = document.getElementById('desktopInspectorNotice');
    if (!notice) return;
    notice.textContent = message || '';
    notice.classList.toggle('show', Boolean(message));
}

function syncDesktopInspectorTabs() {
    const definitions = {
        summary: 'desktopSummaryTab',
        edit: 'desktopEditTab',
        delete: 'desktopDeleteTab'
    };
    Object.entries(definitions).forEach(([mode, id]) => {
        const tab = document.getElementById(id);
        const active = mode === desktopInspectorMode;
        tab?.classList.toggle('active', active);
        tab?.setAttribute('aria-selected', String(active));
    });
}

function setDesktopInspectorMode(mode) {
    if (isMobileDesigner() || !['summary', 'edit', 'delete'].includes(mode)) return;
    if (mode !== 'summary' && !flowers.length) mode = 'summary';

    const shell = document.getElementById('desktopInspector');
    const controls = document.getElementById('controls');
    const previousMode = desktopInspectorMode;
    desktopInspectorMode = mode;
    if (shell) shell.dataset.mode = mode;

    if (mode !== 'edit') {
        selected?.classList.remove('selected');
        selected = null;
        editorEntrySource = null;
        controls?.classList.remove('show');
        shell?.classList.remove('has-selection');
    } else {
        const hasSelection = Boolean(selected && (states.has(selected) || selected.classList.contains('wrap-part')));
        shell?.classList.toggle('has-selection', hasSelection);
        controls?.classList.toggle('show', hasSelection);
    }

    if (mode !== 'delete') {
        pendingDeleteInstanceIds.clear();
        syncPendingDeleteFlowerHighlights();
    } else {
        if (previousMode !== 'delete') pendingDeleteInstanceIds.clear();
        syncPendingDeleteFlowerHighlights();
        renderDesktopDeleteList();
    }

    document.getElementById('stage')?.classList.toggle('delete-mode', mode === 'delete');
    renderDesktopEditList();
    updateDesktopDeleteSelectionUI();
    syncDesktopInspectorTabs();
}

function createDesktopInstanceCopy(flower) {
    const copy = document.createElement('span');
    copy.className = 'desktop-instance-copy';
    const name = document.createElement('strong');
    name.textContent = flower.data.name;
    const tierLabel = document.createElement('span');
    tierLabel.textContent = `Flor ${flower.instanceNumber} · ${TIER_NAMES[flower.tier]}`;
    copy.append(name, tierLabel);
    return copy;
}

function renderDesktopEditList() {
    const list = document.getElementById('desktopEditList');
    const count = document.getElementById('desktopEditCount');
    if (count) count.textContent = String(flowers.length);
    if (!list) return;
    list.replaceChildren();

    flowers.forEach(flower => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `desktop-instance-item${selected === flower.el ? ' selected' : ''}`;
        button.setAttribute('aria-label', `Editar flor ${flower.instanceNumber}: ${flower.data.name}`);

        const image = document.createElement('img');
        image.src = flower.data.thumb;
        image.alt = '';
        setImageFallback(image, 'https://placehold.co/100x100?text=Error');
        const number = document.createElement('span');
        number.className = 'desktop-instance-number';
        number.textContent = `#${flower.instanceNumber}`;
        button.append(image, createDesktopInstanceCopy(flower), number);
        button.addEventListener('click', event => {
            event.stopPropagation();
            select(flower.el);
        });
        list.appendChild(button);
    });
}

function renderDesktopDeleteList() {
    const list = document.getElementById('desktopDeleteList');
    if (!list) return;
    const previousScroll = list.scrollTop;
    list.replaceChildren();

    if (!flowers.length) {
        const empty = document.createElement('div');
        empty.className = 'desktop-delete-empty';
        empty.textContent = 'No hay flores para eliminar.';
        list.appendChild(empty);
        updateDesktopDeleteSelectionUI();
        return;
    }

    flowers.forEach(flower => {
        const marked = pendingDeleteInstanceIds.has(flower.instanceId);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `desktop-delete-item${marked ? ' selected' : ''}`;
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', String(marked));
        button.setAttribute('aria-label', `${marked ? 'Quitar' : 'Seleccionar'} flor ${flower.instanceNumber}: ${flower.data.name}`);

        const image = document.createElement('img');
        image.src = flower.data.thumb;
        image.alt = '';
        setImageFallback(image, 'https://placehold.co/100x100?text=Error');
        const check = document.createElement('span');
        check.className = 'desktop-delete-check';
        check.textContent = '✓';
        button.append(image, createDesktopInstanceCopy(flower), check);
        button.addEventListener('click', () => {
            if (pendingDeleteInstanceIds.has(flower.instanceId)) pendingDeleteInstanceIds.delete(flower.instanceId);
            else pendingDeleteInstanceIds.add(flower.instanceId);
            syncPendingDeleteFlowerHighlights();
            renderDesktopDeleteList();
        });
        list.appendChild(button);
    });

    updateDesktopDeleteSelectionUI();
    window.requestAnimationFrame(() => { list.scrollTop = previousScroll; });
}

function updateDesktopDeleteSelectionUI() {
    const count = pendingDeleteInstanceIds.size;
    const label = document.getElementById('desktopDeleteSelectionLabel');
    const button = document.getElementById('desktopDeleteConfirmBtn');
    if (label) {
        label.textContent = count
            ? `${count} ${count === 1 ? 'flor seleccionada' : 'flores seleccionadas'}`
            : 'Selecciona una o más flores';
    }
    if (button) {
        button.disabled = count === 0;
        button.textContent = `Eliminar (${count})`;
    }
}

function getPostDeletionTarget(validation, removedTiers) {
    if (validation.valid) return null;
    if (selectedSizeKey === 'personalizado') return removedTiers[0] || 'l';
    return validation.missingTiers[0] || removedTiers[0] || 'l';
}

function handleDesktopCompositionAfterDeletion(removedTiers, removedCount) {
    const validation = getCompositionValidation();
    const targetTier = getPostDeletionTarget(validation, removedTiers);
    if (targetTier) {
        switchStep(targetTier);
        const preset = SIZE_PRESETS[selectedSizeKey];
        const message = selectedSizeKey === 'personalizado'
            ? 'El ramo ya no cumple el mínimo personalizado. Completa nuevamente la composición.'
            : `La composición quedó incompleta: faltan ${Math.max(0, Number(preset[targetTier]) - validation.counts[targetTier])} flores ${TIER_NAMES[targetTier]}.`;
        setDesktopInspectorNotice(message);
        return;
    }

    setDesktopInspectorMode('summary');
    setDesktopInspectorNotice(removedCount === 1 ? 'Flor eliminada correctamente.' : `${removedCount} flores eliminadas correctamente.`);
}

function confirmDesktopFlowersDeletion() {
    if (isMobileDesigner() || !pendingDeleteInstanceIds.size) return;
    const ids = [...pendingDeleteInstanceIds];
    const removedTiers = TIER_ORDER.filter(targetTier => flowers.some(flower => ids.includes(flower.instanceId) && flower.tier === targetTier));
    const removed = removeFlowerInstances(ids);
    pendingDeleteInstanceIds.clear();
    syncPendingDeleteFlowerHighlights();
    if (removed.length) handleDesktopCompositionAfterDeletion(removedTiers, removed.length);
}

function renderDesktopSummary() {
    tweenMoney(document.getElementById('pval'), getDisplayTotal());
    const basePrice = document.getElementById('desktopBasePrice');
    if (basePrice) basePrice.innerText = money(getDisplayBasePrice());
    const summary = document.getElementById('sum');
    if (!summary) return;
    summary.replaceChildren();

    const groups = groupFlowers();
    if (!groups.length) {
        const empty = document.createElement('div');
        empty.className = 'desktop-summary-empty';
        empty.textContent = 'Aún no has añadido flores a tu ramo.';
        summary.appendChild(empty);
        return;
    }

    groups.forEach(group => {
        const row = document.createElement('div');
        row.className = 'ri';
        const image = document.createElement('img');
        image.src = group.thumb;
        image.alt = group.name;
        setImageFallback(image, 'https://placehold.co/100x100?text=Error');
        const text = document.createElement('span');
        text.textContent = group.count > 1 ? `${group.name}: ${group.count}` : group.name;
        row.append(image, text);
        summary.appendChild(row);
    });
}

function updateDesktopInspector() {
    if (isMobileDesigner()) return;
    const shell = document.getElementById('desktopInspector');
    if (!shell) return;
    if (!flowers.length && desktopInspectorMode !== 'summary') setDesktopInspectorMode('summary');

    const count = flowers.filter(flower => flower.tier === tier).length;
    const maximum = getMaxForTier(tier);
    const custom = selectedSizeKey === 'personalizado';
    const complete = canProceedFromCurrentTier();
    const labels = {
        l: ['Fondo', 'Grandes'],
        m: ['Cuerpo', 'Medianas'],
        s: ['Frente', 'Pequeñas']
    };
    const layerName = document.getElementById('desktopLayerName');
    const layerProgress = document.getElementById('desktopLayerProgress');
    if (layerName) layerName.textContent = TIER_TITLES[tier];
    if (layerProgress) {
        layerProgress.textContent = custom ? `${count} · libre` : `${count} / ${maximum}`;
        layerProgress.classList.toggle('complete', complete);
    }

    const editTab = document.getElementById('desktopEditTab');
    const deleteTab = document.getElementById('desktopDeleteTab');
    if (editTab) editTab.disabled = flowers.length === 0;
    if (deleteTab) deleteTab.disabled = flowers.length === 0;
    shell.classList.toggle('has-selection', Boolean(selected && (states.has(selected) || selected.classList.contains('wrap-part'))));
    shell.dataset.mode = desktopInspectorMode;
    document.getElementById('stage')?.classList.toggle('delete-mode', desktopInspectorMode === 'delete');
    renderDesktopEditList();
    if (desktopInspectorMode === 'delete') renderDesktopDeleteList();
    syncDesktopInspectorTabs();
}

function canProceedFromCurrentTier() {
    const count = flowers.filter(flower => flower.tier === tier).length;
    return count >= getMaxForTier(tier) || (selectedSizeKey === 'personalizado' && count >= 1);
}

function updateNavigationUI() {
    const canProceed = canProceedFromCurrentTier();
    const desktopNext = document.getElementById('nextBtn');
    const desktopFinish = document.getElementById('finishBtn');
    const guide = window.DesignerGuide;
    const tierCount = flowers.filter(flower => flower.tier === tier).length;
    if (desktopNext) {
        desktopNext.style.display = finishActionVisible ? 'none' : 'block';
        desktopNext.classList.toggle('on', canProceed);
        desktopNext.style.pointerEvents = canProceed ? 'auto' : 'none';
        desktopNext.style.opacity = canProceed ? '1' : '';
        if (guide) desktopNext.textContent = guide.nextLabel(tierCount, getMaxForTier(tier));
    }
    if (desktopFinish) desktopFinish.style.display = finishActionVisible ? 'block' : 'none';

    const mobileNext = document.getElementById('mobNextBtn');
    const mobileLabel = document.getElementById('mobNextLabel');
    const count = flowers.filter(flower => flower.tier === tier).length;
    const maximum = getMaxForTier(tier);
    if (mobileNext) {
        // Se puede tocar aunque falten flores: abre «Añadir» y dice cuántas faltan
        mobileNext.style.display = 'flex';
        mobileNext.disabled = false;
        mobileNext.setAttribute('aria-disabled', String(!canProceed));
        mobileNext.classList.toggle('is-waiting', !canProceed);
        mobileNext.classList.toggle('is-ready', canProceed);
    }
    if (mobileLabel) {
        mobileLabel.textContent = guide
            ? guide.nextLabel(count, maximum)
            : canProceed ? (tier === 's' ? 'Revisar' : 'Continuar') : `${count}/${maximum}`;
    }

    const back = document.getElementById('mobBackBtn');
    if (back) back.disabled = tier === 'l';
    updateLayerHint(count, maximum, canProceed);
}

function updateLayerHint(count, maximum, complete) {
    const hint = document.getElementById('layerHint');
    if (!hint) return;
    const index = TIER_ORDER.indexOf(tier) + 1;
    const custom = selectedSizeKey === 'personalizado';
    const text = document.getElementById('layerHintText');
    const step = document.getElementById('layerHintStep');
    const counter = document.getElementById('layerHintCount');
    if (step) step.textContent = `Capa ${index} de 3`;
    const message = window.DesignerGuide ? window.DesignerGuide.message(count, maximum) : TIER_TITLES[tier];
    if (text && text.textContent !== message) text.textContent = message;
    if (hint.dataset.tier !== tier) {
        hint.dataset.tier = tier;
        hint.classList.remove('is-new');
        void hint.offsetWidth;
        hint.classList.add('is-new');
    }
    if (counter) counter.textContent = custom ? `${count} ${count === 1 ? 'flor' : 'flores'}` : `${count} de ${maximum}`;
    hint.classList.toggle('is-complete', Boolean(complete && count > 0));
}

function updateMobileUI() {
    const displayTotal = money(getDisplayTotal());
    const priceBadge = document.getElementById('mobPriceBadge');
    if (priceBadge) priceBadge.innerText = displayTotal;

    const selectionCount = document.getElementById('mobSelectCount');
    if (selectionCount) {
        selectionCount.innerText = flowers.length;
        selectionCount.style.display = flowers.length ? 'grid' : 'none';
    }

    const deleteCount = document.getElementById('mobDeleteCount');
    if (deleteCount) {
        deleteCount.innerText = flowers.length;
        deleteCount.style.display = flowers.length ? 'grid' : 'none';
    }

    refreshFlowerNumberBadges();
    if (document.getElementById('mobFlowerDrawer')?.classList.contains('open')) renderMobFlowerBar();
    if (document.getElementById('mobSelectDrawer')?.classList.contains('open')) renderMobSelectDrawer();
    if (document.getElementById('mobDeleteDrawer')?.classList.contains('open')) renderMobDeleteDrawer();
    if (document.getElementById('mobPriceDrawer')?.classList.contains('open')) renderMobPriceDrawer();
    if (currentPopoverFlower && document.getElementById('mobFlowerPopover')?.classList.contains('active')) {
        syncMobPopover();
    }
}

function updateUI() {
    scheduleDraftSave();
    renderDesktopSummary();
    updateNavigationUI();
    renderCatalog();
    updateDesktopInspector();
    updateMobileUI();
    window.DesignerGuide?.update();
}

function step() {
    if (tier === 'l') switchStep('m');
    else if (tier === 'm') switchStep('s');
    else {
        finishActionVisible = true;
        closeMobileOverlays();
        if (!isMobileDesigner()) setDesktopInspectorMode('summary');
        updateUI();
        if (isMobileDesigner()) showMobToast('Ramo listo para finalizar');
    }
}

function requestMobileStepConfirmation() {
    if (!canProceedFromCurrentTier()) {
        const count = flowers.filter(flower => flower.tier === tier).length;
        returnToIncompleteFlow(tier, window.DesignerGuide
            ? window.DesignerGuide.message(count, getMaxForTier(tier))
            : `Completa las flores ${TIER_NAMES[tier]} antes de continuar`);
        return;
    }
    if (tier === 's') {
        const validation = getCompositionValidation();
        if (!validation.valid) {
            returnToIncompleteFlow(validation.missingTiers[0] || tier, getCompositionErrorMessage(validation));
            return;
        }
    }

    closeMobileOverlays('summary');
    renderMobPriceDrawer();
    document.getElementById('mobPriceDrawer')?.classList.add('open');
    document.getElementById('mobNextBtn')?.classList.add('active');
}

function confirmMobileStep() {
    closeMobileOverlays();
    if (tier === 'l') switchStep('m');
    else if (tier === 'm') switchStep('s');
    else finishOrder();
}

function stepBack() {
    if (tier === 's') switchStep('m');
    else if (tier === 'm') switchStep('l');
}

function switchStep(targetTier) {
    tier = targetTier.toLowerCase();
    finishActionVisible = false;
    document.querySelectorAll('.steps-bar .si').forEach(stepItem => stepItem.classList.remove('active'));
    const index = tier === 'l' ? 1 : tier === 'm' ? 2 : 3;
    document.getElementById(`s${index}`)?.classList.add('active');
    closeMobileOverlays();
    if (!isMobileDesigner()) {
        setDesktopInspectorMode('summary');
        setDesktopInspectorNotice('');
    }
    renderCatalog();
    updateUI();
}

function setStageNumberVisibility(force) {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const selectOpen = document.getElementById('mobSelectDrawer')?.classList.contains('open');
    const deleteOpen = document.getElementById('mobDeleteDrawer')?.classList.contains('open');
    const editorOpen = document.getElementById('controls')?.classList.contains('show');
    stage.classList.toggle('show-instance-numbers', force ?? Boolean(selectOpen || deleteOpen || editorOpen));
}

function closeMobileOverlays(except = null) {
    if (except) {
        if (window.toggleNavMenu) window.toggleNavMenu(false);
        if (window.closeSidebarMenu) window.closeSidebarMenu();
    }
    const overlays = {
        catalog: document.getElementById('mobFlowerDrawer'),
        summary: document.getElementById('mobPriceDrawer'),
        select: document.getElementById('mobSelectDrawer'),
        delete: document.getElementById('mobDeleteDrawer')
    };
    Object.entries(overlays).forEach(([name, element]) => {
        if (name !== except) element?.classList.remove('open');
    });
    if (except !== 'catalog') {
        document.getElementById('mobFlowerPopover')?.classList.remove('active');
        document.querySelectorAll('.mob-flower-icon-card.popover-target').forEach(card => card.classList.remove('popover-target'));
        currentPopoverFlower = null;
        currentPopoverCard = null;
    }
    if (except !== 'editor') document.getElementById('controls')?.classList.remove('show');
    if (except !== 'editor') editorEntrySource = null;
    if (except !== 'delete') {
        pendingDeleteInstanceIds.clear();
        syncPendingDeleteFlowerHighlights();
    }

    document.getElementById('mobFabFlower')?.classList.toggle('active', except === 'catalog');
    document.getElementById('mobFabSelect')?.classList.toggle('active', except === 'select' || except === 'editor');
    document.getElementById('mobFabDelete')?.classList.toggle('active', except === 'delete');
    document.getElementById('mobNextBtn')?.classList.toggle('active', except === 'summary');
    setStageNumberVisibility(except === 'select' || except === 'delete' || except === 'editor');
}

function toggleMobFlowerDrawer() {
    const drawer = document.getElementById('mobFlowerDrawer');
    if (!drawer) return;
    const shouldOpen = !drawer.classList.contains('open');
    closeMobileOverlays(shouldOpen ? 'catalog' : null);
    if (shouldOpen) {
        renderMobFlowerBar();
        drawer.classList.add('open');
        document.getElementById('mobFabFlower')?.classList.add('active');
    }
}

function toggleMobPriceDrawer() {
    const drawer = document.getElementById('mobPriceDrawer');
    if (!drawer) return;
    const shouldOpen = !drawer.classList.contains('open');
    closeMobileOverlays(shouldOpen ? 'summary' : null);
    if (shouldOpen) {
        renderMobPriceDrawer();
        drawer.classList.add('open');
        document.getElementById('mobNextBtn')?.classList.add('active');
    }
}

function toggleMobDeleteDrawer() {
    const drawer = document.getElementById('mobDeleteDrawer');
    if (!drawer || !flowers.length) {
        if (!flowers.length) showMobToast('No hay flores para eliminar');
        return;
    }
    const shouldOpen = !drawer.classList.contains('open');
    closeMobileOverlays(shouldOpen ? 'delete' : null);
    if (shouldOpen) {
        renderMobDeleteDrawer();
        drawer.classList.add('open');
        document.getElementById('mobFabDelete')?.classList.add('active');
        setStageNumberVisibility(true);
    }
}

function toggleMobSelectDrawer() {
    const drawer = document.getElementById('mobSelectDrawer');
    if (!drawer) return;
    const shouldOpen = !drawer.classList.contains('open');
    closeMobileOverlays(shouldOpen ? 'select' : null);
    if (shouldOpen) {
        renderMobSelectDrawer();
        drawer.classList.add('open');
        document.getElementById('mobFabSelect')?.classList.add('active');
        setStageNumberVisibility(true);
    }
}

function renderMobFlowerBar() {
    const bar = document.getElementById('mobFlowerBar');
    if (!bar) return;
    const count = flowers.filter(flower => flower.tier === tier).length;
    const maximum = getMaxForTier(tier);
    const full = count >= maximum;
    const title = document.getElementById('mobDrawerLayerTitle');
    const progress = document.getElementById('mobDrawerLayerProgress');
    if (title) title.innerText = TIER_SHORT[tier];
    if (progress) progress.innerText = selectedSizeKey === 'personalizado' ? `${count} · libre` : `${count} de ${maximum}`;
    bar.replaceChildren();

    FLOWERS.filter(flower => flower.type === tier).forEach(flower => {
        const flowerCount = flowers.filter(item => item.data.id === flower.id).length;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `mob-flower-icon-card${flowerCount ? ' selected' : ''}${full && !flowerCount ? ' locked' : ''}`;
        card.dataset.flowerId = flower.id;
        card.setAttribute('aria-label', `${flower.name}, ${money(flower.p)}, cantidad ${flowerCount}`);
        if (full && flowerCount === 0) card.setAttribute('aria-disabled', 'true');

        const image = document.createElement('img');
        image.src = flower.thumb;
        image.alt = '';
        setImageFallback(image, 'https://placehold.co/100x100?text=Error');
        card.appendChild(image);

        if (flowerCount) {
            const badge = document.createElement('span');
            badge.className = 'mob-flower-badge-count';
            badge.textContent = flowerCount;
            card.appendChild(badge);
        }

        card.addEventListener('click', event => {
            event.stopPropagation();
            if (full && flowerCount === 0) {
                window.DesignerGuide?.toast(window.DesignerGuide.limitMessage());
                return;
            }
            openMobFlowerPopover(flower, card);
        });
        bar.appendChild(card);
    });
}

function positionMobPopover() {
    const popover = document.getElementById('mobFlowerPopover');
    if (!popover || !currentPopoverCard || !currentPopoverCard.isConnected) return;
    const cardRect = currentPopoverCard.getBoundingClientRect();
    const popoverRect = popover.getBoundingClientRect();
    const halfWidth = popoverRect.width / 2;
    const center = Math.max(halfWidth + 12, Math.min(window.innerWidth - halfWidth - 12, cardRect.left + cardRect.width / 2));
    const top = Math.max(64, cardRect.top - popoverRect.height - 10);
    popover.style.left = `${center}px`;
    popover.style.top = `${top}px`;
    const actualLeft = center - halfWidth;
    const arrowLeft = Math.max(16, Math.min(popoverRect.width - 16, cardRect.left + cardRect.width / 2 - actualLeft));
    popover.style.setProperty('--popover-arrow-left', `${arrowLeft}px`);
}

function syncMobPopover() {
    if (!currentPopoverFlower) return;
    const count = flowers.filter(flower => flower.data.id === currentPopoverFlower.id).length;
    const countElement = document.getElementById('mobPopCount');
    const addButton = document.getElementById('mobPopBtnAdd');
    const removeButton = document.getElementById('mobPopBtnRemove');
    if (countElement) countElement.innerText = count;
    if (addButton) addButton.setAttribute('aria-disabled', String(flowers.filter(flower => flower.tier === tier).length >= getMaxForTier(tier)));
    if (removeButton) removeButton.disabled = count <= 0;
}

function openMobFlowerPopover(flower, card) {
    closeMobileOverlays('catalog');
    currentPopoverFlower = flower;
    currentPopoverCard = card;
    document.querySelectorAll('.mob-flower-icon-card').forEach(item => item.classList.remove('popover-target'));
    card?.classList.add('popover-target');
    const name = document.getElementById('mobPopName');
    const price = document.getElementById('mobPopPrice');
    const popover = document.getElementById('mobFlowerPopover');
    if (name) name.innerText = flower.name;
    if (price) price.innerText = money(flower.p);
    syncMobPopover();
    popover?.classList.add('active');
    window.requestAnimationFrame(positionMobPopover);
    window.setTimeout(positionMobPopover, 260);
}

function addMobFlowerFromPopover(delta) {
    if (!currentPopoverFlower) return;
    if (delta > 0) {
        if (flowers.filter(flower => flower.tier === tier).length < getMaxForTier(tier)) add(currentPopoverFlower);
        else window.DesignerGuide?.toast(window.DesignerGuide.limitMessage());
    } else if (delta < 0) {
        const matching = flowers.filter(flower => flower.data.id === currentPopoverFlower.id);
        if (matching.length) removeFlowerInstance(matching[matching.length - 1]);
    }
    renderMobFlowerBar();
    currentPopoverCard = document.querySelector(`.mob-flower-icon-card[data-flower-id="${CSS.escape(String(currentPopoverFlower.id))}"]`);
    syncMobPopover();
    window.requestAnimationFrame(positionMobPopover);
}

function refreshFlowerNumberBadges() {
    flowers.forEach(flower => {
        let badge = flower.el.querySelector('.pfl-num-badge');
        if (!badge) {
            badge = createInstanceBadge(flower.instanceNumber);
            flower.el.appendChild(badge);
        }
        badge.textContent = flower.instanceNumber;
        flower.el.dataset.instanceId = flower.instanceId;
    });
}

function renderMobSelectDrawer() {
    const list = document.getElementById('mobSelectList');
    if (!list) return;
    list.replaceChildren();

    if (!flowers.length) {
        const empty = document.createElement('p');
        empty.className = 'mob-select-empty';
        empty.textContent = 'Aun no hay flores en el ramo';
        list.appendChild(empty);
        return;
    }

    flowers.forEach(flower => {
        const card = document.createElement('div');
        card.className = `mob-select-item${selected === flower.el ? ' selected' : ''}`;
        card.dataset.instanceId = flower.instanceId;
        card.setAttribute('role', 'option');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-selected', String(selected === flower.el));
        card.setAttribute('aria-label', `Flor ${flower.instanceNumber}: ${flower.data.name}`);

        const thumb = document.createElement('span');
        thumb.className = 'mob-select-thumb-wrap';
        const number = document.createElement('span');
        number.className = 'mob-select-num';
        number.textContent = flower.instanceNumber;
        const image = document.createElement('img');
        image.src = flower.data.thumb;
        image.alt = flower.data.name;
        setImageFallback(image, 'https://placehold.co/100x100?text=Error');
        thumb.append(number, image);

        const label = document.createElement('span');
        label.textContent = `Flor ${flower.instanceNumber}`;
        card.append(thumb, label);

        const chooseFlower = event => {
            event.preventDefault();
            event.stopPropagation();
            selectFlowerInstance(flower.instanceId);
        };
        card.addEventListener('click', chooseFlower);
        card.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') chooseFlower(event);
        });
        list.appendChild(card);
    });
}

function renderMobDeleteDrawer() {
    const list = document.getElementById('mobDeleteList');
    if (!list) return;
    const previousScroll = list.scrollLeft;
    list.replaceChildren();

    if (!flowers.length) {
        const empty = document.createElement('p');
        empty.className = 'mob-select-empty';
        empty.textContent = 'No hay flores para eliminar';
        list.appendChild(empty);
        updateMobDeleteSelectionUI();
        return;
    }

    flowers.forEach(flower => {
        const card = document.createElement('button');
        const marked = pendingDeleteInstanceIds.has(flower.instanceId);
        card.type = 'button';
        card.className = `mob-select-item mob-delete-item${marked ? ' selected' : ''}`;
        card.dataset.instanceId = flower.instanceId;
        card.setAttribute('role', 'option');
        card.setAttribute('aria-selected', String(marked));
        card.setAttribute('aria-label', `${marked ? 'Quitar selección' : 'Seleccionar'} Flor ${flower.instanceNumber}: ${flower.data.name}`);

        const thumb = document.createElement('span');
        thumb.className = 'mob-select-thumb-wrap';
        const number = document.createElement('span');
        number.className = 'mob-select-num';
        number.textContent = flower.instanceNumber;
        const image = document.createElement('img');
        image.src = flower.data.thumb;
        image.alt = flower.data.name;
        setImageFallback(image, 'https://placehold.co/100x100?text=Error');
        thumb.append(number, image);

        const label = document.createElement('span');
        label.textContent = `Flor ${flower.instanceNumber}`;
        card.append(thumb, label);
        if (marked) {
            const trash = document.createElement('span');
            trash.className = 'mob-delete-mark';
            trash.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M8 9l1 10h6l1-10"/></svg>';
            card.appendChild(trash);
        }
        card.addEventListener('click', () => {
            if (pendingDeleteInstanceIds.has(flower.instanceId)) pendingDeleteInstanceIds.delete(flower.instanceId);
            else pendingDeleteInstanceIds.add(flower.instanceId);
            syncPendingDeleteFlowerHighlights();
            renderMobDeleteDrawer();
        });
        list.appendChild(card);
    });
    syncPendingDeleteFlowerHighlights();
    updateMobDeleteSelectionUI();
    window.requestAnimationFrame(() => { list.scrollLeft = previousScroll; });
}

function syncPendingDeleteFlowerHighlights() {
    flowers.forEach(flower => {
        flower.el.classList.toggle('delete-selected', pendingDeleteInstanceIds.has(flower.instanceId));
    });
}

function updateMobDeleteSelectionUI() {
    const count = pendingDeleteInstanceIds.size;
    const label = document.getElementById('mobDeleteSelectionLabel');
    const button = document.getElementById('mobDeleteActionBtn');
    if (label) label.textContent = count ? `${count} ${count === 1 ? 'flor seleccionada' : 'flores seleccionadas'}` : 'Selecciona una o más flores';
    // Un solo botón en la cabecera: sin selección borra todo (con confirmación);
    // con selección borra solo las marcadas y se rellena para que se note el cambio.
    if (button) {
        const text = document.getElementById('mobDeleteActionText');
        if (text) text.textContent = count ? `Eliminar (${count})` : 'Todas';
        button.setAttribute('aria-label', count ? `Eliminar ${count === 1 ? 'la flor seleccionada' : `las ${count} flores seleccionadas`}` : 'Eliminar todas las flores');
        button.classList.toggle('is-armed', count > 0);
    }
}

function runMobDeleteAction() {
    if (pendingDeleteInstanceIds.size) confirmSelectedFlowersDeletion();
    else clearBouquet();
}

function scrollMobDeleteList(direction) {
    document.getElementById('mobDeleteList')?.scrollBy({ left: direction * 190, behavior: 'smooth' });
}

function confirmSelectedFlowersDeletion() {
    if (!pendingDeleteInstanceIds.size) return;
    const ids = [...pendingDeleteInstanceIds];
    const removedTiers = TIER_ORDER.filter(targetTier => flowers.some(flower => ids.includes(flower.instanceId) && flower.tier === targetTier));
    const removed = removeFlowerInstances(ids, true);
    if (!removed.length) return;

    closeMobileOverlays();
    const validation = getCompositionValidation();
    let targetTier = null;
    if (selectedSizeKey === 'personalizado') {
        if (!validation.valid) targetTier = removedTiers[0] || 'l';
    } else {
        targetTier = validation.missingTiers[0] || null;
    }

    if (targetTier) {
        const required = SIZE_PRESETS[selectedSizeKey]?.[targetTier];
        const current = validation.counts[targetTier];
        const message = selectedSizeKey === 'personalizado'
            ? 'Completa nuevamente el mínimo del ramo personalizado'
            : `Faltan ${Math.max(0, Number(required) - current)} flores ${TIER_NAMES[targetTier]}`;
        returnToIncompleteFlow(targetTier, message);
    }
}

function returnToIncompleteFlow(targetTier, message) {
    switchStep(targetTier);
    if (!isMobileDesigner()) return;
    window.setTimeout(() => {
        closeMobileOverlays('catalog');
        renderMobFlowerBar();
        document.getElementById('mobFlowerDrawer')?.classList.add('open');
        document.getElementById('mobFabFlower')?.classList.add('active');
        if (message) (window.DesignerGuide ? window.DesignerGuide.toast(message) : showMobToast(message));
    }, 0);
}

function selectFlowerInstance(instanceId) {
    const flower = flowers.find(item => item.instanceId === instanceId);
    if (!flower) return;
    select(flower.el, false);
    openMobileEditor('move', 'list');
}

function openMobileEditor(mode, source = 'list') {
    if (!selected || !states.has(selected)) return;
    closeMobileOverlays('editor');
    editorEntrySource = source;
    document.getElementById('controls')?.classList.add('show');
    setMobileEditMode(mode);
    document.getElementById('mobFabSelect')?.classList.add('active');
    setStageNumberVisibility(true);
}

function closeMobileEditor() {
    if (!isMobileDesigner()) {
        deselectAll();
        return;
    }

    const returnToList = editorEntrySource === 'list';
    document.getElementById('controls')?.classList.remove('show');
    if (returnToList && flowers.length) {
        closeMobileOverlays('select');
        renderMobSelectDrawer();
        document.getElementById('mobSelectDrawer')?.classList.add('open');
        document.getElementById('mobFabSelect')?.classList.add('active');
        setStageNumberVisibility(true);
        return;
    }

    deselectAll();
    closeMobileOverlays();
}

function scrollMobSelectList(direction) {
    document.getElementById('mobSelectList')?.scrollBy({ left: direction * 190, behavior: 'smooth' });
}

function renderMobPriceDrawer() {
    const list = document.getElementById('mobSumList');
    if (!list) return;
    list.replaceChildren();

    const summaryTitle = document.getElementById('mobSummaryTitle');
    const confirmButton = document.getElementById('mobSummaryConfirmBtn');
    const layerNumbers = { l: 1, m: 2, s: 3 };
    const layerMax = getMaxForTier(tier);
    const layerCount = flowers.filter(flower => flower.tier === tier).length;
    if (summaryTitle) {
        summaryTitle.textContent = tier === 's'
            ? '¡Tu ramo está completo!'
            : selectedSizeKey === 'personalizado'
                ? `${TIER_SHORT[tier]}: ${layerCount}`
                : layerMax === 1 ? `¡Ya está tu flor ${TIER_NAMES[tier].replace(/s$/, '')}!` : `¡Ya están tus ${layerMax} flores ${TIER_NAMES[tier]}!`;
    }
    if (confirmButton) confirmButton.textContent = tier === 's' ? 'Finalizar pedido' : tier === 'l' ? 'Pasar a las medianas' : 'Pasar a las pequeñas';

    if (!flowers.length) {
        const empty = document.createElement('div');
        empty.className = 'mob-summary-row';
        empty.textContent = 'Aún no has añadido flores';
        list.appendChild(empty);
    } else {
        groupFlowers().forEach(group => {
            const row = document.createElement('div');
            row.className = 'mob-summary-row';
            const image = document.createElement('img');
            image.className = 'mob-summary-thumb';
            image.src = group.thumb;
            image.alt = '';
            setImageFallback(image, 'https://placehold.co/100x100?text=Error');
            const label = document.createElement('span');
            label.className = 'mob-summary-label';
            label.textContent = `${group.name} x${group.count}`;
            const value = document.createElement('strong');
            value.textContent = money(group.price * group.count);
            row.append(image, label, value);
            list.appendChild(row);
        });
    }

    tweenMoney(document.getElementById('mobDrawerTotal'), getDisplayTotal());
}

function setMobileEditMode(mode) {
    if (!['move', 'rotate', 'scale', 'color'].includes(mode)) return;
    mobileEditMode = mode;
    const definitions = {
        move: ['mobEditMoveTab', 'mobEditMove'],
        rotate: ['mobEditRotateTab', 'mobEditRotate'],
        scale: ['mobEditScaleTab', 'mobEditScale'],
        color: ['mobEditColorTab', 'mobEditColor']
    };
    Object.entries(definitions).forEach(([key, [tabId, panelId]]) => {
        const active = key === mode;
        const tab = document.getElementById(tabId);
        const panel = document.getElementById(panelId);
        tab?.classList.toggle('active', active);
        tab?.setAttribute('aria-selected', String(active));
        panel?.classList.toggle('active', active);
        if (panel) panel.hidden = !active;
    });
    if (selected && states.has(selected)) {
        syncSelectedControls(states.get(selected));
        if (mode === 'color') renderColorSwatches(states.get(selected));
    }
}

function angleFromMobileDialEvent(event) {
    const dial = document.getElementById('mobRotationDial');
    if (!dial) return 0;
    const rect = dial.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height * (130 / 145);
    let theta = Math.atan2(event.clientY - centerY, event.clientX - centerX);
    if (theta > 0) theta = event.clientX < centerX ? -Math.PI : 0;
    theta = Math.max(-Math.PI, Math.min(0, theta));
    return ((theta + Math.PI) / Math.PI) * 360 - 180;
}

function showMobToast(message) {
    let toast = document.getElementById('mobToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'mobToast';
        toast.className = 'mob-toast';
        document.body.appendChild(toast);
    }
    toast.innerText = message;
    toast.classList.add('show');
    window.clearTimeout(showMobToast.timeoutId);
    showMobToast.timeoutId = window.setTimeout(() => toast.classList.remove('show'), 1800);
}

function finishOrder() {
    if (isProcessing) return;
    const validation = getCompositionValidation();
    if (!validation.valid) {
        const targetTier = validation.missingTiers[0] || 'l';
        const message = getCompositionErrorMessage(validation);
        if (isMobileDesigner()) returnToIncompleteFlow(targetTier, message);
        else {
            switchStep(targetTier);
            setDesktopInspectorNotice(message);
            alert(message);
        }
        return;
    }

    deselectAll();
    closeMobileOverlays();
    const finishButton = document.getElementById('finishBtn');

    if (typeof IS_AUTHENTICATED !== 'undefined' && IS_AUTHENTICATED) {
        if (finishButton) {
            finishButton.innerText = 'Procesando…';
            finishButton.style.opacity = '0.7';
            finishButton.style.pointerEvents = 'none';
        }
        isProcessing = true;
        processOrder(false, true);
    } else {
        isProcessing = false;
        const modal = document.getElementById('checkoutModal');
        if (modal) modal.style.display = 'flex';
        const buttons = document.getElementById('modalButtons');
        if (buttons) buttons.style.display = 'flex';
        const guestForm = document.getElementById('guestForm');
        if (guestForm) guestForm.style.display = 'none';
        const guestName = document.getElementById('guestName');
        if (guestName) guestName.value = '';
    }
}

function showGuestForm() {
    const buttons = document.getElementById('modalButtons');
    const form = document.getElementById('guestForm');
    if (buttons) buttons.style.display = 'none';
    if (form) form.style.display = 'block';
    window.setTimeout(() => document.getElementById('guestName')?.focus(), 30);
}

/* ── Borrador del diseño (localStorage) ──
   Se guarda mientras el cliente diseña. Si inicia sesión, recarga o vuelve más
   tarde, puede continuar donde lo dejó. Se borra al crear el pedido. */
const DRAFT_KEY = 'sisart-design-draft';
const DRAFT_MAX_AGE = 3 * 24 * 60 * 60 * 1000;
let draftTimer = null;
let restoringDraft = false;

function scheduleDraftSave() {
    if (restoringDraft || !designStarted || isFinal) return;
    window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(saveDraft, 300);
}

function saveDraft() {
    if (!designStarted || !selectedSizeKey) return;
    try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({
            v: 1,
            t: Date.now(),
            size: selectedSizeKey,
            wrapperId: selectedWrapper ? selectedWrapper.id : null,
            tier,
            flowers: flowers.map(f => ({
                id: f.data.id, tier: f.tier, x: f.x, y: f.y, s: f.s, r: f.r, baseR: f.baseR, color: f.color || '',
                left: f.el.style.left, top: f.el.style.top
            }))
        }));
    } catch (e) { /* modo privado o sin espacio: no pasa nada */ }
}

function readDraft() {
    try {
        const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
        if (!draft || draft.v !== 1 || !SIZE_PRESETS[draft.size]) return null;
        if (Date.now() - draft.t > DRAFT_MAX_AGE || !draft.flowers?.length) return null;
        return draft;
    } catch (e) { return null; }
}

function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* nada */ }
}

function restoreDraft(draft) {
    restoringDraft = true;
    selectSize(draft.size);
    const preset = SIZE_PRESETS[draft.size];
    CONFIG = {
        l: { n: preset.l, slots: ALL_SLOTS.l.slice(0, preset.l) },
        m: { n: preset.m, slots: ALL_SLOTS.m.slice(0, preset.m) },
        s: { n: preset.s, slots: ALL_SLOTS.s.slice(0, preset.s) }
    };
    applyWrapper(WRAPPER_LIST.find(w => w.id === draft.wrapperId) || WRAPPER_LIST[0] || null);
    ['sizeScreen', 'wrapScreen'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.style.display = 'none'; el.hidden = true; el.classList.add('hide'); }
    });
    document.documentElement.classList.remove('size-screen-open');
    document.body.classList.remove('size-screen-open');
    designStarted = true;

    draft.flowers.forEach(saved => {
        const data = FLOWERS.find(f => f.id === saved.id);
        if (!data) return; // la flor ya no está disponible
        tier = saved.tier;
        const state = add(data, { instant: true });
        if (!state) return;
        Object.assign(state, { x: saved.x || 0, y: saved.y || 0, s: saved.s || state.s, r: saved.r || 0, baseR: saved.baseR || 0 });
        if (saved.left) state.el.style.left = saved.left;
        if (saved.top) state.el.style.top = saved.top;
        transform(state);
        if (saved.color) setFlowerColor(state, saved.color, { silent: true });
    });
    restoringDraft = false;
    switchStep(draft.tier || 'l');
    applySmartWrap(false);
    saveDraft();
}

function setupDraftResume() {
    const draft = readDraft();
    if (!draft) return;
    if (new URLSearchParams(location.search).get('restore') === '1') {
        restoreDraft(draft);
        history.replaceState(null, '', location.pathname);
        return;
    }
    const banner = document.getElementById('draftBanner');
    if (!banner) return;
    const count = draft.flowers.length;
    const text = banner.querySelector('[data-draft-text]');
    if (text) text.textContent = `Tienes un ramo ${draft.size === 'personalizado' ? 'personalizado' : draft.size} con ${count} flor${count === 1 ? '' : 'es'} sin terminar.`;
    banner.hidden = false;
    banner.querySelector('[data-draft-resume]')?.addEventListener('click', () => restoreDraft(draft));
    banner.querySelector('[data-draft-discard]')?.addEventListener('click', () => { clearDraft(); banner.hidden = true; });
}

function goToLoginKeepingDesign() {
    saveDraft();
    window.location.href = '/accounts/login/?next=' + encodeURIComponent('/bouquet/design/?restore=1');
}

function hideCheckoutModal() {
    const modal = document.getElementById('checkoutModal');
    if (modal) modal.style.display = 'none';
    isProcessing = false;
    const finishButton = document.getElementById('finishBtn');
    if (finishButton) {
        finishButton.innerText = 'Finalizar diseño';
        finishButton.style.opacity = '1';
        finishButton.style.pointerEvents = 'auto';
    }
}

// Caja de la envoltura en % del lienzo: el servidor compone la foto del pedido
// con la misma posición y tamaño que vio el cliente.
function wrapBoxInStage(stageRect) {
    const back = document.getElementById('wb');
    if (!back || !stageRect.width || !stageRect.height) return null;
    const r = back.getBoundingClientRect();
    const pct = (v, total) => Math.round(v / total * 1000) / 10;
    return {
        x: pct(r.left - stageRect.left, stageRect.width),
        y: pct(r.top - stageRect.top, stageRect.height),
        w: pct(r.width, stageRect.width),
        h: pct(r.height, stageRect.height)
    };
}

async function processOrder(isGuest, viaWhatsapp = false) {
    const validation = getCompositionValidation();
    if (!validation.valid) {
        const message = getCompositionErrorMessage(validation);
        if (isMobileDesigner()) returnToIncompleteFlow(validation.missingTiers[0] || 'l', message);
        else alert(message);
        return;
    }

    let guestData = null;
    if (isGuest) {
        const nameInput = document.getElementById('guestName');
        const nameError = document.getElementById('guestNameError');
        const name = nameInput?.value.trim();
        if (!name) {
            nameInput?.setAttribute('aria-invalid', 'true');
            nameInput?.setAttribute('aria-describedby', 'guestNameError');
            if (nameError) nameError.hidden = false;
            nameInput?.focus();
            return;
        }
        nameInput?.removeAttribute('aria-invalid');
        if (nameError) nameError.hidden = true;
        guestData = { name, email: null, phone: 'N/A' };
    }

    isFinal = true;
    hideCheckoutModal();
    // Tapa el diseñador hasta que el pedido y su foto queden guardados
    window.DesignerSend?.loading(viaWhatsapp ? 'whatsapp' : 'save');
    const stage = document.getElementById('stage');
    const stageRect = stage?.getBoundingClientRect() || { left: 0, top: 0, width: 400, height: 600 };
    const flowersData = flowers.map(flower => {
        const rect = flower.el.getBoundingClientRect();
        return {
            flower_id: flower.data.id,
            x: Math.round((((rect.left + rect.width / 2) - stageRect.left) / stageRect.width * 100) * 10) / 10,
            y: Math.round((((rect.top + rect.height / 2) - stageRect.top) / stageRect.height * 100) * 10) / 10,
            scale: flower.s,
            rotation: flower.r,
            color: flower.color || ''
        };
    });

    const wrapPart = document.querySelector('.wrap-part');
    const wrapColor = wrapPart
        ? getComputedStyle(wrapPart).getPropertyValue('--wc').trim() || '#e8dfcc'
        : '#e8dfcc';
    const orderData = {
        size_id: selectedSizeKey,
        wrapper_id: selectedWrapper ? selectedWrapper.id : null,
        flowers: flowersData,
        wrap_data: {
            color: wrapColor,
            scale: wrapState.s,
            x: wrapState.x,
            y: wrapState.y,
            layout: isMobileDesigner() ? 'mobile' : 'desktop',
            box: wrapBoxInStage(stageRect),
            stage_w: Math.round(stageRect.width),
            stage_h: Math.round(stageRect.height)
        },
        coupon_code: null,
        guest_data: guestData
    };

    const controller = window.AbortController ? new AbortController() : null;
    const timeout = controller ? window.setTimeout(() => controller.abort(), 60000) : null;
    try {
        let response;
        try {
            response = await fetch('/orders/create/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-CSRFToken': CSRF_TOKEN },
                body: JSON.stringify(orderData),
                signal: controller?.signal
            });
        } catch (networkError) {
            throw new Error(networkError.name === 'AbortError'
                ? 'Está tardando demasiado. Revisa tu conexión e inténtalo de nuevo.'
                : 'Sin conexión. Revisa tu internet e inténtalo de nuevo.');
        }
        let result = null;
        try { result = await response.json(); } catch (parseError) { result = null; }
        if (!result || result.status !== 'success') {
            throw new Error(result?.error || 'No se pudo crear el pedido. Inténtalo de nuevo en unos minutos.');
        }

        clearDraft();
        const nextUrl = IS_AUTHENTICATED ? '/orders/history/' : `/orders/track/${result.tracking_token}/`;
        const number = typeof WA_NUMBER !== 'undefined' && WA_NUMBER ? WA_NUMBER : '';
        window.DesignerSend?.success({
            kind: viaWhatsapp && number ? 'whatsapp' : 'save',
            orderId: result.id,
            photoUrl: result.photo_url || '',
            waUrl: number ? `https://wa.me/${number}?text=${encodeURIComponent(result.whatsapp_message || '')}` : '',
            nextUrl,
            nextLabel: IS_AUTHENTICATED ? 'Ver mis pedidos' : 'Ver el seguimiento'
        });
    } catch (error) {
        console.error(error);
        window.DesignerSend?.error(error.message, {
            retry: () => processOrder(isGuest, viaWhatsapp),
            back: () => { isFinal = false; isProcessing = false; }
        });
    } finally {
        if (timeout) window.clearTimeout(timeout);
    }

}

function bindDesktopDial() {
    const dial = document.getElementById('dial');
    if (!dial) return;
    const start = event => {
        if (!selected || !states.has(selected)) return;
        dialDragging = true;
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
        const move = moveEvent => {
            const point = moveEvent.touches ? moveEvent.touches[0] : moveEvent;
            const rect = dial.getBoundingClientRect();
            const angle = Math.atan2(point.clientY - (rect.top + rect.height / 2), point.clientX - (rect.left + rect.width / 2)) * 180 / Math.PI + 90;
            applyAngle(states.get(selected), angle);
        };
        const end = () => {
            dialDragging = false;
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            document.removeEventListener('touchmove', move);
            document.removeEventListener('touchend', end);
            document.removeEventListener('touchcancel', end);
        };
        document.addEventListener('mousemove', move, { passive: false });
        document.addEventListener('mouseup', end);
        document.addEventListener('touchmove', move, { passive: false });
        document.addEventListener('touchend', end);
        document.addEventListener('touchcancel', end);
    };
    dial.addEventListener('mousedown', start);
    dial.addEventListener('touchstart', start, { passive: false });
}

function bindMobileDial() {
    const dial = document.getElementById('mobRotationDial');
    if (!dial) return;
    const update = event => {
        if (!selected || !states.has(selected)) return;
        applyAngle(states.get(selected), angleFromMobileDialEvent(event), false);
    };
    dial.addEventListener('pointerdown', event => {
        if (!selected || !states.has(selected)) return;
        event.preventDefault();
        dial.setPointerCapture(event.pointerId);
        update(event);
    });
    dial.addEventListener('pointermove', event => {
        if (!dial.hasPointerCapture(event.pointerId)) return;
        event.preventDefault();
        update(event);
    });
    dial.addEventListener('keydown', event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
            event.preventDefault();
            stepRot(-5);
        } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
            event.preventDefault();
            stepRot(5);
        }
    });
}

function bindStageInteractions() {
    const stage = document.getElementById('stage');
    if (stage) {
        stage.addEventListener('wheel', event => {
            if (!selected) return;
            event.preventDefault();
            if (selected.classList.contains('wrap-part')) {
                const { minS, maxS } = getSmartWrapBounds();
                wrapState.s = Math.max(minS, Math.min(maxS, wrapState.s + (event.deltaY > 0 ? -0.03 : 0.03)));
                const slider = document.getElementById('wScale');
                if (slider) slider.value = wrapState.s;
                document.querySelectorAll('.wrap-part').forEach(part => part.style.setProperty('--tw', wrapState.s));
            } else if (states.has(selected)) {
                stepScale(event.deltaY > 0 ? -0.05 : 0.05);
            }
        }, { passive: false });
    }

    let pinchState = null;
    const mobileUiSelector = '.mob-action-bar, .mob-flower-drawer, .mob-flower-popover, .mob-price-drawer, .mob-select-drawer, .mob-delete-drawer, .desktop-inspector-shell, #controls, .catalog, .right-panel, .steps-bar, .modal-overlay';
    const startDrag = event => {
        if (isFinal || event.target.closest(mobileUiSelector)) return;
        if (event.touches?.length === 2) {
            const target = event.target.closest('.pfl-container');
            if (!target || !states.has(target)) return;
            event.preventDefault();
            const distance = Math.hypot(
                event.touches[1].clientX - event.touches[0].clientX,
                event.touches[1].clientY - event.touches[0].clientY
            );
            const state = states.get(target);
            pinchState = { el: target, startDistance: distance, startScale: state.s };
            select(target);
            const movePinch = moveEvent => {
                if (!pinchState || moveEvent.touches.length < 2) return;
                moveEvent.preventDefault();
                const currentDistance = Math.hypot(
                    moveEvent.touches[1].clientX - moveEvent.touches[0].clientX,
                    moveEvent.touches[1].clientY - moveEvent.touches[0].clientY
                );
                const pinchFlower = states.get(pinchState.el);
                if (!pinchFlower) return;
                const limits = getLogicalLimits(pinchFlower.tier);
                pinchFlower.s = Math.max(limits.minS, Math.min(limits.maxS, pinchState.startScale * currentDistance / pinchState.startDistance));
                transform(pinchFlower);
                syncScaleUI(pinchFlower);
            };
            const endPinch = () => {
                pinchState = null;
                document.removeEventListener('touchmove', movePinch);
                document.removeEventListener('touchend', endPinch);
                document.removeEventListener('touchcancel', endPinch);
            };
            document.addEventListener('touchmove', movePinch, { passive: false });
            document.addEventListener('touchend', endPinch);
            document.addEventListener('touchcancel', endPinch);
            return;
        }

        const point = event.touches ? event.touches[0] : event;
        const target = event.target.closest('.pfl-container') || event.target.closest('.wrap-part');
        if (!target) {
            deselectAll();
            return;
        }
        if (isMobileDesigner() && target.classList.contains('wrap-part')) return;
        if (!target.classList.contains('wrap-part') && !states.has(target)) return;

        const handle = event.target.closest('.rotation-handle');
        drag = { type: handle ? 'rotate' : 'move', el: target };
        select(target);
        sx = point.clientX;
        sy = point.clientY;

        const move = moveEvent => {
            if (!drag) return;
            const movePoint = moveEvent.touches ? moveEvent.touches[0] : moveEvent;
            if (drag.type === 'move' && states.has(drag.el)) {
                moveFlowerBy(states.get(drag.el), movePoint.clientX - sx, movePoint.clientY - sy);
                sx = movePoint.clientX;
                sy = movePoint.clientY;
            } else if (drag.type === 'rotate' && states.has(drag.el)) {
                const rect = drag.el.getBoundingClientRect();
                const angle = Math.atan2(movePoint.clientY - (rect.top + rect.height / 2), movePoint.clientX - (rect.left + rect.width / 2)) * 180 / Math.PI + 90;
                applyAngle(states.get(drag.el), angle, false);
            }
            if (moveEvent.cancelable) moveEvent.preventDefault();
        };
        const end = () => {
            drag = null;
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', end);
            document.removeEventListener('touchmove', move);
            document.removeEventListener('touchend', end);
            document.removeEventListener('touchcancel', end);
        };
        document.addEventListener('mousemove', move, { passive: false });
        document.addEventListener('mouseup', end);
        document.addEventListener('touchmove', move, { passive: false });
        document.addEventListener('touchend', end);
        document.addEventListener('touchcancel', end);
        if (!event.touches && event.cancelable) event.preventDefault();
    };

    document.addEventListener('mousedown', startDrag);
    document.addEventListener('touchstart', startDrag, { passive: false });
}

function bindControlInputs() {
    const controls = document.getElementById('controls');
    controls?.addEventListener('touchstart', event => {
        if (event.target.matches('input, select, button')) event.stopPropagation();
    }, { passive: false, capture: true });
    controls?.addEventListener('touchmove', event => {
        if (event.target.matches('input, select, button')) event.stopPropagation();
    }, { passive: false, capture: true });

    const scale = document.getElementById('fScale');
    if (scale) scale.addEventListener('input', event => setSelectedScale(Number(event.target.value)));
    const mobileScale = document.getElementById('mobScale');
    if (mobileScale) mobileScale.addEventListener('input', event => setSelectedScale(Number(event.target.value)));
    const rotation = document.getElementById('fRot');
    if (rotation) rotation.addEventListener('input', event => {
        if (selected && states.has(selected)) applyAngle(states.get(selected), Number(event.target.value), false);
    });
    const wrapScale = document.getElementById('wScale');
    if (wrapScale) wrapScale.addEventListener('input', event => {
        const { minS, maxS } = getSmartWrapBounds();
        wrapState.s = Math.max(minS, Math.min(maxS, Number(event.target.value)));
        event.target.value = wrapState.s;
        const value = document.getElementById('wScaleValText');
        if (value) value.innerText = `${wrapState.s.toFixed(1)}x`;
        document.querySelectorAll('.wrap-part').forEach(part => part.style.setProperty('--tw', wrapState.s));
    });
}

function bindDesktopControlDrag() {
    const controls = document.getElementById('controls');
    const header = document.getElementById('controlsHeader');
    if (!controls || !header) return;
    let moving = false;
    let offsetX;
    let offsetY;
    const start = event => {
        if (isMobileDesigner() || event.target.closest('.adj-btn')) return;
        const point = event.touches ? event.touches[0] : event;
        moving = true;
        offsetX = point.clientX - controls.offsetLeft;
        offsetY = point.clientY - controls.offsetTop;
        controls.style.transition = 'none';
        if (event.cancelable) event.preventDefault();
    };
    const move = event => {
        if (!moving) return;
        const point = event.touches ? event.touches[0] : event;
        controls.style.left = `${point.clientX - offsetX}px`;
        controls.style.top = `${point.clientY - offsetY}px`;
        controls.style.right = 'auto';
    };
    const end = () => {
        if (!moving) return;
        moving = false;
        controls.style.transition = 'opacity .3s, transform .3s';
    };
    header.addEventListener('mousedown', start);
    header.addEventListener('touchstart', start, { passive: false });
    document.addEventListener('mousemove', move, { passive: false });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('mouseup', end);
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
}

function handleViewportChange() {
    const mobileNow = isMobileDesigner();
    if (!mobileNow) {
        document.getElementById('mobFlowerDrawer')?.classList.remove('open');
        document.getElementById('mobPriceDrawer')?.classList.remove('open');
        document.getElementById('mobSelectDrawer')?.classList.remove('open');
        document.getElementById('mobDeleteDrawer')?.classList.remove('open');
        document.getElementById('mobFlowerPopover')?.classList.remove('active');
        document.getElementById('stage')?.classList.remove('show-instance-numbers');
        if (previousMobileDesignerState) {
            if (selected) {
                const state = states.get(selected);
                const title = document.getElementById('adjTitle');
                if (state && title) title.innerText = `Flor: ${state.data.name}`;
                document.getElementById('controls')?.classList.add('show');
                setDesktopInspectorMode('edit');
            } else {
                setDesktopInspectorMode('summary');
            }
        }
        updateDesktopInspector();
    } else {
        if (!previousMobileDesignerState) {
            desktopInspectorMode = 'summary';
            const shell = document.getElementById('desktopInspector');
            if (shell) shell.dataset.mode = 'summary';
            shell?.classList.remove('has-selection');
            document.getElementById('stage')?.classList.remove('delete-mode');
            pendingDeleteInstanceIds.clear();
            syncPendingDeleteFlowerHighlights();
        }
        applySmartWrap(false);
        updateMobileUI();
        if (currentPopoverCard) positionMobPopover();
    }
    previousMobileDesignerState = mobileNow;
}

document.addEventListener('DOMContentLoaded', () => {
    const wrapScreen = document.getElementById('wrapScreen');
    if (wrapScreen && !wrapScreen.hidden) {
        document.documentElement.classList.add('size-screen-open');
        document.body.classList.add('size-screen-open');
        renderWrapperChoices();
        // Tamaño sugerido: Mediano (se puede cambiar con un toque)
        selectSize(SIZE_PRESETS.mediano ? 'mediano' : Object.keys(SIZE_PRESETS)[0]);
    }
    document.addEventListener('contextmenu', event => {
        if (event.target.tagName === 'IMG' || event.target.closest('.pfl-container, .stage-outer')) event.preventDefault();
    });
    bindDesktopDial();
    bindMobileDial();
    bindStageInteractions();
    bindControlInputs();
    window.addEventListener('resize', handleViewportChange);
    renderCatalog();
    updateUI();
    setupDraftResume();
});

Object.assign(window, {
    openWrapperScreen,
    confirmWrapper,
    backToSize,
    goToLoginKeepingDesign,
    selectSize,
    confirmSize,
    step,
    stepBack,
    switchStep,
    stepRot,
    applyQuickRot,
    stepScale,
    moveSelectedBy,
    resetSelected,
    setWrapColor,
    removeSelected,
    clearBouquet,
    hideClearModal,
    confirmClearBouquet,
    finishOrder,
    showGuestForm,
    hideCheckoutModal,
    processOrder,
    deselectAll,
    toggleMinimize,
    toggleMobFlowerDrawer,
    toggleMobPriceDrawer,
    toggleMobSelectDrawer,
    toggleMobDeleteDrawer,
    addMobFlowerFromPopover,
    scrollMobSelectList,
    scrollMobDeleteList,
    confirmSelectedFlowersDeletion,
    requestMobileStepConfirmation,
    confirmMobileStep,
    setMobileEditMode,
    openMobileEditor,
    closeMobileEditor,
    setDesktopInspectorMode,
    confirmDesktopFlowersDeletion,
    updateUI,
    switchMobTab: () => {}
});


/* Flechas de las listas horizontales (eliminar / editar): solo se muestran si
   hay más flores de las que caben; si no, no harían nada al pulsarlas. */
(function syncListArrows() {
    const ids = ['mobDeleteList', 'mobSelectList'];
    const sync = () => ids.forEach(id => {
        const list = document.getElementById(id);
        const row = list?.closest('.mob-select-scroll-row');
        if (!list || !row || !list.clientWidth) return;
        row.classList.toggle('no-scroll', list.scrollWidth <= list.clientWidth + 2);
    });
    const start = () => {
        ids.forEach(id => {
            const list = document.getElementById(id);
            if (list) new MutationObserver(() => requestAnimationFrame(sync)).observe(list, { childList: true });
        });
        ['mobDeleteDrawer', 'mobSelectDrawer'].forEach(id => {
            const drawer = document.getElementById(id);
            if (drawer) new MutationObserver(() => requestAnimationFrame(sync)).observe(drawer, { attributes: true, attributeFilter: ['class'] });
        });
        window.addEventListener('resize', sync);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();


/* ── Color de cada flor (prototipo) ─────────────────────────────────────────
   Las muestras salen de apps/bouquet/colors.py. La flor se pinta en el
   navegador (flower-color.js) y el color viaja en el borrador y en el pedido. */
const FLOWER_COLOR_LIST = (() => {
    try { return JSON.parse(document.getElementById('flowerColorsData')?.textContent || '[]'); }
    catch (e) { return []; }
})();

function flowerColorEntry(key) {
    return FLOWER_COLOR_LIST.find(c => c.key === key) || null;
}

function canPaint(state) {
    return !!state && state.data.paintable !== false && !!window.FlowerColor;
}

function renderColorSwatches(state) {
    if (!state) return;
    // Flores que el vendedor marcó como "sin cambio de color": se oculta todo el control
    const paintable = canPaint(state);
    document.getElementById('mobEditColorTab')?.toggleAttribute('hidden', !paintable);
    document.querySelectorAll('.flower-color-box').forEach(box => box.toggleAttribute('hidden', !paintable));
    if (!paintable) {
        if (isMobileDesigner() && mobileEditMode === 'color') setMobileEditMode('move');
        return;
    }
    const colorPanelOpen = !isMobileDesigner() || mobileEditMode === 'color';
    if (colorPanelOpen && window.FlowerColor?.warm) window.FlowerColor.warm(state.data.img, FLOWER_COLOR_LIST.map(c => c.hex));
    const current = state.color || '';
    const options = [{ key: '', name: 'Original', hex: '' }, ...FLOWER_COLOR_LIST];
    document.querySelectorAll('[data-color-swatches]').forEach(box => {
        box.replaceChildren();
        options.forEach(opt => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'flower-swatch' + (opt.key ? '' : ' flower-swatch--original');
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', String(opt.key === current));
            b.setAttribute('aria-label', opt.key ? opt.name : 'Color original de la foto');
            b.title = opt.name;
            if (opt.hex) b.style.setProperty('--sw', opt.hex);
            else if (state.data.thumb || state.data.img) b.style.setProperty('--sw-img', `url("${state.data.thumb || state.data.img}")`);
            const label = document.createElement('span');
            label.className = 'flower-swatch-name';
            label.textContent = opt.name;
            b.appendChild(label);
            b.addEventListener('click', () => setFlowerColor(state, opt.key));
            box.appendChild(b);
        });
    });
    document.querySelectorAll('[data-color-current]').forEach(el => {
        el.textContent = flowerColorEntry(current)?.name || 'Original';
    });
}

function setFlowerColor(state, key, opts = {}) {
    if (!state) return;
    const entry = canPaint(state) ? flowerColorEntry(key) : null;
    state.color = entry ? entry.key : '';
    const img = state.el.querySelector('img.pfl');
    if (!img) return;
    if (!entry) {
        img.src = state.data.img;
        state.el.classList.remove('is-painting');
    } else {
        state.el.classList.add('is-painting');
        window.FlowerColor.url(state.data.img, entry.hex).then(url => {
            if (state.color !== entry.key) return; // el cliente ya eligió otro
            img.src = url;
        }).catch(() => {
            state.color = '';
            const msg = 'No se pudo pintar esta flor. Inténtalo de nuevo.';
            if (isMobileDesigner()) showMobToast(msg); else setDesktopInspectorNotice(msg);
            if (selected === state.el) renderColorSwatches(state);
        }).finally(() => state.el.classList.remove('is-painting'));
    }
    if (!opts.silent) {
        if (selected === state.el) renderColorSwatches(state);
        saveDraft();
    }
}
