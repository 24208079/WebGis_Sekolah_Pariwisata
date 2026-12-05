/* ==========================================================
   js/script.js (Enterprise WebGIS 5-Tab SPA)
   Entry point orchestrator menghubungkan seluruh 8 modul di assets/js/
   ========================================================== */

(function () {
    "use strict";

    function bootstrap() {
        const WebGIS = window.WebGIS;
        if (
            !WebGIS ||
            !WebGIS.AppRouter ||
            !WebGIS.MapInit ||
            !WebGIS.PopupBuilder ||
            !WebGIS.DataLoader ||
            !WebGIS.FilterSearch ||
            !WebGIS.UICharts ||
            !WebGIS.SpatialAnalysis ||
            !WebGIS.ExportReport
        ) {
            console.error("Modul Enterprise WebGIS tidak termuat lengkap.");
            return;
        }

        // 1. Preferensi tema dari localStorage
        const initialTheme = WebGIS.AppRouter.getSavedTheme();

        // 2. Inisialisasi Peta Hero Satelit & Peta Interaktif Leaflet
        WebGIS.MapInit.initMap("map", { theme: initialTheme });

        // 3. Inisialisasi Router 5 Tab, Navbar, Tema, Modal Info, Legend, & Toast
        WebGIS.AppRouter.init(initialTheme);
        const toast = (message, type) => WebGIS.AppRouter.showToast(message, type);
        const navigate = (route, opts) => WebGIS.AppRouter.navigate(route, opts);

        WebGIS.MapInit.setToastHandler(toast);
        WebGIS.MapInit.setFitBoundsHandler(() => {
            WebGIS.MapInit.resetView(WebGIS.DataLoader.getHomeBounds());
        });

        // 4. Inisialisasi Toolbar Filter, Autocomplete, & Slide-over Daftar Lokasi
        WebGIS.FilterSearch.init({
            onOpenList: () => WebGIS.AppRouter.closeDetailPanel()
        });

        // 5. Inisialisasi Beranda KPI Strip & Dashboard Statistik Chart.js
        WebGIS.UICharts.init({
            theme: initialTheme,
            onNavigate: navigate
        });

        // 6. Inisialisasi Analisis Spasial (Choropleth, Buffer, Nearest, Rute OSRM)
        WebGIS.SpatialAnalysis.init({
            theme: initialTheme,
            onToast: toast
        });

        // 7. Inisialisasi Halaman Data & Laporan (Tabel Interaktif + Excel/CSV/PDF/Print)
        WebGIS.ExportReport.init({
            onToast: toast,
            onNavigate: navigate,
            ensureMapVisible: () => WebGIS.AppRouter.ensureMapVisible()
        });

        // 8. Inisialisasi Data Loader (GeoJSON + Toggle Cluster + Batas Administrasi)
        WebGIS.DataLoader.init({
            theme: initialTheme,
            onDataLoaded: payload => {
                WebGIS.FilterSearch.populateOptions(payload.filterOptions, payload.state);
                WebGIS.FilterSearch.syncState(payload.state);
                WebGIS.UICharts.updateStats(payload.stats);
                WebGIS.AppRouter.updateMetadataSummary(payload.stats);
                WebGIS.SpatialAnalysis.onDataReady();
                WebGIS.ExportReport.onDataReady(payload.filterOptions);
            },
            onStateChanged: snapshot => {
                WebGIS.FilterSearch.syncState(snapshot);
            },
            onBoundaryLoaded: () => {
                WebGIS.SpatialAnalysis.onDataReady();
            },
            onShowDetail: feature => {
                WebGIS.AppRouter.openDetailPanel(feature);
            },
            onRouteToFeature: feature => {
                WebGIS.SpatialAnalysis.routeToFeature(feature);
            },
            onNotice: message => {
                WebGIS.AppRouter.showNotice(message);
            }
        });

        // 9. Muat seluruh dataset GeoJSON
        WebGIS.DataLoader.loadAll();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bootstrap);
    } else {
        bootstrap();
    }
})();
