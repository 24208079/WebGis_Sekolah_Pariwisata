/* ==========================================================
   data-loader.js (Enterprise 5-Tab SPA)
   - Memuat & memvalidasi GeoJSON (68 titik + batas kecamatan/kota)
   - Toggle Real-time Leaflet.markercluster (#1E293B border putih 2.5px)
   - Filter Multi-Kriteria (Kategori, Subkategori, Kecamatan, Pencarian)
   - Hook Choropleth & Komputasi Statistik Dinamis
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});

    const EDUCATION_LEVEL_ORDER = [
        "Sekolah Dasar",
        "Madrasah Ibtidaiyah",
        "Sekolah Menengah Pertama",
        "Madrasah Tsanawiyah",
        "Sekolah Menengah Atas",
        "Sekolah Menengah Kejuruan",
        "Perguruan Tinggi"
    ];

    function makeIcon(file) {
        return L.icon({
            iconUrl: "assets/icons/" + file,
            iconSize: [30, 38],
            iconAnchor: [15, 38],
            popupAnchor: [0, -34],
            tooltipAnchor: [14, -22]
        });
    }

    const ICONS = {
        Sekolah: makeIcon("sekolah.svg"),
        Pariwisata: makeIcon("pariwisata.svg"),
        Lainnya: makeIcon("lainnya.svg")
    };

    let mapRef = null;
    let currentTheme = "light";

    let allFeatures = [];
    let filteredFeatures = [];
    let homeBounds = null;
    let kotamobaguPolygonBounds = null;
    let metadataInfo = null;
    let totalCounts = { total: 0, Sekolah: 0, Pariwisata: 0 };

    // Container titik: mode Cluster ON vs Cluster OFF (bebas duplikasi)
    let clusterLayer = null;
    let plainLayer = null;

    const boundaries = {
        kecamatan: null,
        kabupaten: null
    };

    let kecamatanGeoJSON = null;
    let customKecStyleProvider = null;
    let customKecTooltipProvider = null;

    const boundaryAvailable = {
        kecamatan: false,
        kabupaten: false
    };

    const kecamatanBoundsMap = {};
    const markerIndex = new Map();

    const state = {
        categoryFilter: "Semua", // "Semua" | "Sekolah" | "Pariwisata"
        kecamatanFilter: "Semua",
        subKategoriFilter: "Semua",
        searchQuery: "",
        clusterEnabled: true,
        layerVisible: {
            kecamatan: true,
            kabupaten: true
        },
        visibleCounts: {
            total: 0,
            Sekolah: 0,
            Pariwisata: 0
        }
    };

    const callbacks = {
        onDataLoaded: null,
        onStateChanged: null,
        onShowDetail: null,
        onRouteToFeature: null,
        onNotice: null,
        onBoundaryLoaded: null
    };

    function createEnterpriseClusterGroup() {
        if (typeof L.markerClusterGroup === "function") {
            return L.markerClusterGroup({
                maxClusterRadius: 48,
                showCoverageOnHover: false,
                spiderfyOnMaxZoom: true,
                zoomToBoundsOnClick: true,
                animate: true,
                animateAddingMarkers: false,
                iconCreateFunction: function (cluster) {
                    const count = cluster.getChildCount();
                    const size = count >= 25 ? 46 : count >= 10 ? 40 : 34;

                    const el = document.createElement("div");
                    el.className = "wg-cluster";
                    el.textContent = String(count);

                    return L.divIcon({
                        html: el,
                        className: "wg-cluster-icon",
                        iconSize: L.point(size, size)
                    });
                }
            });
        }
        return L.layerGroup();
    }

    function isValidPoint(feature) {
        const g = feature && feature.geometry;
        return Boolean(
            g &&
            g.type === "Point" &&
            Array.isArray(g.coordinates) &&
            g.coordinates.length >= 2 &&
            Number.isFinite(Number(g.coordinates[0])) &&
            Number.isFinite(Number(g.coordinates[1]))
        );
    }

    function emitStateChange() {
        if (typeof callbacks.onStateChanged === "function") {
            callbacks.onStateChanged(getStateSnapshot());
        }
    }

    function emitNotice(message) {
        if (typeof callbacks.onNotice === "function") {
            callbacks.onNotice(message);
        }
    }

    function getKecamatanStyle(feature, theme) {
        const props = (feature && feature.properties) || {};
        const isKotamobagu = props.WADMKK === "Kota Kotamobagu";
        const isDark = theme === "dark";

        if (isKotamobagu) {
            return {
                color: isDark ? "#34D399" : "#059669",
                weight: 1.8,
                opacity: 0.9,
                dashArray: "5 5",
                fillColor: "#10B981",
                fillOpacity: isDark ? 0.07 : 0.04
            };
        }

        return {
            color: isDark ? "#475569" : "#94A3B8",
            weight: 1,
            opacity: 0.45,
            dashArray: "4 4",
            fillOpacity: 0
        };
    }

    function getKabupatenStyle(theme) {
        const isDark = theme === "dark";
        return {
            color: isDark ? "#CBD5E1" : "#334155",
            weight: 2.2,
            opacity: 0.85,
            fillOpacity: 0
        };
    }

    function resolveKecamatanStyle(feature, isHover) {
        if (typeof customKecStyleProvider === "function") {
            return customKecStyleProvider(feature, currentTheme, Boolean(isHover));
        }
        const base = getKecamatanStyle(feature, currentTheme);
        if (isHover && feature && feature.properties && feature.properties.WADMKK === "Kota Kotamobagu") {
            return {
                ...base,
                weight: 2.8,
                fillOpacity: currentTheme === "dark" ? 0.18 : 0.12
            };
        }
        return base;
    }

    function createMarker(feature) {
        const PB = WebGIS.PopupBuilder;
        const props = feature.properties;
        const category = props._kat;
        const lng = Number(feature.geometry.coordinates[0]);
        const lat = Number(feature.geometry.coordinates[1]);

        const marker = L.marker([lat, lng], {
            icon: ICONS[category] || ICONS.Lainnya
        });

        const popupNode = PB.createPopupContent(feature, {
            onShowDetail: feat => {
                if (typeof callbacks.onShowDetail === "function") {
                    callbacks.onShowDetail(feat);
                }
            },
            onRouteToFeature: feat => {
                if (typeof callbacks.onRouteToFeature === "function") {
                    callbacks.onRouteToFeature(feat);
                }
            }
        });

        marker.bindPopup(popupNode, {
            maxWidth: 310,
            minWidth: 260,
            className: "wg-leaflet-popup"
        });

        const nama = PB.pick(props, "Nama_Objek", "NAMA_OBJ") || "Tidak tersedia";
        marker.bindTooltip(nama, { direction: "top", offset: [0, -14] });
        return marker;
    }

    function featureMatchesQuery(feature, normalizedQuery) {
        if (!normalizedQuery) return true;
        const PB = WebGIS.PopupBuilder;
        const props = feature.properties || {};
        const searchable = [
            PB.pick(props, "Nama_Objek", "NAMA_OBJ") || "",
            PB.pick(props, "Sub_Katego", "SUB_KAT") || "",
            PB.pick(props, "Alamat", "ALAMAT") || "",
            PB.pick(props, "Desa_Kel", "DESA_KEL") || "",
            PB.pick(props, "Kecamatan", "KECAMATAN") || "",
            PB.pick(props, "ID") || ""
        ]
            .join(" ")
            .toLowerCase();
        return searchable.includes(normalizedQuery);
    }

    function syncLayersOnMap() {
        if (!mapRef) return;

        // Sinkronisasi Cluster ON vs OFF
        if (state.clusterEnabled) {
            if (plainLayer && mapRef.hasLayer(plainLayer)) mapRef.removeLayer(plainLayer);
            if (clusterLayer && !mapRef.hasLayer(clusterLayer)) mapRef.addLayer(clusterLayer);
        } else {
            if (clusterLayer && mapRef.hasLayer(clusterLayer)) mapRef.removeLayer(clusterLayer);
            if (plainLayer && !mapRef.hasLayer(plainLayer)) mapRef.addLayer(plainLayer);
        }

        if (boundaries.kecamatan) {
            if (state.layerVisible.kecamatan && !mapRef.hasLayer(boundaries.kecamatan)) {
                mapRef.addLayer(boundaries.kecamatan);
            } else if (!state.layerVisible.kecamatan && mapRef.hasLayer(boundaries.kecamatan)) {
                mapRef.removeLayer(boundaries.kecamatan);
            }
        }

        if (boundaries.kabupaten) {
            if (state.layerVisible.kabupaten && !mapRef.hasLayer(boundaries.kabupaten)) {
                mapRef.addLayer(boundaries.kabupaten);
            } else if (!state.layerVisible.kabupaten && mapRef.hasLayer(boundaries.kabupaten)) {
                mapRef.removeLayer(boundaries.kabupaten);
            }
        }
    }

    function renderMarkers() {
        const PB = WebGIS.PopupBuilder;

        if (clusterLayer) clusterLayer.clearLayers();
        if (plainLayer) plainLayer.clearLayers();
        markerIndex.clear();
        filteredFeatures = [];

        const markersBatch = [];
        const query = state.searchQuery.trim().toLowerCase();
        let visibleSekolah = 0;
        let visiblePariwisata = 0;

        allFeatures.forEach(feature => {
            const props = feature.properties;
            const category = props._kat;

            const matchCat = state.categoryFilter === "Semua" || category === state.categoryFilter;
            const matchKec =
                state.kecamatanFilter === "Semua" ||
                PB.pick(props, "Kecamatan", "KECAMATAN") === state.kecamatanFilter;
            const subKat = PB.pick(props, "Sub_Katego", "SUB_KAT") || "";
            const matchSub =
                state.subKategoriFilter === "Semua" || subKat === state.subKategoriFilter;
            const matchSearch = featureMatchesQuery(feature, query);

            if (matchCat && matchKec && matchSub && matchSearch) {
                const marker = createMarker(feature);
                markersBatch.push(marker);
                markerIndex.set(feature, marker);
                filteredFeatures.push(feature);

                if (category === "Sekolah") visibleSekolah++;
                else if (category === "Pariwisata") visiblePariwisata++;
            }
        });

        if (state.clusterEnabled && clusterLayer) {
            if (typeof clusterLayer.addLayers === "function") {
                clusterLayer.addLayers(markersBatch);
            } else {
                markersBatch.forEach(m => clusterLayer.addLayer(m));
            }
        } else if (plainLayer) {
            markersBatch.forEach(m => plainLayer.addLayer(m));
        }

        state.visibleCounts = {
            total: filteredFeatures.length,
            Sekolah: visibleSekolah,
            Pariwisata: visiblePariwisata
        };

        syncLayersOnMap();
        emitStateChange();
    }

    function getFilterOptions() {
        const PB = WebGIS.PopupBuilder;
        const kecCounts = {};
        const subByCategory = { Sekolah: {}, Pariwisata: {} };

        allFeatures.forEach(feature => {
            const props = feature.properties || {};
            const cat = props._kat;
            const kec = PB.pick(props, "Kecamatan", "KECAMATAN");
            const sub = PB.pick(props, "Sub_Katego", "SUB_KAT");

            if (kec) kecCounts[kec] = (kecCounts[kec] || 0) + 1;
            if (sub && (cat === "Sekolah" || cat === "Pariwisata")) {
                subByCategory[cat][sub] = (subByCategory[cat][sub] || 0) + 1;
            }
        });

        const kecamatanOptions = Object.keys(kecCounts)
            .sort((a, b) => a.localeCompare(b, "id"))
            .map(name => ({ value: name, count: kecCounts[name] }));

        const sekolahSubs = Object.keys(subByCategory.Sekolah)
            .sort((a, b) => {
                const ia = EDUCATION_LEVEL_ORDER.indexOf(a);
                const ib = EDUCATION_LEVEL_ORDER.indexOf(b);
                if (ia !== -1 && ib !== -1) return ia - ib;
                if (ia !== -1) return -1;
                if (ib !== -1) return 1;
                return a.localeCompare(b, "id");
            })
            .map(name => ({ value: name, count: subByCategory.Sekolah[name] }));

        const pariwisataSubs = Object.keys(subByCategory.Pariwisata)
            .sort(
                (a, b) =>
                    subByCategory.Pariwisata[b] - subByCategory.Pariwisata[a] ||
                    a.localeCompare(b, "id")
            )
            .map(name => ({ value: name, count: subByCategory.Pariwisata[name] }));

        return {
            kecamatan: kecamatanOptions,
            subKategori: {
                Sekolah: sekolahSubs,
                Pariwisata: pariwisataSubs
            }
        };
    }

    function validateSubKategoriForCategory(targetCategory) {
        if (state.subKategoriFilter === "Semua") return;
        if (targetCategory !== "Sekolah" && targetCategory !== "Pariwisata") return;

        const opts = getFilterOptions();
        const allowed = opts.subKategori[targetCategory].map(item => item.value);
        if (!allowed.includes(state.subKategoriFilter)) {
            state.subKategoriFilter = "Semua";
        }
    }

    function computeStatistics() {
        const PB = WebGIS.PopupBuilder;
        const baseKecamatan = WebGIS.MapInit.CONFIG.kecamatanList.slice();
        const kecamatanMap = {};

        baseKecamatan.forEach(kec => {
            kecamatanMap[kec] = { kecamatan: kec, sekolah: 0, pariwisata: 0, total: 0 };
        });

        const pariwisataSubCounts = {};
        let totalSekolah = 0;
        let totalPariwisata = 0;

        allFeatures.forEach(feature => {
            const props = feature.properties;
            const cat = props._kat;
            const kec = PB.pick(props, "Kecamatan", "KECAMATAN") || "Lainnya";

            if (!kecamatanMap[kec]) {
                kecamatanMap[kec] = { kecamatan: kec, sekolah: 0, pariwisata: 0, total: 0 };
                baseKecamatan.push(kec);
            }

            if (cat === "Sekolah") {
                totalSekolah++;
                kecamatanMap[kec].sekolah++;
                kecamatanMap[kec].total++;
            } else if (cat === "Pariwisata") {
                totalPariwisata++;
                kecamatanMap[kec].pariwisata++;
                kecamatanMap[kec].total++;

                const sub = PB.pick(props, "Sub_Katego", "SUB_KAT") || "Lainnya";
                pariwisataSubCounts[sub] = (pariwisataSubCounts[sub] || 0) + 1;
            } else {
                kecamatanMap[kec].total++;
            }
        });

        const sekolahByKecamatan = baseKecamatan.map(k => kecamatanMap[k].sekolah);
        const pariwisataByKecamatan = baseKecamatan.map(k => kecamatanMap[k].pariwisata);

        const pariwisataBySubCategory = Object.keys(pariwisataSubCounts)
            .map(label => ({ label, count: pariwisataSubCounts[label] }))
            .sort((a, b) => b.count - a.count);

        const kecamatanRanking = baseKecamatan
            .map(k => ({ ...kecamatanMap[k] }))
            .sort((a, b) => b.total - a.total || b.sekolah - a.sekolah)
            .map((item, idx) => ({ ...item, rank: idx + 1 }));

        return {
            total: allFeatures.length,
            totalSekolah,
            totalPariwisata,
            kecamatanCount: baseKecamatan.length,
            kecamatanOrder: baseKecamatan,
            kecamatanMap,
            sekolahByKecamatan,
            pariwisataByKecamatan,
            pariwisataBySubCategory,
            kecamatanRanking
        };
    }

    function refreshBoundaryTooltips() {
        if (!boundaries.kecamatan) return;
        const stats = computeStatistics();

        boundaries.kecamatan.eachLayer(layer => {
            const feature = layer.feature;
            const props = (feature && feature.properties) || {};
            const name = props.NAMOBJ || props.NAMA || props.WADMKC || props.nama;
            if (!name) return;

            if (typeof customKecTooltipProvider === "function") {
                const customTip = customKecTooltipProvider(feature);
                if (customTip) {
                    layer.unbindTooltip();
                    layer.bindTooltip(customTip, { sticky: true });
                    return;
                }
            }

            const kStat = stats.kecamatanMap[name];
            if (props.WADMKK === "Kota Kotamobagu" && kStat) {
                layer.unbindTooltip();
                layer.bindTooltip(
                    "Kec. " + name + " (" + kStat.sekolah + " Sekolah, " + kStat.pariwisata + " Pariwisata)",
                    { sticky: true }
                );
            } else {
                layer.unbindTooltip();
                layer.bindTooltip(
                    props.WADMKK ? name + " (" + props.WADMKK + ")" : String(name),
                    { sticky: true }
                );
            }
        });
    }

    function loadPrimaryGeoJSON() {
        const config = WebGIS.MapInit.CONFIG;
        const PB = WebGIS.PopupBuilder;

        return fetch(config.dataUrl)
            .then(response => {
                if (!response.ok) throw new Error("Gagal memuat GeoJSON (" + response.status + ")");
                return response.json();
            })
            .then(data => {
                const rawFeatures = Array.isArray(data.features) ? data.features : [];
                allFeatures = rawFeatures.filter(isValidPoint);

                let countS = 0;
                let countP = 0;
                allFeatures.forEach(f => {
                    f.properties = f.properties || {};
                    f.properties._kat = PB.normalizeCategory(f.properties[config.fieldKategori]);
                    if (f.properties._kat === "Sekolah") countS++;
                    else if (f.properties._kat === "Pariwisata") countP++;
                });

                totalCounts = { total: allFeatures.length, Sekolah: countS, Pariwisata: countP };

                if (data.metadata) metadataInfo = data.metadata;

                if (allFeatures.length > 0 && !kotamobaguPolygonBounds) {
                    const pts = allFeatures.map(f => [
                        Number(f.geometry.coordinates[1]),
                        Number(f.geometry.coordinates[0])
                    ]);
                    homeBounds = L.latLngBounds(pts);
                    WebGIS.MapInit.resetView(homeBounds);
                }

                renderMarkers();
                refreshBoundaryTooltips();

                if (typeof callbacks.onDataLoaded === "function") {
                    callbacks.onDataLoaded({
                        stats: computeStatistics(),
                        filterOptions: getFilterOptions(),
                        metadata: metadataInfo,
                        state: getStateSnapshot()
                    });
                }
            })
            .catch(error => {
                console.error("Kesalahan memuat data GeoJSON:", error);
                emitNotice(
                    "Data GeoJSON gagal dimuat. Pastikan file data/sekolah_pariwisata.geojson tersedia dan aplikasi dijalankan melalui server lokal (Live Server / HTTP Server)."
                );
            });
    }

    function loadBoundaries() {
        const config = WebGIS.MapInit.CONFIG;

        const kecPromise = fetch(config.boundaryKecamatanUrl)
            .then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
            .then(data => {
                kecamatanGeoJSON = data;
                const kecKotamobaguBounds = L.latLngBounds([]);
                const layer = L.geoJSON(data, {
                    pane: "batas",
                    style: feature => resolveKecamatanStyle(feature, false),
                    onEachFeature: (feature, lyr) => {
                        const props = feature.properties || {};
                        const name = props.NAMOBJ || props.NAMA || props.WADMKC || props.nama;
                        if (props.WADMKK === "Kota Kotamobagu" && name) {
                            const b = lyr.getBounds();
                            kecamatanBoundsMap[name] = b;
                            if (b && b.isValid && b.isValid()) kecKotamobaguBounds.extend(b);
                            lyr.on("mouseover", () => lyr.setStyle(resolveKecamatanStyle(feature, true)));
                            lyr.on("mouseout", () => lyr.setStyle(resolveKecamatanStyle(feature, false)));
                        }
                        if (name) lyr.bindTooltip(String(name), { sticky: true });
                    }
                });

                if (kecKotamobaguBounds.isValid && kecKotamobaguBounds.isValid() && !kotamobaguPolygonBounds) {
                    kotamobaguPolygonBounds = kecKotamobaguBounds;
                    homeBounds = kotamobaguPolygonBounds;
                }

                boundaries.kecamatan = layer;
                boundaryAvailable.kecamatan = true;
                if (state.layerVisible.kecamatan && mapRef) layer.addTo(mapRef);
                refreshBoundaryTooltips();
                return layer;
            })
            .catch(() => null);

        const kabPromise = fetch(config.boundaryKabupatenUrl)
            .then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
            .then(data => {
                const layer = L.geoJSON(data, {
                    pane: "batas",
                    style: () => getKabupatenStyle(currentTheme),
                    onEachFeature: (feature, lyr) => {
                        const props = feature.properties || {};
                        const name = props.NAMOBJ || props.WADMKK || props.NAMA || props.nama;
                        if (props.NAMOBJ === "Kota Kotamobagu" || props.WADMKK === "Kota Kotamobagu") {
                            const b = lyr.getBounds();
                            if (b && b.isValid && b.isValid()) {
                                kotamobaguPolygonBounds = b;
                                homeBounds = b;
                            }
                        }
                        if (name) lyr.bindTooltip(String(name), { sticky: true });
                    }
                });

                boundaries.kabupaten = layer;
                boundaryAvailable.kabupaten = true;
                if (state.layerVisible.kabupaten && mapRef) layer.addTo(mapRef);
                return layer;
            })
            .catch(() => null);

        return Promise.all([kecPromise, kabPromise]).then(() => {
            if (kotamobaguPolygonBounds) {
                WebGIS.MapInit.resetView(kotamobaguPolygonBounds);
            }
            if (typeof callbacks.onBoundaryLoaded === "function") {
                callbacks.onBoundaryLoaded({ ...boundaryAvailable });
            }
            emitStateChange();
        });
    }

    function init(options) {
        const opts = options || {};
        mapRef = WebGIS.MapInit.getMap();
        currentTheme = opts.theme === "dark" ? "dark" : "light";

        Object.keys(callbacks).forEach(key => {
            if (typeof opts[key] === "function") callbacks[key] = opts[key];
        });

        clusterLayer = createEnterpriseClusterGroup();
        plainLayer = L.layerGroup();

        clusterLayer.addTo(mapRef);
    }

    function loadAll() {
        return Promise.all([loadPrimaryGeoJSON(), loadBoundaries()]);
    }

    function setClusterEnabled(enabled) {
        const next = Boolean(enabled);
        if (state.clusterEnabled === next) return;
        state.clusterEnabled = next;
        renderMarkers();
    }

    function setCategoryFilter(category, options) {
        const opts = options || {};
        state.categoryFilter =
            category === "Sekolah" || category === "Pariwisata" ? category : "Semua";
        validateSubKategoriForCategory(state.categoryFilter);
        renderMarkers();
        if (opts.fitVisible) fitToVisibleMarkers();
    }

    function setKecamatanFilter(kecamatan, options) {
        const opts = options || {};
        state.kecamatanFilter = kecamatan || "Semua";
        renderMarkers();
        if (opts.zoomToKecamatan) {
            if (state.kecamatanFilter === "Semua") WebGIS.MapInit.resetView(homeBounds);
            else focusKecamatan(state.kecamatanFilter);
        }
    }

    function setSubKategoriFilter(subKat, options) {
        const opts = options || {};
        state.subKategoriFilter = subKat || "Semua";
        renderMarkers();
        if (opts.fitVisible && state.subKategoriFilter !== "Semua") fitToVisibleMarkers();
    }

    function setSearchQuery(query) {
        state.searchQuery = String(query || "");
        renderMarkers();
    }

    function setBoundaryVisibility(key, visible) {
        if (!(key in state.layerVisible)) return;
        state.layerVisible[key] = Boolean(visible);
        syncLayersOnMap();
        emitStateChange();
    }

    function resetFilters() {
        state.categoryFilter = "Semua";
        state.kecamatanFilter = "Semua";
        state.subKategoriFilter = "Semua";
        state.searchQuery = "";
        renderMarkers();
        WebGIS.MapInit.resetView(homeBounds);
    }

    function fitToVisibleMarkers() {
        if (!mapRef) return;
        const coords = filteredFeatures
            .map(f => WebGIS.PopupBuilder.getLatLng(f))
            .filter(Boolean)
            .map(ll => [ll.lat, ll.lng]);

        if (coords.length === 1) {
            mapRef.flyTo(coords[0], 16, { duration: 0.65 });
        } else if (coords.length > 1) {
            mapRef.fitBounds(L.latLngBounds(coords), { padding: [44, 44], maxZoom: 16 });
        }
    }

    function focusFeature(feature) {
        if (!mapRef || !feature) return;
        const latlng = WebGIS.PopupBuilder.getLatLng(feature);
        if (!latlng) return;

        let marker = markerIndex.get(feature);
        if (!marker) {
            state.categoryFilter = "Semua";
            state.kecamatanFilter = "Semua";
            state.subKategoriFilter = "Semua";
            state.searchQuery = "";
            renderMarkers();
            marker = markerIndex.get(feature);
        }

        if (
            state.clusterEnabled &&
            marker &&
            clusterLayer &&
            typeof clusterLayer.zoomToShowLayer === "function"
        ) {
            const visibleParent =
                typeof clusterLayer.getVisibleParent === "function"
                    ? clusterLayer.getVisibleParent(marker)
                    : null;

            if (visibleParent === marker) {
                mapRef.flyTo([latlng.lat, latlng.lng], Math.max(mapRef.getZoom(), 16), { duration: 0.55 });
                setTimeout(() => marker.openPopup(), 320);
            } else {
                clusterLayer.zoomToShowLayer(marker, () => marker.openPopup());
            }
            return;
        }

        mapRef.flyTo([latlng.lat, latlng.lng], 16, { duration: 0.6 });
        if (marker) setTimeout(() => marker.openPopup(), 320);
    }

    function focusKecamatan(kecamatanName) {
        if (!mapRef || !kecamatanName) return;
        const bounds = kecamatanBoundsMap[kecamatanName];
        if (bounds && bounds.isValid && bounds.isValid()) {
            mapRef.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
            return;
        }

        const pts = allFeatures
            .filter(f => WebGIS.PopupBuilder.pick(f.properties, "Kecamatan", "KECAMATAN") === kecamatanName)
            .map(f => [Number(f.geometry.coordinates[1]), Number(f.geometry.coordinates[0])]);
        if (pts.length > 0) {
            mapRef.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
        }
    }

    function updateBoundaryTheme(theme) {
        currentTheme = theme === "dark" ? "dark" : "light";
        if (boundaries.kecamatan) {
            boundaries.kecamatan.setStyle(feature => resolveKecamatanStyle(feature, false));
        }
        if (boundaries.kabupaten) {
            boundaries.kabupaten.setStyle(getKabupatenStyle(currentTheme));
        }
    }

    function setKecamatanThemeOverlay(styleFn, tooltipFn) {
        customKecStyleProvider = typeof styleFn === "function" ? styleFn : null;
        customKecTooltipProvider = typeof tooltipFn === "function" ? tooltipFn : null;

        if (customKecStyleProvider && !state.layerVisible.kecamatan) {
            state.layerVisible.kecamatan = true;
            syncLayersOnMap();
            emitStateChange();
        }
        if (boundaries.kecamatan) {
            boundaries.kecamatan.setStyle(feature => resolveKecamatanStyle(feature, false));
            refreshBoundaryTooltips();
        }
    }

    function getStateSnapshot() {
        const isFiltered =
            state.categoryFilter !== "Semua" ||
            state.kecamatanFilter !== "Semua" ||
            state.subKategoriFilter !== "Semua" ||
            state.searchQuery.trim() !== "";

        return {
            categoryFilter: state.categoryFilter,
            kecamatanFilter: state.kecamatanFilter,
            subKategoriFilter: state.subKategoriFilter,
            searchQuery: state.searchQuery,
            clusterEnabled: state.clusterEnabled,
            isFiltered,
            layerVisible: { ...state.layerVisible },
            visibleCounts: { ...state.visibleCounts },
            totalCounts: { ...totalCounts },
            boundaryAvailable: { ...boundaryAvailable },
            totalFeatures: allFeatures.length,
            filteredFeatures: filteredFeatures.slice()
        };
    }

    WebGIS.DataLoader = {
        init,
        loadAll,
        setClusterEnabled,
        setCategoryFilter,
        setKecamatanFilter,
        setSubKategoriFilter,
        setSearchQuery,
        setBoundaryVisibility,
        resetFilters,
        focusFeature,
        focusKecamatan,
        updateBoundaryTheme,
        setKecamatanThemeOverlay,
        getKecamatanGeoJSON: () => kecamatanGeoJSON,
        getKecamatanBoundaryLayer: () => boundaries.kecamatan,
        computeStatistics,
        getFilterOptions,
        getStateSnapshot,
        getHomeBounds: () => homeBounds,
        getAllFeatures: () => allFeatures.slice(),
        getFilteredFeatures: () => filteredFeatures.slice()
    };
})(window);
