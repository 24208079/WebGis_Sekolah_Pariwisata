/* ==========================================================
   map-init.js (Enterprise 5-Tab SPA)
   - Static Hero Satellite Map (Esri World Imagery, Kota Kotamobagu)
   - Interactive Leaflet Map (preferCanvas + 4 Basemap Gratis tanpa API Key:
     OSM Default, Light Minimal, Satelit, Terrain)
   - Dark Mode via CSS filter pada .leaflet-tile-pane (nonaktif pada Satelit)
   - Floating Controls (Zoom, GPS Locate, Fit Bounds, Fullscreen, Basemap)
   - Fix Leaflet Hidden Container + snug fitBounds ke poligon Kota Kotamobagu
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});

    const CONFIG = {
        center: [0.7340, 124.2995], // Pusat poligon Kota Kotamobagu
        zoom: 13,
        kotamobaguBounds: [
            [0.70979, 124.25202],
            [0.75827, 124.34709]
        ],
        dataUrl: "data/sekolah_pariwisata.geojson",
        boundaryKabupatenUrl: "data/batas_kabupaten.geojson",
        boundaryKecamatanUrl: "data/batas_kecamatan.geojson",
        fieldKategori: "Kategori",
        kecamatanList: [
            "Kotamobagu Utara",
            "Kotamobagu Selatan",
            "Kotamobagu Timur",
            "Kotamobagu Barat"
        ]
    };

    const BASEMAP_ORDER = ["osm", "light", "satellite", "terrain"];
    const BASEMAP_BADGE_NAMES = {
        osm: "OSM",
        light: "Light Minimal",
        satellite: "Satelit",
        terrain: "Terrain"
    };

    let heroMapInstance = null;
    let mapInstance = null;
    let basemapLayers = {};
    let currentBasemapKey = "osm";
    let userLocationLayer = null;
    let lastUserLocation = null;
    let toastHandler = null;
    let fitBoundsHandler = null;
    const basemapListeners = [];
    const userLocationListeners = [];

    const dom = {};

    function emitToast(message, type) {
        if (typeof toastHandler === "function") {
            toastHandler(message, type || "info");
        }
    }

    function cacheDom() {
        dom.mapEl = document.getElementById("map");
        dom.btnZoomIn = document.getElementById("btnZoomIn");
        dom.btnZoomOut = document.getElementById("btnZoomOut");
        dom.btnLocateMe = document.getElementById("btnLocateMe");
        dom.btnFitBounds = document.getElementById("btnFitBounds");
        dom.btnFullscreen = document.getElementById("btnFullscreen");
        dom.btnBasemapMenu = document.getElementById("btnBasemapMenu");
        dom.basemapPopover = document.getElementById("basemapPopover");
        dom.basemapOpts = Array.from(document.querySelectorAll(".basemap-opt[data-basemap]"));
        dom.basemapBadgeBtn = document.getElementById("basemapBadgeBtn");
        dom.basemapBadgeLabel = document.getElementById("basemapBadgeLabel");
        dom.mapStage = document.getElementById("mapStage");
    }

    function initHeroSatelliteMap() {
        const heroEl = document.getElementById("heroMap");
        if (!heroEl || typeof L === "undefined") return;

        heroMapInstance = L.map(heroEl, {
            center: CONFIG.center,
            zoom: 13,
            zoomControl: false,
            attributionControl: false,
            dragging: false,
            scrollWheelZoom: false,
            doubleClickZoom: false,
            boxZoom: false,
            keyboard: false,
            touchZoom: false,
            preferCanvas: true
        });

        L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
            {
                maxZoom: 18,
                crossOrigin: true
            }
        ).addTo(heroMapInstance);
    }

    function createBasemapLayers() {
        // 1. OSM (Default)
        const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            crossOrigin: true,
            attribution: "&copy; OpenStreetMap contributors"
        });

        // 2. Light Minimal (Esri World Light Gray Base — gratis tanpa API key)
        const light = L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
            {
                maxZoom: 16,
                crossOrigin: true,
                attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ"
            }
        );

        // 3. Satelit (Esri World Imagery — gratis tanpa API key)
        const satellite = L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
            {
                maxZoom: 19,
                crossOrigin: true,
                attribution: "Tiles &copy; Esri World Imagery"
            }
        );

        // 4. Terrain (OpenTopoMap — gratis tanpa API key)
        const terrain = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
            maxZoom: 17,
            crossOrigin: true,
            attribution: "&copy; OpenStreetMap | &copy; OpenTopoMap (CC-BY-SA)"
        });

        basemapLayers = { osm, light, satellite, terrain };
    }

    function updateBasemapUI(key) {
        // Tandai data-basemap pada #map agar CSS Dark Mode filter otomatis nonaktif saat Satelit
        if (dom.mapEl) {
            dom.mapEl.setAttribute("data-basemap", key);
        }
        if (dom.basemapBadgeLabel) {
            dom.basemapBadgeLabel.textContent = BASEMAP_BADGE_NAMES[key] || key;
        }
        dom.basemapOpts.forEach(btn => {
            const active = btn.dataset.basemap === key;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-checked", String(active));
        });
    }

    function notifyBasemapChange(key) {
        updateBasemapUI(key);
        basemapListeners.forEach(fn => {
            try {
                fn(key);
            } catch (err) {
                console.error("Error listener basemap:", err);
            }
        });
    }

    function closeBasemapPopover() {
        if (dom.basemapPopover) dom.basemapPopover.hidden = true;
        if (dom.btnBasemapMenu) dom.btnBasemapMenu.setAttribute("aria-expanded", "false");
    }

    function buildUserLocationPopup(latlng, accuracyMeters) {
        const wrap = document.createElement("div");
        wrap.className = "wg-popup";

        const badges = document.createElement("div");
        badges.className = "wg-popup__badges";
        const badge = document.createElement("span");
        badge.className = "tag tag--blue";
        badge.textContent = "GPS Aktif";
        badges.appendChild(badge);
        wrap.appendChild(badges);

        const title = document.createElement("h3");
        title.className = "wg-popup__title";
        title.textContent = "Lokasi Anda Saat Ini";
        wrap.appendChild(title);

        const meta = document.createElement("div");
        meta.className = "wg-popup__meta";

        const row1 = document.createElement("div");
        row1.className = "wg-popup__row mono";
        row1.textContent = latlng.lat.toFixed(6) + ", " + latlng.lng.toFixed(6);

        const row2 = document.createElement("div");
        row2.className = "wg-popup__row";
        row2.textContent = "Akurasi: \u00B1" + Math.round(accuracyMeters) + " meter";

        meta.appendChild(row1);
        meta.appendChild(row2);
        wrap.appendChild(meta);
        return wrap;
    }

    function createUserLocationIcon() {
        const pin = document.createElement("div");
        pin.className = "user-location-pin";
        const pulse = document.createElement("span");
        pulse.className = "user-location-pin__pulse";
        const core = document.createElement("span");
        core.className = "user-location-pin__core";
        pin.appendChild(pulse);
        pin.appendChild(core);

        return L.divIcon({
            className: "user-location-icon",
            html: pin,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
            popupAnchor: [0, -12]
        });
    }

    function locateUser() {
        if (!mapInstance) return;
        if (!global.navigator || !global.navigator.geolocation) {
            emitToast("Browser atau perangkat ini tidak mendukung Geolocation (GPS).", "error");
            return;
        }
        if (dom.btnLocateMe) dom.btnLocateMe.classList.add("is-locating");
        emitToast("Mendeteksi lokasi perangkat Anda...", "info");
        mapInstance.locate({
            setView: false,
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 30000
        });
    }

    function toggleFullscreen() {
        const target = dom.mapStage || (mapInstance && mapInstance.getContainer());
        if (!target) return;

        if (!document.fullscreenElement) {
            if (target.requestFullscreen) {
                target
                    .requestFullscreen()
                    .then(() => invalidateSize(true))
                    .catch(() => emitToast("Mode layar penuh diblokir oleh browser.", "warn"));
            }
        } else if (document.exitFullscreen) {
            document
                .exitFullscreen()
                .then(() => invalidateSize(true))
                .catch(() => {});
        }
    }

    function bindFloatingControls() {
        if (dom.btnZoomIn) {
            dom.btnZoomIn.addEventListener("click", () => mapInstance && mapInstance.zoomIn());
        }
        if (dom.btnZoomOut) {
            dom.btnZoomOut.addEventListener("click", () => mapInstance && mapInstance.zoomOut());
        }
        if (dom.btnLocateMe) {
            dom.btnLocateMe.addEventListener("click", locateUser);
        }
        if (dom.btnFitBounds) {
            dom.btnFitBounds.addEventListener("click", () => {
                if (typeof fitBoundsHandler === "function") {
                    fitBoundsHandler();
                } else {
                    resetView(null);
                }
            });
        }
        if (dom.btnFullscreen) {
            dom.btnFullscreen.addEventListener("click", toggleFullscreen);
        }

        if (dom.btnBasemapMenu && dom.basemapPopover) {
            dom.btnBasemapMenu.addEventListener("click", e => {
                e.stopPropagation();
                const willOpen = dom.basemapPopover.hidden;
                dom.basemapPopover.hidden = !willOpen;
                dom.btnBasemapMenu.setAttribute("aria-expanded", String(willOpen));
            });
        }

        dom.basemapOpts.forEach(btn => {
            btn.addEventListener("click", () => {
                setBasemap(btn.dataset.basemap);
                closeBasemapPopover();
            });
        });

        // Klik cepat Basemap Badge di kiri bawah untuk berganti di antara 4 basemap gratis
        if (dom.basemapBadgeBtn) {
            dom.basemapBadgeBtn.addEventListener("click", () => {
                const idx = BASEMAP_ORDER.indexOf(currentBasemapKey);
                const nextKey = BASEMAP_ORDER[(idx + 1) % BASEMAP_ORDER.length];
                setBasemap(nextKey);
            });
        }

        document.addEventListener("click", e => {
            if (
                dom.basemapPopover &&
                !dom.basemapPopover.hidden &&
                !dom.basemapPopover.contains(e.target) &&
                e.target !== dom.btnBasemapMenu
            ) {
                closeBasemapPopover();
            }
        });

        document.addEventListener("fullscreenchange", () => invalidateSize(true));
    }

    function bindGeolocationEvents() {
        userLocationLayer = L.layerGroup().addTo(mapInstance);

        mapInstance.on("locationfound", event => {
            if (dom.btnLocateMe) {
                dom.btnLocateMe.classList.remove("is-locating");
                dom.btnLocateMe.classList.add("is-located");
            }

            userLocationLayer.clearLayers();
            const accuracy = Number.isFinite(event.accuracy) ? event.accuracy : 50;
            lastUserLocation = {
                lat: event.latlng.lat,
                lng: event.latlng.lng,
                accuracy
            };

            L.circle(event.latlng, {
                radius: accuracy,
                color: "#2563EB",
                fillColor: "#60A5FA",
                fillOpacity: 0.16,
                weight: 1.5
            }).addTo(userLocationLayer);

            const marker = L.marker(event.latlng, {
                icon: createUserLocationIcon(),
                zIndexOffset: 500
            }).addTo(userLocationLayer);

            marker.bindPopup(buildUserLocationPopup(event.latlng, accuracy), {
                className: "wg-leaflet-popup",
                maxWidth: 260
            });

            mapInstance.flyTo(event.latlng, Math.max(mapInstance.getZoom(), 15), { duration: 0.9 });
            marker.openPopup();

            userLocationListeners.forEach(fn => {
                try {
                    fn({ ...lastUserLocation });
                } catch (err) {
                    console.error("Error listener lokasi pengguna:", err);
                }
            });

            emitToast(
                "Lokasi Anda ditemukan (akurasi \u00B1" + Math.round(accuracy) + " m).",
                "success"
            );
        });

        mapInstance.on("locationerror", event => {
            if (dom.btnLocateMe) dom.btnLocateMe.classList.remove("is-locating");

            let msg = "Lokasi perangkat tidak dapat dideteksi saat ini.";
            if (event && event.code === 1) {
                msg = "Izin lokasi ditolak browser. Aktifkan izin lokasi untuk menggunakan fitur GPS.";
            } else if (event && event.code === 2) {
                msg = "Sinyal GPS atau lokasi perangkat tidak tersedia saat ini.";
            } else if (event && event.code === 3) {
                msg = "Pencarian lokasi habis waktu (timeout). Silakan coba lagi.";
            }
            emitToast(msg, "error");
        });
    }

    function initMap(containerId, options) {
        const opts = options || {};
        if (typeof opts.onToast === "function") toastHandler = opts.onToast;

        cacheDom();
        initHeroSatelliteMap();

        mapInstance = L.map(containerId, {
            zoomControl: false,
            preferCanvas: true
        }).setView(CONFIG.center, CONFIG.zoom);

        // Pane khusus batas administrasi agar selalu di bawah titik marker
        mapInstance.createPane("batas");
        mapInstance.getPane("batas").style.zIndex = 350;

        // Default basemap = OpenStreetMap (OSM) — Dark Mode ditangani via CSS filter pada .leaflet-tile-pane
        createBasemapLayers();
        currentBasemapKey = "osm";
        basemapLayers.osm.addTo(mapInstance);
        updateBasemapUI("osm");

        bindGeolocationEvents();
        bindFloatingControls();

        return mapInstance;
    }

    function setBasemap(key) {
        if (!mapInstance || !basemapLayers[key]) return;
        Object.keys(basemapLayers).forEach(k => {
            if (k !== key && mapInstance.hasLayer(basemapLayers[k])) {
                mapInstance.removeLayer(basemapLayers[k]);
            }
        });
        if (!mapInstance.hasLayer(basemapLayers[key])) {
            basemapLayers[key].addTo(mapInstance);
        }
        currentBasemapKey = key;
        notifyBasemapChange(key);
    }

    function syncBasemapWithTheme() {
        // Dark Mode menggunakan CSS filter pada #map:not([data-basemap="satellite"]) .leaflet-tile-pane,
        // sehingga basemap pilihan pengguna (OSM / Light Minimal / Terrain / Satelit) tetap terjaga.
        updateBasemapUI(currentBasemapKey);
    }

    function reparentMapTo(slotElementId) {
        const slot = document.getElementById(slotElementId);
        const stage = dom.mapStage || document.getElementById("mapStage");
        if (!slot || !stage) return;
        if (stage.parentElement !== slot) {
            slot.appendChild(stage);
        }
        invalidateSize(true);
    }

    function invalidateSize(thorough) {
        if (!mapInstance) return;
        const run = () => {
            if (mapInstance) mapInstance.invalidateSize({ animate: false });
        };

        if (typeof global.requestAnimationFrame === "function") {
            global.requestAnimationFrame(run);
        } else {
            run();
        }

        setTimeout(run, 100);
        if (thorough) {
            setTimeout(run, 260);
        }
    }

    function invalidateHeroMap() {
        if (!heroMapInstance) return;
        if (typeof global.requestAnimationFrame === "function") {
            global.requestAnimationFrame(() => heroMapInstance.invalidateSize());
        }
        setTimeout(() => heroMapInstance && heroMapInstance.invalidateSize(), 100);
    }

    function isMapVisible() {
        if (!mapInstance || typeof mapInstance.getSize !== "function") return true;
        const sz = mapInstance.getSize();
        return Boolean(sz && sz.x > 0 && sz.y > 0);
    }

    function resetView(bounds) {
        if (!mapInstance) return;
        if (!isMapVisible()) return;

        const targetBounds =
            bounds && bounds.isValid && bounds.isValid()
                ? bounds
                : L.latLngBounds(CONFIG.kotamobaguBounds);

        mapInstance.fitBounds(targetBounds, {
            padding: [18, 18],
            maxZoom: 15,
            animate: false
        });
    }

    WebGIS.MapInit = {
        CONFIG,
        initMap,
        getMap: () => mapInstance,
        setBasemap,
        syncBasemapWithTheme,
        getCurrentBasemapKey: () => currentBasemapKey,
        onBasemapChange: cb => typeof cb === "function" && basemapListeners.push(cb),
        locateUser,
        getUserLocation: () => (lastUserLocation ? { ...lastUserLocation } : null),
        onUserLocationFound: cb => typeof cb === "function" && userLocationListeners.push(cb),
        setToastHandler: fn => { if (typeof fn === "function") toastHandler = fn; },
        setFitBoundsHandler: fn => { if (typeof fn === "function") fitBoundsHandler = fn; },
        reparentMapTo,
        invalidateSize,
        invalidateHeroMap,
        isMapVisible,
        resetView
    };
})(window);
