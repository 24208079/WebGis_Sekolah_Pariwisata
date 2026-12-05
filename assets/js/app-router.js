/* ==========================================================
   app-router.js (Enterprise 5-Tab SPA)
   - Router 5 Tab (Beranda, Peta Interaktif, Statistik, Analisis GIS, Data & Laporan)
   - Fix Leaflet Hidden Container (reparent + rAF + setTimeout invalidateSize)
   - Sticky Navbar, Mobile Drawer (< 900px), Dark Mode (localStorage),
     Info Modal (i), Floating Legend Minimize, Detail Panel, & Toast
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});
    const THEME_STORAGE_KEY = "webgis_kotamobagu_theme";

    const ROUTES = ["home", "map", "stats", "analysis", "reports"];
    let currentRoute = "home";
    let currentTheme = "light";
    let latestStats = null;
    let activeDetailFeature = null;
    let hasInitialMapFit = false;

    const dom = {};

    function cacheDom() {
        dom.brandHomeLink = document.getElementById("brandHomeLink");
        dom.navTabs = Array.from(document.querySelectorAll(".nav-tab[data-route]"));
        dom.mobileItems = Array.from(document.querySelectorAll(".mobile-drawer__item[data-route]"));
        dom.mobileNavBtn = document.getElementById("mobileNavBtn");
        dom.mobileNavDrawer = document.getElementById("mobileNavDrawer");

        dom.views = {
            home: document.getElementById("view-home"),
            map: document.getElementById("view-map"),
            stats: document.getElementById("view-stats"),
            analysis: document.getElementById("view-analysis"),
            reports: document.getElementById("view-reports")
        };

        dom.ctaOpenMap = document.getElementById("ctaOpenMap");
        dom.ctaOpenStats = document.getElementById("ctaOpenStats");

        dom.themeToggle = document.getElementById("themeToggle");
        dom.infoModalBtn = document.getElementById("infoModalBtn");
        dom.infoModalBackdrop = document.getElementById("infoModalBackdrop");
        dom.closeInfoModalBtn = document.getElementById("closeInfoModalBtn");
        dom.modalDatasetSummary = document.getElementById("modalDatasetSummary");

        dom.floatingLegendCard = document.getElementById("floatingLegendCard");
        dom.legendMinimizeBtn = document.getElementById("legendMinimizeBtn");

        dom.detailPanel = document.getElementById("detailPanel");
        dom.detailPanelContent = document.getElementById("detailPanelContent");

        dom.dataNotice = document.getElementById("dataNotice");
        dom.dataNoticeText = document.getElementById("dataNoticeText");
        dom.toastContainer = document.getElementById("toastContainer");
    }

    function getSavedTheme() {
        try {
            const saved = localStorage.getItem(THEME_STORAGE_KEY);
            if (saved === "dark" || saved === "light") return saved;
        } catch (_) {
            // Abaikan error localStorage
        }
        return "light";
    }

    function applyTheme(theme, options) {
        const opts = options || {};
        const nextTheme = theme === "dark" ? "dark" : "light";
        currentTheme = nextTheme;

        document.documentElement.setAttribute("data-theme", nextTheme);

        if (opts.persist !== false) {
            try {
                localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
            } catch (_) {
                // Abaikan error localStorage
            }
        }

        if (dom.themeToggle) {
            const isDark = nextTheme === "dark";
            dom.themeToggle.setAttribute("aria-pressed", String(isDark));
            dom.themeToggle.setAttribute(
                "aria-label",
                isDark ? "Beralih ke Light Mode" : "Beralih ke Dark Mode"
            );
        }

        if (opts.syncMap !== false && WebGIS.MapInit) {
            WebGIS.MapInit.syncBasemapWithTheme(nextTheme);
        }
        if (WebGIS.DataLoader) {
            WebGIS.DataLoader.updateBoundaryTheme(nextTheme);
        }
        if (WebGIS.SpatialAnalysis) {
            WebGIS.SpatialAnalysis.updateTheme(nextTheme);
        }
        if (WebGIS.UICharts) {
            WebGIS.UICharts.updateTheme(nextTheme);
        }
    }

    /* ==========================================================
       Navigasi 5 Tab SPA + Fix Leaflet Hidden Container
       ========================================================== */

    function setMobileDrawerOpen(open) {
        if (!dom.mobileNavDrawer) return;
        dom.mobileNavDrawer.hidden = !open;
        if (dom.mobileNavBtn) {
            dom.mobileNavBtn.setAttribute("aria-expanded", String(Boolean(open)));
        }
    }

    function navigate(route, options) {
        const target = ROUTES.includes(route) ? route : "home";
        const opts = options || {};
        currentRoute = target;

        // Tutup drawer mobile saat berpindah tab
        setMobileDrawerOpen(false);

        // Update indikator aktif Navbar & Mobile Drawer
        dom.navTabs.forEach(btn => {
            const active = btn.dataset.route === target;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-selected", String(active));
        });
        dom.mobileItems.forEach(btn => {
            btn.classList.toggle("is-active", btn.dataset.route === target);
        });

        // Tampilkan view aktif
        Object.keys(dom.views).forEach(key => {
            const el = dom.views[key];
            if (!el) return;
            const active = key === target;
            el.hidden = !active;
            el.classList.toggle("is-active", active);
        });

        // Kunci overflow body hanya pada tab peta penuh
        const isMapTab = target === "map" || target === "analysis";
        document.body.classList.toggle("is-map-locked", isMapTab);

        if (!isMapTab && typeof global.scrollTo === "function") {
            global.scrollTo({ top: 0, behavior: "instant" });
        }

        // Lifecycle per tab + Fix Leaflet Hidden Container (rAF + setTimeout)
        if (target === "home") {
            if (WebGIS.MapInit) WebGIS.MapInit.invalidateHeroMap();
        } else if (target === "map") {
            if (WebGIS.MapInit) WebGIS.MapInit.reparentMapTo("mapSlotInteractive");

            const hasExplicitTarget = Boolean(opts.kecamatan || opts.focusFeature);
            if (!hasInitialMapFit && !hasExplicitTarget && WebGIS.MapInit && WebGIS.DataLoader) {
                hasInitialMapFit = true;
                setTimeout(() => {
                    WebGIS.MapInit.resetView(WebGIS.DataLoader.getHomeBounds());
                }, 120);
            }

            if (opts.category && WebGIS.DataLoader) {
                WebGIS.DataLoader.setCategoryFilter(opts.category, { fitVisible: !opts.kecamatan && hasInitialMapFit });
            }
            if (opts.kecamatan && WebGIS.DataLoader) {
                hasInitialMapFit = true;
                WebGIS.DataLoader.setKecamatanFilter(opts.kecamatan, { zoomToKecamatan: true });
            }
            if (opts.focusFeature && WebGIS.DataLoader) {
                hasInitialMapFit = true;
                setTimeout(() => WebGIS.DataLoader.focusFeature(opts.focusFeature), 140);
            }
        } else if (target === "analysis") {
            if (WebGIS.FilterSearch) WebGIS.FilterSearch.setLocationPanelOpen(false);
            if (WebGIS.MapInit) WebGIS.MapInit.reparentMapTo("mapSlotAnalysis");
            if (!hasInitialMapFit && WebGIS.MapInit && WebGIS.DataLoader) {
                hasInitialMapFit = true;
                setTimeout(() => {
                    WebGIS.MapInit.resetView(WebGIS.DataLoader.getHomeBounds());
                }, 120);
            }
        } else if (target === "stats") {
            if (WebGIS.UICharts) WebGIS.UICharts.onViewActivated();
        } else if (target === "reports") {
            if (WebGIS.ExportReport) WebGIS.ExportReport.renderDataTable();
        }
    }

    function ensureMapVisible() {
        if (currentRoute !== "map" && currentRoute !== "analysis") {
            navigate("map");
        } else if (WebGIS.MapInit) {
            WebGIS.MapInit.invalidateSize(true);
        }
    }

    /* ==========================================================
       Detail Panel, Info Modal, Legend Minimize & Toast
       ========================================================== */

    function openDetailPanel(feature) {
        if (!dom.detailPanel || !dom.detailPanelContent || !feature) return;
        activeDetailFeature = feature;

        if (WebGIS.FilterSearch) {
            WebGIS.FilterSearch.setLocationPanelOpen(false);
        }

        WebGIS.PopupBuilder.renderDetailPanel(
            dom.detailPanelContent,
            feature,
            latestStats,
            {
                onClose: closeDetailPanel,
                onFocusFeature: feat => WebGIS.DataLoader.focusFeature(feat),
                onRouteToFeature: feat => {
                    if (WebGIS.SpatialAnalysis) WebGIS.SpatialAnalysis.routeToFeature(feat);
                }
            }
        );

        dom.detailPanel.classList.add("is-open");
        dom.detailPanel.setAttribute("aria-hidden", "false");
    }

    function closeDetailPanel() {
        if (!dom.detailPanel) return;
        activeDetailFeature = null;
        dom.detailPanel.classList.remove("is-open");
        dom.detailPanel.setAttribute("aria-hidden", "true");
    }

    function setInfoModalOpen(open) {
        if (!dom.infoModalBackdrop) return;
        dom.infoModalBackdrop.hidden = !open;
    }

    function showToast(message, type) {
        if (!dom.toastContainer || !message) return;
        const variant =
            type === "success" || type === "error" || type === "warn" ? type : "info";

        while (dom.toastContainer.children.length >= 2) {
            dom.toastContainer.firstChild.remove();
        }

        const toast = document.createElement("div");
        toast.className = "toast toast--" + variant;
        toast.setAttribute("role", variant === "error" ? "alert" : "status");

        const text = document.createElement("span");
        text.textContent = String(message);

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "toast__close";
        closeBtn.setAttribute("aria-label", "Tutup notifikasi");
        closeBtn.textContent = "\u00D7";

        let timerId = null;
        function dismiss() {
            if (timerId) clearTimeout(timerId);
            if (toast.parentNode) toast.remove();
        }
        closeBtn.addEventListener("click", dismiss);

        toast.appendChild(text);
        toast.appendChild(closeBtn);
        dom.toastContainer.appendChild(toast);
        timerId = setTimeout(dismiss, 4500);
    }

    function showNotice(text) {
        if (!dom.dataNotice || !dom.dataNoticeText) return;
        dom.dataNoticeText.textContent = String(text);
        dom.dataNotice.hidden = false;
    }

    function updateMetadataSummary(stats) {
        latestStats = stats;
        if (dom.modalDatasetSummary && stats) {
            dom.modalDatasetSummary.textContent =
                stats.total +
                " objek GeoJSON (" +
                stats.totalSekolah +
                " Sekolah & " +
                stats.totalPariwisata +
                " Pariwisata)";
        }
    }

    function bindEvents() {
        if (dom.brandHomeLink) {
            dom.brandHomeLink.addEventListener("click", e => {
                e.preventDefault();
                navigate("home");
            });
        }

        dom.navTabs.forEach(btn => {
            btn.addEventListener("click", () => navigate(btn.dataset.route));
        });

        dom.mobileItems.forEach(btn => {
            btn.addEventListener("click", () => navigate(btn.dataset.route));
        });

        if (dom.mobileNavBtn) {
            dom.mobileNavBtn.addEventListener("click", () => {
                const isOpen = dom.mobileNavDrawer && !dom.mobileNavDrawer.hidden;
                setMobileDrawerOpen(!isOpen);
            });
        }

        if (dom.ctaOpenMap) {
            dom.ctaOpenMap.addEventListener("click", () => navigate("map"));
        }
        if (dom.ctaOpenStats) {
            dom.ctaOpenStats.addEventListener("click", () => navigate("stats"));
        }

        if (dom.themeToggle) {
            dom.themeToggle.addEventListener("click", () => {
                applyTheme(currentTheme === "dark" ? "light" : "dark", {
                    persist: true,
                    syncMap: true
                });
            });
        }

        if (dom.infoModalBtn) {
            dom.infoModalBtn.addEventListener("click", () => setInfoModalOpen(true));
        }
        if (dom.closeInfoModalBtn) {
            dom.closeInfoModalBtn.addEventListener("click", () => setInfoModalOpen(false));
        }
        if (dom.infoModalBackdrop) {
            dom.infoModalBackdrop.addEventListener("click", e => {
                if (e.target === dom.infoModalBackdrop) setInfoModalOpen(false);
            });
        }

        if (dom.legendMinimizeBtn && dom.floatingLegendCard) {
            dom.legendMinimizeBtn.addEventListener("click", () => {
                const minimized = dom.floatingLegendCard.classList.toggle("is-minimized");
                dom.legendMinimizeBtn.setAttribute("aria-expanded", String(!minimized));
                dom.legendMinimizeBtn.textContent = minimized ? "+" : "\u2212";
            });
        }

        document.addEventListener("keydown", e => {
            if (e.key === "Escape") {
                if (dom.infoModalBackdrop && !dom.infoModalBackdrop.hidden) {
                    setInfoModalOpen(false);
                } else if (activeDetailFeature) {
                    closeDetailPanel();
                } else if (WebGIS.FilterSearch) {
                    WebGIS.FilterSearch.setLocationPanelOpen(false);
                }
            }
        });

        window.addEventListener("resize", () => {
            if (currentRoute === "map" || currentRoute === "analysis") {
                if (WebGIS.MapInit) WebGIS.MapInit.invalidateSize(false);
            } else if (currentRoute === "home") {
                if (WebGIS.MapInit) WebGIS.MapInit.invalidateHeroMap();
            }
        });
    }

    function init(initialTheme) {
        cacheDom();
        applyTheme(initialTheme || getSavedTheme(), { persist: false, syncMap: false });
        bindEvents();
        navigate("home");
    }

    WebGIS.AppRouter = {
        init,
        navigate,
        getCurrentRoute: () => currentRoute,
        ensureMapVisible,
        getSavedTheme,
        applyTheme,
        openDetailPanel,
        closeDetailPanel,
        setInfoModalOpen,
        updateMetadataSummary,
        showToast,
        showNotice
    };
})(window);
