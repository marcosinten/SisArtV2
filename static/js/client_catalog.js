let currentItem = null;
    let currentQty = 1;

    function openDetails(data) {
        currentItem = data;
        currentQty = 1;
        
        document.getElementById('modalName').innerText = data.name;
        document.getElementById('modalPrice').innerText = '$' + data.price;
        document.getElementById('modalDesc').innerText = data.desc || 'Sin descripción disponible.';
        document.getElementById('modalLabel').innerText = data.label;
        document.getElementById('qtyNum').innerText = '1';

        const imgBox = document.getElementById('modalImgBox');
        imgBox.replaceChildren();
        if (data.img && data.img !== 'None') {
            // Construido con el DOM: el nombre nunca se interpreta como HTML
            const img = document.createElement('img');
            img.src = data.img;
            img.alt = data.name || '';
            imgBox.appendChild(img);
        } else {
            const empty = document.createElement('div');
            empty.className = 'modal-img-empty';
            if (window.SisIcons) empty.appendChild(window.SisIcons.make('flower-2'));
            imgBox.appendChild(empty);
        }

        // Toggle flow based on type
        if (data.type === 'flower') {
            document.getElementById('orderControls').style.display = 'none';
            document.getElementById('flowerDesignerLink').style.display = 'block';
        } else {
            document.getElementById('orderControls').style.display = 'block';
            document.getElementById('flowerDesignerLink').style.display = 'none';
        }

        document.getElementById('productModal').classList.add('open');
        lucide.createIcons();
    }

    function closeDetails() {
        document.getElementById('productModal').classList.remove('open');
    }

    function updateQty(delta) {
        currentQty = Math.max(1, currentQty + delta);
        document.getElementById('qtyNum').innerText = currentQty;
    }

    document.getElementById('confirmBuyBtn').onclick = async () => {
        const btn = document.getElementById('confirmBuyBtn');
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader"></i> Procesando...';
        lucide.createIcons();

        try {
            const resp = await fetch('/orders/quick-order/', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'X-CSRFToken': window.SISART_CONFIG.csrfToken 
                },
                body: JSON.stringify({
                    product_type: currentItem.type,
                    product_id: currentItem.id,
                    quantity: currentQty
                })
            });
            const res = await resp.json();
            if (res.status === 'success') {
                const waNumber = window.SISART_CONFIG.whatsappNumber;
                window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(res.whatsapp_message)}`, '_blank');
                window.location.href = `/orders/track/${res.tracking_token}/`;
            } else {
                alert('Error: ' + res.error);
                btn.disabled = false;
                btn.innerHTML = '<i data-lucide="message-circle"></i> Confirmar por WhatsApp';
                lucide.createIcons();
            }
        } catch(e) {
            alert('Error de conexión');
            btn.disabled = false;
            btn.innerHTML = '<i data-lucide="message-circle"></i> Confirmar por WhatsApp';
            lucide.createIcons();
        }
    };

    // Horizontal category controls and filters
    const catalogNav = document.getElementById('catalogNav');
    const categoryPrev = document.getElementById('categoryPrev');
    const categoryNext = document.getElementById('categoryNext');
    const filterButtons = Array.from(document.querySelectorAll('.catalog-nav .nav-btn'));
    const productItems = Array.from(document.querySelectorAll('.product-item'));

    function updateCategoryArrows() {
        if (!catalogNav || !categoryPrev || !categoryNext) return;
        const maxScroll = Math.max(0, catalogNav.scrollWidth - catalogNav.clientWidth);
        categoryPrev.disabled = catalogNav.scrollLeft <= 1;
        categoryNext.disabled = maxScroll <= 1 || catalogNav.scrollLeft >= maxScroll - 1;
    }

    function scrollCategories(direction) {
        if (!catalogNav) return;
        const amount = Math.max(150, catalogNav.clientWidth * 0.75);
        catalogNav.scrollBy({ left: direction * amount, behavior: 'smooth' });
    }

    categoryPrev?.addEventListener('click', () => scrollCategories(-1));
    categoryNext?.addEventListener('click', () => scrollCategories(1));
    catalogNav?.addEventListener('scroll', updateCategoryArrows, { passive: true });

    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const filter = btn.dataset.filter;

            filterButtons.forEach(button => {
                const active = button === btn;
                button.classList.toggle('active', active);
                button.setAttribute('aria-pressed', String(active));
            });

            productItems.forEach(item => {
                item.style.display = filter === 'all' || item.dataset.type === filter ? 'flex' : 'none';
            });
        });
    });

    window.addEventListener('resize', () => {
        updateCategoryArrows();
    });

    updateCategoryArrows();

    // Close modal on click outside
    document.getElementById('productModal').onclick = (e) => {
        if (e.target.id === 'productModal') closeDetails();
    };
