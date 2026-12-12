lucide.createIcons();
        
        /* SCROLL REVEAL */
        const ro = new IntersectionObserver(entries => {
            entries.forEach(e => { 
                if (e.isIntersecting) { 
                    e.target.classList.add('visible'); 
                    ro.unobserve(e.target); 
                } 
            });
        }, { threshold: 0.1 });
        document.querySelectorAll('.reveal').forEach(el => ro.observe(el));

        /* AUTHENTICATED MOBILE MENU */
        const sidebarMenuToggle = document.getElementById('sidebarMenuToggle');
        const sidebarLinks = document.getElementById('sidebarLinks');
        const sidebarMenuBackdrop = document.getElementById('sidebarMenuBackdrop');

        if (sidebarMenuToggle && sidebarLinks) {
            const setSidebarMenu = (open) => {
                if (open && window.closeMobileOverlays) window.closeMobileOverlays();
                sidebarLinks.classList.toggle('is-open', open);
                sidebarMenuBackdrop?.classList.toggle('is-active', open);
                sidebarMenuToggle.setAttribute('aria-expanded', String(open));
                sidebarMenuToggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
            };

            window.closeSidebarMenu = () => {
                if (sidebarLinks.classList.contains('is-open')) setSidebarMenu(false);
            };

            sidebarMenuToggle.addEventListener('click', () => {
                setSidebarMenu(sidebarMenuToggle.getAttribute('aria-expanded') !== 'true');
            });

            sidebarMenuBackdrop?.addEventListener('click', () => setSidebarMenu(false));

            document.addEventListener('click', (event) => {
                const sidebar = sidebarMenuToggle.closest('.dash-sidebar');
                if (window.innerWidth <= 900 && sidebar && !sidebar.contains(event.target)) {
                    setSidebarMenu(false);
                }
            });

            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape') {
                    setSidebarMenu(false);
                    sidebarMenuToggle.focus();
                }
            });

            window.addEventListener('resize', () => {
                if (window.innerWidth > 900) setSidebarMenu(false);
            });
        }


/* TABLAS DEL PANEL: en móvil se muestran como tarjetas (ver sisart.css).
   Copia el título de cada columna en data-label de sus celdas. */
document.querySelectorAll('.dash-main table, .main-container table').forEach(table => {
    const heads = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
    if (!heads.length) return;
    table.classList.add('sis-table');
    table.querySelectorAll('tbody tr').forEach(row => {
        Array.from(row.children).forEach((cell, i) => {
            if (!cell.hasAttribute('colspan') && heads[i]) cell.setAttribute('data-label', heads[i]);
        });
    });
});
