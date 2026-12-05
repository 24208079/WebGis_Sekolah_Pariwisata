/* ==========================================================
   spatial-analysis.js (Fase 3)
   Peta Tematik Kecamatan (Choropleth), Analisis Buffer
   (1, 3, 5 km), Jarak Terdekat (Nearest Point) dengan Turf.js,
   serta Informasi Rute (OSRM + Fallback Garis Lurus & GMaps).
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});

    const CHOROPLETH_PALETTES = {
        total: {
            title: "Kepadatan Total Fasilitas",
            unit: "objek",
            light: ["#dbeafe", "#60a5fa", "#2563eb", "#1e3a8a"],
            dark: ["#1e293b", "#1d4ed8", "#3b82f6", "#38bdf8"]
        },
        sekolah: {
            title: "Persebaran Sekolah",
            unit: "sekolah",
            light: ["#dbeafe", "#93c5fd", "#2563eb", "#1e40af"],
            dark: ["#172554", "#1d4ed8", "#3b82f6", "#93c5fd"]
        },
        pariwisata: {
            title: "Persebaran Pariwisata",
            unit: "wisata",
            light: ["#ffedd5", "#fdba74", "#f97316", "#c2410c"],
            dark: ["#431407", "#c2410c", "#f97316", "#fdba74"]
        }
    };

    const dom = {};
    let mapRef = null;
    let currentTheme = "light";

    // Layer khusus hasil analisis (terpisah agar bersih dan bebas duplikasi)
    let bufferLayer = null;
    let nearestLayer = null;
    let routeLayer = null;

    // State analisis
    let choroplethMode = "off"; // "off" | "total" | "sekolah" | "pariwisata"
    let choroplethCounts = {};  // { [kecamatanName]: { total, sekolah, pariwisata } }
    let choroplethBreaks = [];  // [{ min, max, color, label }]

    let activeToolTab = "tematik"; // "tematik" | "buffer" | "terdekat"
    let activeRadiusKm = 1;
    let originPoint = null;     // { lat, lng, label, source }
    let isPickMode = false;
    let bufferActive = false;
    let lastBufferCount = 0;
    let nearestActive = false;
    let routeActive = false;
    let pendingOriginFromGps = false;
    let pendingRouteFeature = null;

    let toastFn = null;
    let onSelectFeatureFn = null;

    function notify(message, type) {
        if (typeof toastFn === "function") {
            toastFn(message, type || "info");
        }
    }

    function cacheDom() {
        dom.analysisDockCard = document.getElementById("analysisDockCard");
        dom.analysisDockPill = document.getElementById("analysisDockPill");
        dom.btnCollapseDock = document.getElementById("btnCollapseDock");
        dom.btnExpandDock = document.getElementById("btnExpandDock");
        dom.dockStatusBadge = document.getElementById("dockStatusBadge");
        dom.btnPillQuickReset = document.getElementById("btnPillQuickReset");
        dom.dockResetFooter = document.getElementById("dockResetFooter");

        dom.toolTabs = Array.from(document.querySelectorAll(".tool-dock__tabs .pill-btn[data-tool]"));
        dom.toolPanels = {
            tematik: document.getElementById("toolPanelTematik"),
            buffer: document.getElementById("toolPanelBuffer"),
            terdekat: document.getElementById("toolPanelTerdekat")
        };

        dom.choroPills = Array.from(document.querySelectorAll(".choro-pill[data-choropleth]"));
        dom.choroplethLegend = document.getElementById("choroplethLegend");
        dom.mapChoroplethLegend = document.getElementById("mapChoroplethLegend");

        dom.btnPickMapPoint = document.getElementById("btnPickMapPoint");
        dom.btnUseUserLocation = document.getElementById("btnUseUserLocation");
        dom.btnNearestPickMap = document.getElementById("btnNearestPickMap");
        dom.btnNearestUseGps = document.getElementById("btnNearestUseGps");
        dom.bufferObjectSelect = document.getElementById("bufferObjectSelect");
        dom.analysisOriginBadge = document.getElementById("analysisOriginBadge");
        dom.nearestOriginBadge = document.getElementById("nearestOriginBadge");
        dom.radiusBtns = Array.from(document.querySelectorAll(".pill-btn[data-radius]"));

        dom.btnRunBuffer = document.getElementById("btnRunBuffer");
        dom.btnRunNearest = document.getElementById("btnRunNearest");
        dom.btnClearAnalysis = document.getElementById("btnClearAnalysis");

        dom.bufferResultBox = document.getElementById("bufferResultBox");
        dom.nearestResultBox = document.getElementById("nearestResultBox");
        dom.routeInfoCard = document.getElementById("routeInfoCard");
    }

    function setDockCollapsed(collapsed) {
        const isCollapsed = Boolean(collapsed);
        if (dom.analysisDockCard) dom.analysisDockCard.hidden = isCollapsed;
        if (dom.analysisDockPill) dom.analysisDockPill.hidden = !isCollapsed;
        if (dom.btnExpandDock) dom.btnExpandDock.setAttribute("aria-expanded", String(!isCollapsed));
    }

    function switchToolTab(toolKey) {
        if (!dom.toolPanels || !dom.toolPanels[toolKey]) return;
        activeToolTab = toolKey;

        dom.toolTabs.forEach(btn => {
            const active = btn.dataset.tool === toolKey;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-selected", String(active));
        });

        Object.keys(dom.toolPanels).forEach(key => {
            const pane = dom.toolPanels[key];
            if (!pane) return;
            const active = key === toolKey;
            pane.hidden = !active;
            pane.classList.toggle("is-active", active);
        });
    }

    function syncDockStatusUI() {
        const hasAnyActive =
            choroplethMode !== "off" || bufferActive || nearestActive || routeActive;

        // Progressive disclosure: tampilkan Reset Layer hanya saat ada analisis aktif
        if (dom.dockResetFooter) {
            dom.dockResetFooter.hidden = !hasAnyActive;
        }
        if (dom.btnPillQuickReset) {
            dom.btnPillQuickReset.hidden = !hasAnyActive;
        }

        if (dom.dockStatusBadge) {
            if (!hasAnyActive) {
                dom.dockStatusBadge.hidden = true;
                dom.dockStatusBadge.textContent = "";
            } else {
                let badgeText = "";
                if (bufferActive) {
                    badgeText = "Buffer " + activeRadiusKm + " km \u2022 " + lastBufferCount + " objek";
                } else if (choroplethMode !== "off") {
                    const modeName =
                        choroplethMode === "total"
                            ? "Total"
                            : choroplethMode === "sekolah"
                            ? "Sekolah"
                            : "Pariwisata";
                    badgeText = "Tematik \u2022 " + modeName;
                } else if (nearestActive) {
                    badgeText = "Terdekat \u2022 Aktif";
                } else if (routeActive) {
                    badgeText = "Rute Aktif";
                }
                dom.dockStatusBadge.textContent = badgeText;
                dom.dockStatusBadge.hidden = false;
            }
        }
    }

    function formatKm(km) {
        if (!Number.isFinite(km)) return "-";
        if (km < 1) return Math.round(km * 1000) + " m";
        return km.toFixed(2) + " km";
    }

    function computeGeodesicDistanceKm(lat1, lng1, lat2, lng2) {
        if (typeof global.turf !== "undefined" && typeof global.turf.distance === "function") {
            return global.turf.distance(
                global.turf.point([lng1, lat1]),
                global.turf.point([lng2, lat2]),
                { units: "kilometers" }
            );
        }
        // Fallback rumus Haversine jika Turf.js offline
        const R = 6371;
        const dLat = ((lat2 - lat1) * Math.PI) / 180;
        const dLng = ((lng2 - lng1) * Math.PI) / 180;
        const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos((lat1 * Math.PI) / 180) *
                Math.cos((lat2 * Math.PI) / 180) *
                Math.sin(dLng / 2) *
                Math.sin(dLng / 2);
        return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    /* ==========================================================
       1. Peta Tematik Kecamatan (Choropleth) via Turf.js
       ========================================================== */

    function computeChoroplethCounts() {
        const allFeatures = WebGIS.DataLoader.getAllFeatures();
        const kecGeoJSON = WebGIS.DataLoader.getKecamatanGeoJSON();
        const statsFallback = WebGIS.DataLoader.computeStatistics();
        const counts = {};

        const hasTurfPip =
            typeof global.turf !== "undefined" &&
            typeof global.turf.booleanPointInPolygon === "function" &&
            typeof global.turf.point === "function";

        if (kecGeoJSON && Array.isArray(kecGeoJSON.features) && hasTurfPip) {
            kecGeoJSON.features.forEach(poly => {
                const props = poly.properties || {};
                if (props.WADMKK !== "Kota Kotamobagu") return;
                const name = props.NAMOBJ || props.NAMA || props.WADMKC || props.nama;
                if (!name) return;

                const geomType = poly.geometry && poly.geometry.type;
                if (geomType !== "Polygon" && geomType !== "MultiPolygon") return;

                let sekolah = 0;
                let pariwisata = 0;
                let total = 0;

                allFeatures.forEach(feat => {
                    const ll = WebGIS.PopupBuilder.getLatLng(feat);
                    if (!ll) return;
                    try {
                        const pt = global.turf.point([ll.lng, ll.lat]);
                        if (global.turf.booleanPointInPolygon(pt, poly)) {
                            total++;
                            if (feat.properties._kat === "Sekolah") sekolah++;
                            else if (feat.properties._kat === "Pariwisata") pariwisata++;
                        }
                    } catch (_) {
                        // Abaikan fitur dengan geometri tidak valid
                    }
                });

                counts[name] = { total, sekolah, pariwisata };
            });
        }

        // Lengkapi / fallback dari agregasi atribut kecamatan jika poligon tidak tersedia
        if (statsFallback && statsFallback.kecamatanMap) {
            Object.keys(statsFallback.kecamatanMap).forEach(name => {
                if (!counts[name]) {
                    const s = statsFallback.kecamatanMap[name];
                    counts[name] = {
                        total: s.total,
                        sekolah: s.sekolah,
                        pariwisata: s.pariwisata
                    };
                }
            });
        }

        choroplethCounts = counts;
        return counts;
    }

    function buildChoroplethBreaks(mode) {
        const cfg = CHOROPLETH_PALETTES[mode];
        if (!cfg) return [];

        const colors = currentTheme === "dark" ? cfg.dark : cfg.light;
        const values = Object.values(choroplethCounts).map(c => c[mode] || 0);
        const maxVal = values.length > 0 ? Math.max(...values, 1) : 1;
        const step = Math.max(1, Math.ceil(maxVal / colors.length));

        const breaks = [];
        for (let i = 0; i < colors.length; i++) {
            const min = i === 0 ? 0 : i * step;
            const max = i === colors.length - 1 ? Math.max(maxVal, (i + 1) * step) : (i + 1) * step - 1;
            const label =
                i === colors.length - 1
                    ? min + "+ " + cfg.unit
                    : min + " \u2013 " + Math.max(min, max) + " " + cfg.unit;
            breaks.push({ min, max, color: colors[i], label });
        }
        return breaks;
    }

    function getChoroplethColor(value) {
        if (!choroplethBreaks.length) return "#94a3b8";
        for (let i = choroplethBreaks.length - 1; i >= 0; i--) {
            if (value >= choroplethBreaks[i].min) {
                return choroplethBreaks[i].color;
            }
        }
        return choroplethBreaks[0].color;
    }

    function renderChoroplethLegendInto(container, mode) {
        if (!container) return;
        container.replaceChildren();

        if (mode === "off" || !CHOROPLETH_PALETTES[mode]) {
            container.hidden = true;
            return;
        }

        const cfg = CHOROPLETH_PALETTES[mode];
        const title = document.createElement("div");
        title.className = "choropleth-legend__title";
        title.textContent = cfg.title;
        container.appendChild(title);

        const scale = document.createElement("div");
        scale.className = "choropleth-scale";

        choroplethBreaks.forEach(item => {
            const row = document.createElement("div");
            row.className = "choropleth-stop";

            const swatch = document.createElement("span");
            swatch.className = "choropleth-stop__swatch";
            swatch.style.backgroundColor = item.color;

            const label = document.createElement("span");
            label.textContent = item.label;

            row.appendChild(swatch);
            row.appendChild(label);
            scale.appendChild(row);
        });

        container.appendChild(scale);
        container.hidden = false;
    }

    function applyChoroplethMode(mode) {
        choroplethMode = CHOROPLETH_PALETTES[mode] ? mode : "off";

        if (dom.choroPills) {
            dom.choroPills.forEach(btn => {
                const active = btn.dataset.choropleth === choroplethMode;
                btn.classList.toggle("is-active", active);
                btn.setAttribute("aria-pressed", String(active));
            });
        }

        if (choroplethMode === "off") {
            choroplethBreaks = [];
            WebGIS.DataLoader.setKecamatanThemeOverlay(null, null);
            renderChoroplethLegendInto(dom.choroplethLegend, "off");
            renderChoroplethLegendInto(dom.mapChoroplethLegend, "off");
            syncDockStatusUI();
            return;
        }

        computeChoroplethCounts();
        choroplethBreaks = buildChoroplethBreaks(choroplethMode);

        WebGIS.DataLoader.setKecamatanThemeOverlay(
            (feature, theme, isHover) => {
                const props = (feature && feature.properties) || {};
                const isKotamobagu = props.WADMKK === "Kota Kotamobagu";
                const isDark = theme === "dark";

                if (!isKotamobagu) {
                    return {
                        color: isDark ? "#334155" : "#cbd5e1",
                        weight: 1,
                        opacity: 0.4,
                        dashArray: "4 4",
                        fillOpacity: 0
                    };
                }

                const name = props.NAMOBJ || props.NAMA || props.WADMKC || props.nama;
                const data = choroplethCounts[name] || { total: 0, sekolah: 0, pariwisata: 0 };
                const val = data[choroplethMode] || 0;
                const fillColor = getChoroplethColor(val);

                return {
                    color: isHover
                        ? isDark ? "#f8fafc" : "#0f172a"
                        : isDark ? "#cbd5e1" : "#334155",
                    weight: isHover ? 3.5 : 1.8,
                    opacity: 0.95,
                    fillColor,
                    fillOpacity: isHover ? 0.72 : isDark ? 0.52 : 0.56
                };
            },
            feature => {
                const props = (feature && feature.properties) || {};
                const name = props.NAMOBJ || props.NAMA || props.WADMKC || props.nama;
                if (!name) return null;
                if (props.WADMKK !== "Kota Kotamobagu") {
                    return props.WADMKK ? name + " (" + props.WADMKK + ")" : String(name);
                }

                const c = choroplethCounts[name] || { total: 0, sekolah: 0, pariwisata: 0 };
                return (
                    "Kec. " +
                    name +
                    " \u2014 Total: " +
                    c.total +
                    " | Sekolah: " +
                    c.sekolah +
                    " | Pariwisata: " +
                    c.pariwisata
                );
            }
        );

        renderChoroplethLegendInto(dom.choroplethLegend, choroplethMode);
        renderChoroplethLegendInto(dom.mapChoroplethLegend, choroplethMode);
        syncDockStatusUI();
    }

    function getChoroplethState() {
        return {
            mode: choroplethMode,
            title: CHOROPLETH_PALETTES[choroplethMode] ? CHOROPLETH_PALETTES[choroplethMode].title : null,
            breaks: choroplethBreaks.slice(),
            counts: { ...choroplethCounts }
        };
    }

    /* ==========================================================
       2. Titik Pusat Analisis & Buffer Radius (1, 3, 5 km)
       ========================================================== */

    function setPickMode(enabled) {
        isPickMode = Boolean(enabled);
        const mapEl = document.getElementById("map");
        if (mapEl) {
            mapEl.classList.toggle("is-pick-mode", isPickMode);
        }
        [dom.btnPickMapPoint, dom.btnNearestPickMap].forEach(btn => {
            if (!btn) return;
            btn.classList.toggle("is-active-tool", isPickMode);
            btn.setAttribute("aria-pressed", String(isPickMode));
        });
    }

    function setOriginPoint(lat, lng, label, source) {
        originPoint = {
            lat: Number(lat),
            lng: Number(lng),
            label: String(label || "Titik Pilihan"),
            source: source || "map"
        };

        const summaryText =
            originPoint.label +
            " (" +
            originPoint.lat.toFixed(4) +
            ", " +
            originPoint.lng.toFixed(4) +
            ")";

        [dom.analysisOriginBadge, dom.nearestOriginBadge].forEach(el => {
            if (!el) return;
            el.classList.add("is-ready");
            el.textContent = summaryText;
        });
    }

    function populateObjectSelect() {
        if (!dom.bufferObjectSelect) return;
        const features = WebGIS.DataLoader.getAllFeatures().slice().sort((a, b) => {
            const na = WebGIS.PopupBuilder.pick(a.properties, "Nama_Objek", "NAMA_OBJ") || "";
            const nb = WebGIS.PopupBuilder.pick(b.properties, "Nama_Objek", "NAMA_OBJ") || "";
            return na.localeCompare(nb, "id");
        });

        dom.bufferObjectSelect.replaceChildren();
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "-- Pilih dari " + features.length + " objek --";
        dom.bufferObjectSelect.appendChild(placeholder);

        features.forEach((feat, idx) => {
            const nama = WebGIS.PopupBuilder.pick(feat.properties, "Nama_Objek", "NAMA_OBJ") || "Objek";
            const kec = WebGIS.PopupBuilder.pick(feat.properties, "Kecamatan", "KECAMATAN") || "";
            const opt = document.createElement("option");
            opt.value = String(idx);
            opt.textContent = kec ? nama + " (" + kec + ")" : nama;
            dom.bufferObjectSelect.appendChild(opt);
        });

        dom.bufferObjectSelect._featuresRef = features;
    }

    function createOriginMarker(lat, lng, title) {
        const marker = L.circleMarker([lat, lng], {
            radius: 8,
            color: "#ffffff",
            weight: 2.5,
            fillColor: "#0ea5e9",
            fillOpacity: 1
        });
        marker.bindTooltip("Titik Pusat: " + title, { direction: "top" });
        return marker;
    }

    function runBufferAnalysis() {
        if (!originPoint) {
            const gps = WebGIS.MapInit.getUserLocation();
            if (gps) {
                setOriginPoint(gps.lat, gps.lng, "Lokasi Saya (GPS)", "gps");
            } else {
                notify("Pilih titik pusat terlebih dahulu (klik peta, pilih objek, atau Lokasi Saya).", "warn");
                return null;
            }
        }

        if (
            typeof global.turf === "undefined" ||
            typeof global.turf.buffer !== "function" ||
            typeof global.turf.pointsWithinPolygon !== "function"
        ) {
            notify("Library Turf.js tidak tersedia (periksa koneksi internet CDN).", "error");
            return null;
        }

        const allFeatures = WebGIS.DataLoader.getAllFeatures();
        const centerPt = global.turf.point([originPoint.lng, originPoint.lat]);
        const bufferPoly = global.turf.buffer(centerPt, activeRadiusKm, { units: "kilometers" });

        const pointsFC = global.turf.featureCollection(allFeatures);
        const withinFC = global.turf.pointsWithinPolygon(pointsFC, bufferPoly);
        const insideFeatures = (withinFC && Array.isArray(withinFC.features)) ? withinFC.features : [];

        // Hitung jarak tiap objek dan urutkan dari yang terdekat
        const rankedInside = insideFeatures
            .map(feat => {
                const ll = WebGIS.PopupBuilder.getLatLng(feat);
                const distKm = ll
                    ? computeGeodesicDistanceKm(originPoint.lat, originPoint.lng, ll.lat, ll.lng)
                    : 0;
                return { feature: feat, distKm };
            })
            .sort((a, b) => a.distKm - b.distKm);

        let countSekolah = 0;
        let countPariwisata = 0;
        rankedInside.forEach(item => {
            if (item.feature.properties._kat === "Sekolah") countSekolah++;
            else if (item.feature.properties._kat === "Pariwisata") countPariwisata++;
        });

        // Gambar layer buffer di peta
        bufferLayer.clearLayers();
        const polyLayer = L.geoJSON(bufferPoly, {
            style: {
                color: currentTheme === "dark" ? "#38bdf8" : "#0284c7",
                weight: 2.2,
                dashArray: "6 5",
                fillColor: "#0ea5e9",
                fillOpacity: currentTheme === "dark" ? 0.16 : 0.12
            }
        }).addTo(bufferLayer);

        createOriginMarker(originPoint.lat, originPoint.lng, originPoint.label).addTo(bufferLayer);

        // Sorot titik-titik yang masuk radius buffer
        rankedInside.forEach(item => {
            const ll = WebGIS.PopupBuilder.getLatLng(item.feature);
            if (!ll) return;
            const isSekolah = item.feature.properties._kat === "Sekolah";
            L.circleMarker([ll.lat, ll.lng], {
                radius: 11,
                color: isSekolah ? "#2563eb" : "#f97316",
                weight: 2,
                fillColor: isSekolah ? "#3b82f6" : "#fb923c",
                fillOpacity: 0.22,
                interactive: false
            }).addTo(bufferLayer);
        });

        if (mapRef && polyLayer.getBounds && polyLayer.getBounds().isValid()) {
            mapRef.fitBounds(polyLayer.getBounds(), { padding: [36, 36] });
        }

        bufferActive = true;
        lastBufferCount = rankedInside.length;
        renderBufferResults(rankedInside, countSekolah, countPariwisata);
        syncDockStatusUI();

        notify(
            "Buffer " +
                activeRadiusKm +
                " km: ditemukan " +
                rankedInside.length +
                " objek (" +
                countSekolah +
                " Sekolah, " +
                countPariwisata +
                " Pariwisata).",
            "success"
        );

        return {
            radiusKm: activeRadiusKm,
            total: rankedInside.length,
            sekolah: countSekolah,
            pariwisata: countPariwisata,
            items: rankedInside
        };
    }

    function renderBufferResults(rankedItems, countSekolah, countPariwisata) {
        if (!dom.bufferResultBox) return;
        dom.bufferResultBox.replaceChildren();

        const summary = document.createElement("div");
        summary.className = "analysis-summary";

        function makeStat(label, val, extraCls) {
            const box = document.createElement("div");
            box.className = extraCls ? "analysis-stat " + extraCls : "analysis-stat";
            const lbl = document.createElement("span");
            lbl.className = "analysis-stat__label";
            lbl.textContent = label;
            const num = document.createElement("strong");
            num.className = "analysis-stat__val";
            num.textContent = String(val);
            box.appendChild(lbl);
            box.appendChild(num);
            return box;
        }

        summary.appendChild(makeStat("Dalam " + activeRadiusKm + " km", rankedItems.length, ""));
        summary.appendChild(makeStat("Sekolah", countSekolah, "analysis-stat--sekolah"));
        summary.appendChild(makeStat("Pariwisata", countPariwisata, "analysis-stat--pariwisata"));
        dom.bufferResultBox.appendChild(summary);

        if (rankedItems.length === 0) {
            const empty = document.createElement("p");
            empty.className = "legend-empty";
            empty.textContent = "Tidak ada sekolah atau pariwisata dalam radius " + activeRadiusKm + " km.";
            dom.bufferResultBox.appendChild(empty);
        } else {
            const list = document.createElement("ul");
            list.className = "analysis-list";

            rankedItems.forEach(item => {
                const feat = item.feature;
                const cat = feat.properties._kat;
                const nama = WebGIS.PopupBuilder.pick(feat.properties, "Nama_Objek", "NAMA_OBJ") || "Objek";

                const li = document.createElement("li");
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "analysis-item";

                const left = document.createElement("span");
                left.className = "analysis-item__left";

                const dot = document.createElement("span");
                dot.className =
                    cat === "Sekolah"
                        ? "suggestion-item__dot suggestion-item__dot--sekolah"
                        : "suggestion-item__dot suggestion-item__dot--pariwisata";
                dot.style.marginTop = "0";

                const nameEl = document.createElement("span");
                nameEl.className = "analysis-item__name";
                nameEl.textContent = nama;

                left.appendChild(dot);
                left.appendChild(nameEl);

                const distEl = document.createElement("span");
                distEl.className = "analysis-item__dist";
                distEl.textContent = formatKm(item.distKm);

                btn.appendChild(left);
                btn.appendChild(distEl);
                btn.addEventListener("click", () => {
                    WebGIS.DataLoader.focusFeature(feat);
                    if (typeof onSelectFeatureFn === "function") {
                        onSelectFeatureFn(feat);
                    }
                });

                li.appendChild(btn);
                list.appendChild(li);
            });

            dom.bufferResultBox.appendChild(list);
        }

        dom.bufferResultBox.hidden = false;
    }

    /* ==========================================================
       3. Analisis Jarak Terdekat (Nearest Point) via Turf.js
       ========================================================== */

    function runNearestAnalysis() {
        if (!originPoint) {
            const gps = WebGIS.MapInit.getUserLocation();
            if (gps) {
                setOriginPoint(gps.lat, gps.lng, "Lokasi Saya (GPS)", "gps");
            } else {
                notify("Pilih titik asal dahulu (Klik di Peta, Pilih Objek, atau Lokasi Saya).", "warn");
                return null;
            }
        }

        if (
            typeof global.turf === "undefined" ||
            typeof global.turf.nearestPoint !== "function" ||
            typeof global.turf.distance !== "function"
        ) {
            notify("Library Turf.js tidak tersedia untuk analisis jarak terdekat.", "error");
            return null;
        }

        const allFeatures = WebGIS.DataLoader.getAllFeatures();
        const originPt = global.turf.point([originPoint.lng, originPoint.lat]);

        // Hindari mencocokkan objek yang persis sama bila titik asal berasal dari daftar objek
        const filterOther = feat => {
            const ll = WebGIS.PopupBuilder.getLatLng(feat);
            if (!ll) return false;
            if (originPoint.source === "object") {
                const d = computeGeodesicDistanceKm(originPoint.lat, originPoint.lng, ll.lat, ll.lng);
                return d > 0.002; // > 2 meter
            }
            return true;
        };

        const sekolahList = allFeatures.filter(f => f.properties._kat === "Sekolah" && filterOther(f));
        const pariwisataList = allFeatures.filter(f => f.properties._kat === "Pariwisata" && filterOther(f));

        const nearestSekolah =
            sekolahList.length > 0
                ? global.turf.nearestPoint(originPt, global.turf.featureCollection(sekolahList))
                : null;
        const nearestPariwisata =
            pariwisataList.length > 0
                ? global.turf.nearestPoint(originPt, global.turf.featureCollection(pariwisataList))
                : null;

        nearestLayer.clearLayers();
        createOriginMarker(originPoint.lat, originPoint.lng, originPoint.label).addTo(nearestLayer);

        const boundsPts = [[originPoint.lat, originPoint.lng]];
        const results = [];

        function processNearest(nearestFeat, categoryLabel, color) {
            if (!nearestFeat) return;
            const ll = WebGIS.PopupBuilder.getLatLng(nearestFeat);
            if (!ll) return;
            const distKm = global.turf.distance(originPt, nearestFeat, { units: "kilometers" });
            boundsPts.push([ll.lat, ll.lng]);

            const line = L.polyline(
                [
                    [originPoint.lat, originPoint.lng],
                    [ll.lat, ll.lng]
                ],
                {
                    color,
                    weight: 3,
                    opacity: 0.9,
                    dashArray: "7 6"
                }
            ).addTo(nearestLayer);

            const nama = WebGIS.PopupBuilder.pick(nearestFeat.properties, "Nama_Objek", "NAMA_OBJ") || categoryLabel;
            line.bindTooltip(categoryLabel + " Terdekat: " + nama + " (" + formatKm(distKm) + ")", {
                sticky: true
            });

            results.push({
                category: categoryLabel,
                feature: nearestFeat,
                distKm
            });
        }

        processNearest(nearestSekolah, "Sekolah", "#2563eb");
        processNearest(nearestPariwisata, "Pariwisata", "#f97316");

        if (mapRef && boundsPts.length > 1) {
            mapRef.fitBounds(L.latLngBounds(boundsPts), { padding: [48, 48], maxZoom: 16 });
        }

        nearestActive = true;
        renderNearestResults(results);
        syncDockStatusUI();
        notify("Sekolah & objek pariwisata terdekat berhasil dihitung.", "success");
        return results;
    }

    function renderNearestResults(results) {
        if (!dom.nearestResultBox) return;
        dom.nearestResultBox.replaceChildren();

        if (!results || results.length === 0) {
            dom.nearestResultBox.hidden = true;
            return;
        }

        dom.nearestResultBox.hidden = false;

        results.forEach(item => {
            const feat = item.feature;
            const isSekolah = item.category === "Sekolah";
            const nama = WebGIS.PopupBuilder.pick(feat.properties, "Nama_Objek", "NAMA_OBJ") || "Objek";
            const sub = WebGIS.PopupBuilder.pick(feat.properties, "Sub_Katego", "SUB_KAT") || "";
            const kec = WebGIS.PopupBuilder.pick(feat.properties, "Kecamatan", "KECAMATAN") || "";

            const card = document.createElement("div");
            card.className =
                "nearest-card " + (isSekolah ? "nearest-card--sekolah" : "nearest-card--pariwisata");

            const top = document.createElement("div");
            top.className = "nearest-card__top";

            const badge = document.createElement("span");
            badge.className = isSekolah ? "tag tag--blue" : "tag tag--amber";
            badge.textContent = item.category + " Terdekat";

            const dist = document.createElement("span");
            dist.className = "nearest-card__dist";
            dist.textContent = formatKm(item.distKm);

            top.appendChild(badge);
            top.appendChild(dist);

            const nameEl = document.createElement("div");
            nameEl.className = "nearest-card__name";
            nameEl.textContent = nama;

            const metaEl = document.createElement("div");
            metaEl.className = "nearest-card__meta";
            metaEl.textContent = [sub, kec ? "Kec. " + kec : ""].filter(Boolean).join(" \u00B7 ");

            const actions = document.createElement("div");
            actions.className = "nearest-card__actions";

            const btnFocus = document.createElement("button");
            btnFocus.type = "button";
            btnFocus.className = "btn btn--outline";
            btnFocus.textContent = "Lihat di Peta";
            btnFocus.addEventListener("click", () => {
                WebGIS.DataLoader.focusFeature(feat);
                if (typeof onSelectFeatureFn === "function") onSelectFeatureFn(feat);
            });

            const btnRoute = document.createElement("button");
            btnRoute.type = "button";
            btnRoute.className = "btn btn--primary";
            btnRoute.textContent = "Rute";
            btnRoute.addEventListener("click", () => routeToFeature(feat));

            actions.appendChild(btnFocus);
            actions.appendChild(btnRoute);

            card.appendChild(top);
            card.appendChild(nameEl);
            card.appendChild(metaEl);
            card.appendChild(actions);
            dom.nearestResultBox.appendChild(card);
        });
    }

    /* ==========================================================
       4. Informasi Rute (OSRM + Fallback Garis Lurus & Google Maps)
       ========================================================== */

    function clearRoute() {
        routeActive = false;
        if (routeLayer) routeLayer.clearLayers();
        if (dom.routeInfoCard) {
            dom.routeInfoCard.replaceChildren();
            dom.routeInfoCard.hidden = true;
        }
        syncDockStatusUI();
    }

    function renderRouteCard(info) {
        if (!dom.routeInfoCard || !info) return;
        routeActive = true;
        syncDockStatusUI();
        dom.routeInfoCard.replaceChildren();

        const header = document.createElement("div");
        header.className = "route-card__header";

        const titleWrap = document.createElement("div");
        const title = document.createElement("div");
        title.className = "route-card__title";
        title.textContent = "Rute ke " + info.destName;

        const sub = document.createElement("div");
        sub.className = "route-card__sub";
        sub.textContent = info.modeLabel + " \u00B7 Asal: " + info.originLabel;

        titleWrap.appendChild(title);
        titleWrap.appendChild(sub);

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "panel-close-btn";
        closeBtn.setAttribute("aria-label", "Tutup rute");
        closeBtn.textContent = "\u00D7";
        closeBtn.addEventListener("click", clearRoute);

        header.appendChild(titleWrap);
        header.appendChild(closeBtn);

        const metrics = document.createElement("div");
        metrics.className = "route-card__metrics";

        const m1 = document.createElement("div");
        const m1Lbl = document.createElement("span");
        m1Lbl.className = "route-metric__label";
        m1Lbl.textContent = info.isRoadRoute ? "Jarak Jalan" : "Jarak Garis Lurus";
        const m1Val = document.createElement("span");
        m1Val.className = "route-metric__val";
        m1Val.textContent = formatKm(info.distanceKm);
        m1.appendChild(m1Lbl);
        m1.appendChild(m1Val);

        const m2 = document.createElement("div");
        const m2Lbl = document.createElement("span");
        m2Lbl.className = "route-metric__label";
        m2Lbl.textContent = "Estimasi Waktu";
        const m2Val = document.createElement("span");
        m2Val.className = "route-metric__val";
        m2Val.textContent = info.durationText;
        m2.appendChild(m2Lbl);
        m2.appendChild(m2Val);

        metrics.appendChild(m1);
        metrics.appendChild(m2);

        const actions = document.createElement("div");
        actions.className = "route-card__actions";

        const gmapsUrl =
            "https://www.google.com/maps/dir/?api=1&destination=" +
            encodeURIComponent(info.destLat + "," + info.destLng);
        const gmapsLink = document.createElement("a");
        gmapsLink.className = "btn btn--primary btn--sm";
        gmapsLink.href = gmapsUrl;
        gmapsLink.target = "_blank";
        gmapsLink.rel = "noopener noreferrer";
        gmapsLink.textContent = "Buka di Google Maps";
        actions.appendChild(gmapsLink);

        if (!info.fromGps) {
            const gpsBtn = document.createElement("button");
            gpsBtn.type = "button";
            gpsBtn.className = "btn btn--outline btn--sm";
            gpsBtn.textContent = "Gunakan GPS";
            gpsBtn.addEventListener("click", () => {
                pendingRouteFeature = info.feature;
                WebGIS.MapInit.locateUser();
            });
            actions.appendChild(gpsBtn);
        }

        dom.routeInfoCard.appendChild(header);
        dom.routeInfoCard.appendChild(metrics);
        dom.routeInfoCard.appendChild(actions);
        dom.routeInfoCard.hidden = false;
    }

    function drawFallbackStraightRoute(origin, destLatLng, destName, feature, reasonText, fromGps) {
        routeLayer.clearLayers();

        const distKm = computeGeodesicDistanceKm(
            origin.lat,
            origin.lng,
            destLatLng.lat,
            destLatLng.lng
        );

        const line = L.polyline(
            [
                [origin.lat, origin.lng],
                [destLatLng.lat, destLatLng.lng]
            ],
            {
                color: "#0ea5e9",
                weight: 3.5,
                opacity: 0.9,
                dashArray: "8 7"
            }
        ).addTo(routeLayer);

        createOriginMarker(origin.lat, origin.lng, origin.label).addTo(routeLayer);

        if (mapRef && line.getBounds && line.getBounds().isValid()) {
            mapRef.fitBounds(line.getBounds(), { padding: [52, 52], maxZoom: 16 });
        }

        const estMinutes = Math.max(1, Math.round((distKm / 30) * 60));

        renderRouteCard({
            feature,
            destName,
            destLat: destLatLng.lat,
            destLng: destLatLng.lng,
            originLabel: origin.label,
            isRoadRoute: false,
            fromGps: Boolean(fromGps),
            modeLabel: "Estimasi Garis Lurus",
            distanceKm: distKm,
            durationText: "~" + estMinutes + " mnt (est.)"
        });

        if (reasonText) {
            notify(reasonText, "info");
        }
    }

    function routeToFeature(feature) {
        if (!feature || !mapRef) return Promise.resolve(null);
        const destLatLng = WebGIS.PopupBuilder.getLatLng(feature);
        if (!destLatLng) return Promise.resolve(null);

        const destName =
            WebGIS.PopupBuilder.pick(feature.properties, "Nama_Objek", "NAMA_OBJ") || "Lokasi Tujuan";

        const gps = WebGIS.MapInit.getUserLocation();
        const hasGps = Boolean(gps);

        // Jika GPS belum aktif, gunakan titik pusat analisis (bila ada) atau pusat Kota Kotamobagu sebagai fallback garis lurus
        if (!hasGps && !originPoint) {
            const [centerLat, centerLng] = WebGIS.MapInit.CONFIG.center;
            drawFallbackStraightRoute(
                { lat: centerLat, lng: centerLng, label: "Pusat Kota Kotamobagu" },
                destLatLng,
                destName,
                feature,
                "Lokasi GPS belum aktif \u2014 menampilkan garis lurus dari pusat kota. Klik 'Gunakan GPS' atau 'Buka di Google Maps'.",
                false
            );
            return Promise.resolve({ mode: "straight-fallback" });
        }

        const origin = hasGps
            ? { lat: gps.lat, lng: gps.lng, label: "Lokasi Saya (GPS)" }
            : { lat: originPoint.lat, lng: originPoint.lng, label: originPoint.label };

        notify("Menghitung jalur rute OSRM menuju " + destName + "...", "info");

        const osrmUrl =
            "https://router.project-osrm.org/route/v1/driving/" +
            origin.lng +
            "," +
            origin.lat +
            ";" +
            destLatLng.lng +
            "," +
            destLatLng.lat +
            "?overview=full&geometries=geojson";

        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 7000) : null;

        return fetch(osrmUrl, controller ? { signal: controller.signal } : undefined)
            .then(res => {
                if (timeoutId) clearTimeout(timeoutId);
                if (!res.ok) throw new Error("OSRM HTTP " + res.status);
                return res.json();
            })
            .then(data => {
                if (!data || data.code !== "Ok" || !Array.isArray(data.routes) || !data.routes[0]) {
                    throw new Error("OSRM tidak mengembalikan rute");
                }

                const route = data.routes[0];
                const distKm = Number(route.distance) / 1000;
                const mins = Math.max(1, Math.round(Number(route.duration) / 60));

                routeLayer.clearLayers();

                // Garis casing + garis rute utama
                L.geoJSON(route.geometry, {
                    style: { color: "#ffffff", weight: 7, opacity: 0.75 }
                }).addTo(routeLayer);

                const routeLine = L.geoJSON(route.geometry, {
                    style: { color: "#2563eb", weight: 4.5, opacity: 0.95 }
                }).addTo(routeLayer);

                createOriginMarker(origin.lat, origin.lng, origin.label).addTo(routeLayer);

                if (mapRef && routeLine.getBounds && routeLine.getBounds().isValid()) {
                    mapRef.fitBounds(routeLine.getBounds(), { padding: [52, 52], maxZoom: 16 });
                }

                renderRouteCard({
                    feature,
                    destName,
                    destLat: destLatLng.lat,
                    destLng: destLatLng.lng,
                    originLabel: origin.label,
                    isRoadRoute: true,
                    fromGps: hasGps,
                    modeLabel: "Rute Jalan OSRM",
                    distanceKm: distKm,
                    durationText: mins + " menit"
                });

                notify(
                    "Rute ditemukan: " + formatKm(distKm) + " (\u00B1" + mins + " menit berkendara).",
                    "success"
                );
                return { mode: "osrm", distanceKm: distKm, durationMinutes: mins };
            })
            .catch(() => {
                if (timeoutId) clearTimeout(timeoutId);
                drawFallbackStraightRoute(
                    origin,
                    destLatLng,
                    destName,
                    feature,
                    "Layanan OSRM sedang tidak terjangkau \u2014 menampilkan jalur garis lurus & tautan Google Maps.",
                    hasGps
                );
                return { mode: "straight-fallback" };
            });
    }

    /* ==========================================================
       Reset Analisis, Tema, & Event Binding (Bebas Duplikasi)
       ========================================================== */

    function clearAllAnalysis() {
        setPickMode(false);
        bufferActive = false;
        lastBufferCount = 0;
        nearestActive = false;
        routeActive = false;
        originPoint = null;
        pendingOriginFromGps = false;
        pendingRouteFeature = null;

        if (bufferLayer) bufferLayer.clearLayers();
        if (nearestLayer) nearestLayer.clearLayers();
        clearRoute();

        if (dom.bufferObjectSelect) dom.bufferObjectSelect.value = "";
        [dom.analysisOriginBadge, dom.nearestOriginBadge].forEach(el => {
            if (!el) return;
            el.classList.remove("is-ready");
            el.textContent = "Belum ada titik pusat terpilih";
        });
        if (dom.bufferResultBox) {
            dom.bufferResultBox.replaceChildren();
            dom.bufferResultBox.hidden = true;
        }
        if (dom.nearestResultBox) {
            dom.nearestResultBox.replaceChildren();
            dom.nearestResultBox.hidden = true;
        }

        if (choroplethMode !== "off") {
            applyChoroplethMode("off");
        } else {
            syncDockStatusUI();
        }

        notify("Seluruh layer analisis dan peta tematik telah dibersihkan.", "info");
    }

    function updateTheme(theme) {
        currentTheme = theme === "dark" ? "dark" : "light";
        if (choroplethMode !== "off") {
            applyChoroplethMode(choroplethMode);
        }
        if (bufferActive && originPoint) {
            runBufferAnalysis();
        }
    }

    function onDataReady() {
        populateObjectSelect();
        if (choroplethMode !== "off") {
            applyChoroplethMode(choroplethMode);
        }
    }

    function handlePickMapClick() {
        const next = !isPickMode;
        setPickMode(next);
        if (next) {
            notify("Klik satu titik pada peta untuk menetapkan titik pusat analisis.", "info");
            if (global.innerWidth < 768) {
                setDockCollapsed(true);
            }
        }
    }

    function handleUseGpsClick() {
        setPickMode(false);
        const gps = WebGIS.MapInit.getUserLocation();
        if (gps) {
            if (dom.bufferObjectSelect) dom.bufferObjectSelect.value = "";
            setOriginPoint(gps.lat, gps.lng, "Lokasi Saya (GPS)", "gps");
            if (activeToolTab === "terdekat") runNearestAnalysis();
            else runBufferAnalysis();
        } else {
            pendingOriginFromGps = true;
            WebGIS.MapInit.locateUser();
        }
    }

    function bindEvents() {
        // Collapse / Expand Floating Tool Dock & Quick Reset pada Pill
        if (dom.btnCollapseDock) {
            dom.btnCollapseDock.addEventListener("click", () => setDockCollapsed(true));
        }
        if (dom.btnExpandDock) {
            dom.btnExpandDock.addEventListener("click", () => setDockCollapsed(false));
        }
        if (dom.btnPillQuickReset) {
            dom.btnPillQuickReset.addEventListener("click", event => {
                event.stopPropagation();
                clearAllAnalysis();
            });
        }

        // Segmented Control 3 Tab (Tematik | Buffer | Terdekat)
        dom.toolTabs.forEach(btn => {
            btn.addEventListener("click", () => switchToolTab(btn.dataset.tool));
        });

        // Choropleth Radio-Pills
        dom.choroPills.forEach(btn => {
            btn.addEventListener("click", () => applyChoroplethMode(btn.dataset.choropleth));
        });

        // Pilih titik pusat lewat klik peta (sinkron antara tab Buffer & Terdekat)
        if (dom.btnPickMapPoint) {
            dom.btnPickMapPoint.addEventListener("click", handlePickMapClick);
        }
        if (dom.btnNearestPickMap) {
            dom.btnNearestPickMap.addEventListener("click", handlePickMapClick);
        }

        if (mapRef) {
            mapRef.on("click", event => {
                if (!isPickMode || !event || !event.latlng) return;
                setPickMode(false);
                if (dom.bufferObjectSelect) dom.bufferObjectSelect.value = "";
                setOriginPoint(event.latlng.lat, event.latlng.lng, "Titik Klik Peta", "map");
                if (global.innerWidth < 768) {
                    setDockCollapsed(false);
                }
                if (activeToolTab === "terdekat") runNearestAnalysis();
                else runBufferAnalysis();
            });
        }

        // Pilih titik pusat dari Lokasi Saya (GPS)
        if (dom.btnUseUserLocation) {
            dom.btnUseUserLocation.addEventListener("click", handleUseGpsClick);
        }
        if (dom.btnNearestUseGps) {
            dom.btnNearestUseGps.addEventListener("click", handleUseGpsClick);
        }

        // Listener ketika lokasi GPS baru ditemukan
        WebGIS.MapInit.onUserLocationFound(loc => {
            if (pendingOriginFromGps) {
                pendingOriginFromGps = false;
                if (dom.bufferObjectSelect) dom.bufferObjectSelect.value = "";
                setOriginPoint(loc.lat, loc.lng, "Lokasi Saya (GPS)", "gps");
                if (activeToolTab === "terdekat") runNearestAnalysis();
                else runBufferAnalysis();
            }
            if (pendingRouteFeature) {
                const target = pendingRouteFeature;
                pendingRouteFeature = null;
                routeToFeature(target);
            }
        });

        // Pilih titik pusat dari daftar 68 objek
        if (dom.bufferObjectSelect) {
            dom.bufferObjectSelect.addEventListener("change", event => {
                setPickMode(false);
                const idx = event.target.value;
                const ref = dom.bufferObjectSelect._featuresRef || [];
                if (idx === "" || !ref[Number(idx)]) return;

                const feat = ref[Number(idx)];
                const ll = WebGIS.PopupBuilder.getLatLng(feat);
                const nama = WebGIS.PopupBuilder.pick(feat.properties, "Nama_Objek", "NAMA_OBJ") || "Objek";
                if (ll) {
                    setOriginPoint(ll.lat, ll.lng, nama, "object");
                    runBufferAnalysis();
                }
            });
        }

        // Pilihan radius 1, 3, 5 km
        dom.radiusBtns.forEach(btn => {
            btn.addEventListener("click", () => {
                const rad = Number(btn.dataset.radius);
                if (!Number.isFinite(rad) || rad <= 0) return;
                activeRadiusKm = rad;

                dom.radiusBtns.forEach(b => {
                    const active = Number(b.dataset.radius) === activeRadiusKm;
                    b.classList.toggle("is-active", active);
                    b.setAttribute("aria-pressed", String(active));
                });

                if (originPoint) {
                    runBufferAnalysis();
                }
            });
        });

        if (dom.btnRunBuffer) {
            dom.btnRunBuffer.addEventListener("click", runBufferAnalysis);
        }

        if (dom.btnRunNearest) {
            dom.btnRunNearest.addEventListener("click", runNearestAnalysis);
        }

        if (dom.btnClearAnalysis) {
            dom.btnClearAnalysis.addEventListener("click", clearAllAnalysis);
        }
    }

    function init(options) {
        const opts = options || {};
        mapRef = WebGIS.MapInit.getMap();
        currentTheme = opts.theme === "dark" ? "dark" : "light";
        if (typeof opts.onToast === "function") toastFn = opts.onToast;
        if (typeof opts.onSelectFeature === "function") onSelectFeatureFn = opts.onSelectFeature;

        bufferLayer = L.layerGroup().addTo(mapRef);
        nearestLayer = L.layerGroup().addTo(mapRef);
        routeLayer = L.layerGroup().addTo(mapRef);

        cacheDom();
        bindEvents();
        syncDockStatusUI();
    }

    WebGIS.SpatialAnalysis = {
        init,
        onDataReady,
        updateTheme,
        switchToolTab,
        setDockCollapsed,
        applyChoroplethMode,
        getChoroplethState,
        setOriginPoint,
        setRadiusKm: km => {
            if (Number.isFinite(Number(km)) && Number(km) > 0) activeRadiusKm = Number(km);
        },
        runBufferAnalysis,
        runNearestAnalysis,
        routeToFeature,
        clearRoute,
        clearAllAnalysis
    };
})(window);
