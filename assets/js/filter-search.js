/* ==========================================================
   filter-search.js (Enterprise 5-Tab SPA)
   - Horizontal Filter Toolbar (Live Search + Autocomplete,
     Segmented Pill, Subkategori & Kecamatan dinamis, Cluster Toggle)
   - Slide-over Panel Daftar Lokasi (searchable + click-to-flyTo)
   - Sinkronisasi Floating Legend Card & Batas Administrasi
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});
    const MAX_SUGGESTIONS = 8;

    const dom = {};
    let cachedOptions = null;
    let lastRenderedCategoryForSub = null;
    let currentSuggestions = [];
    let highlightedIndex = -1;
    let latestSnapshot = null;
    let panelSearchText = "";
    let onOpenListCallback = null;

    function cacheDom() {
        dom.searchWrap = document.querySelector(".toolbar-search");
        dom.searchInput = document.getElementById("searchInput");
        dom.clearSearchBtn = document.getElementById("clearSearchBtn");
        dom.searchSuggestions = document.getElementById("searchSuggestions");

        dom.categoryBtns = Array.from(document.querySelectorAll(".pill-btn[data-category]"));
        dom.subKategoriFilter = document.getElementById("subKategoriFilter");
        dom.kecamatanFilter = document.getElementById("kecamatanFilter");
        dom.clusterToggleBtn = document.getElementById("clusterToggleBtn");
        dom.resetFiltersBtn = document.getElementById("resetFiltersBtn");

        dom.locationListBtn = document.getElementById("locationListBtn");
        dom.toolbarCountVisible = document.getElementById("toolbarCountVisible");
        dom.locationListPanel = document.getElementById("locationListPanel");
        dom.closeLocationListBtn = document.getElementById("closeLocationListBtn");
        dom.locationListSub = document.getElementById("locationListSub");
        dom.locationPanelSearch = document.getElementById("locationPanelSearch");
        dom.locationListBody = document.getElementById("locationListBody");

        dom.legendCountSekolah = document.getElementById("legendCountSekolah");
        dom.legendCountPariwisata = document.getElementById("legendCountPariwisata");
        dom.toggleLayerKecamatan = document.getElementById("toggleLayerKecamatan");
        dom.toggleLayerKabupaten = document.getElementById("toggleLayerKabupaten");
        dom.legendRowKabupaten = document.getElementById("legendRowKabupaten");
    }

    function createOptionEl(value, label) {
        const opt = document.createElement("option");
        opt.value = value;
        opt.textContent = label;
        return opt;
    }

    function populateKecamatanDropdown(kecOptions) {
        if (!dom.kecamatanFilter || !Array.isArray(kecOptions)) return;
        const prev = dom.kecamatanFilter.value || "Semua";
        dom.kecamatanFilter.replaceChildren();
        dom.kecamatanFilter.appendChild(createOptionEl("Semua", "Semua Kecamatan"));
        kecOptions.forEach(item => {
            dom.kecamatanFilter.appendChild(createOptionEl(item.value, item.value));
        });
        dom.kecamatanFilter.value = kecOptions.some(i => i.value === prev) ? prev : "Semua";
    }

    function populateSubKategoriDropdown(categoryFilter, selectedSub) {
        if (!dom.subKategoriFilter || !cachedOptions) return;
        const target =
            categoryFilter === "Sekolah" || categoryFilter === "Pariwisata"
                ? categoryFilter
                : "Semua";
        lastRenderedCategoryForSub = target;
        dom.subKategoriFilter.replaceChildren();

        if (target === "Sekolah") {
            dom.subKategoriFilter.appendChild(createOptionEl("Semua", "Semua Subkategori"));
            cachedOptions.subKategori.Sekolah.forEach(item => {
                dom.subKategoriFilter.appendChild(
                    createOptionEl(item.value, item.value + " (" + item.count + ")")
                );
            });
        } else if (target === "Pariwisata") {
            dom.subKategoriFilter.appendChild(createOptionEl("Semua", "Semua Subkategori"));
            cachedOptions.subKategori.Pariwisata.forEach(item => {
                dom.subKategoriFilter.appendChild(
                    createOptionEl(item.value, item.value + " (" + item.count + ")")
                );
            });
        } else {
            dom.subKategoriFilter.appendChild(createOptionEl("Semua", "Semua Subkategori"));
            if (cachedOptions.subKategori.Sekolah.length > 0) {
                const grpS = document.createElement("optgroup");
                grpS.label = "Jenjang Sekolah";
                cachedOptions.subKategori.Sekolah.forEach(item => {
                    grpS.appendChild(createOptionEl(item.value, item.value + " (" + item.count + ")"));
                });
                dom.subKategoriFilter.appendChild(grpS);
            }
            if (cachedOptions.subKategori.Pariwisata.length > 0) {
                const grpP = document.createElement("optgroup");
                grpP.label = "Kategori Wisata";
                cachedOptions.subKategori.Pariwisata.forEach(item => {
                    grpP.appendChild(createOptionEl(item.value, item.value + " (" + item.count + ")"));
                });
                dom.subKategoriFilter.appendChild(grpP);
            }
        }

        const nextVal = selectedSub || "Semua";
        const exists = Array.from(dom.subKategoriFilter.options || []).some(o => o.value === nextVal);
        dom.subKategoriFilter.value = exists ? nextVal : "Semua";
    }

    function populateOptions(filterOptions, stateSnapshot) {
        if (!filterOptions) return;
        cachedOptions = filterOptions;
        populateKecamatanDropdown(filterOptions.kecamatan);
        populateSubKategoriDropdown(
            stateSnapshot ? stateSnapshot.categoryFilter : "Semua",
            stateSnapshot ? stateSnapshot.subKategoriFilter : "Semua"
        );
    }

    /* ==========================================================
       Autocomplete Live Search (XSS-Safe DOM API)
       ========================================================== */

    function appendHighlighted(container, text, rawQuery) {
        const str = String(text || "");
        const q = String(rawQuery || "").trim();
        if (!q) {
            container.textContent = str;
            return;
        }
        const lowerStr = str.toLowerCase();
        const lowerQ = q.toLowerCase();
        let cursor = 0;
        let idx = lowerStr.indexOf(lowerQ, cursor);

        while (idx !== -1) {
            if (idx > cursor) container.appendChild(document.createTextNode(str.slice(cursor, idx)));
            const mark = document.createElement("mark");
            mark.textContent = str.slice(idx, idx + q.length);
            container.appendChild(mark);
            cursor = idx + q.length;
            idx = lowerStr.indexOf(lowerQ, cursor);
        }
        if (cursor < str.length) container.appendChild(document.createTextNode(str.slice(cursor)));
    }

    function closeSuggestions() {
        if (!dom.searchSuggestions) return;
        dom.searchSuggestions.hidden = true;
        highlightedIndex = -1;
        if (dom.searchInput) dom.searchInput.setAttribute("aria-expanded", "false");
    }

    function updateHighlightVisual() {
        if (!dom.searchSuggestions) return;
        const items = dom.searchSuggestions.querySelectorAll(".suggestion-item");
        items.forEach((btn, idx) => {
            btn.classList.toggle("is-highlighted", idx === highlightedIndex);
            btn.setAttribute("aria-selected", String(idx === highlightedIndex));
        });
    }

    function selectFeatureFromSearch(feature) {
        if (!feature) return;
        closeSuggestions();
        setLocationPanelOpen(false);
        WebGIS.DataLoader.focusFeature(feature);
    }

    function renderSuggestions(query, features) {
        if (!dom.searchSuggestions) return;
        const trimmed = String(query || "").trim();
        if (!trimmed) {
            currentSuggestions = [];
            closeSuggestions();
            return;
        }

        const PB = WebGIS.PopupBuilder;
        const lowerQ = trimmed.toLowerCase();
        const sorted = (features || []).slice().sort((a, b) => {
            const na = (PB.pick(a.properties, "Nama_Objek", "NAMA_OBJ") || "").toLowerCase();
            const nb = (PB.pick(b.properties, "Nama_Objek", "NAMA_OBJ") || "").toLowerCase();
            const sa = na.startsWith(lowerQ) ? 0 : 1;
            const sb = nb.startsWith(lowerQ) ? 0 : 1;
            return sa !== sb ? sa - sb : na.localeCompare(nb, "id");
        });

        currentSuggestions = sorted.slice(0, MAX_SUGGESTIONS);
        highlightedIndex = -1;
        dom.searchSuggestions.replaceChildren();

        if (currentSuggestions.length === 0) {
            const empty = document.createElement("div");
            empty.className = "suggestion-empty";
            empty.textContent = "Tidak ada lokasi yang cocok.";
            dom.searchSuggestions.appendChild(empty);
        } else {
            currentSuggestions.forEach(feat => {
                const props = feat.properties || {};
                const cat = props._kat || "Lainnya";
                const nama = PB.pick(props, "Nama_Objek", "NAMA_OBJ") || "Tidak tersedia";
                const sub = PB.pick(props, "Sub_Katego", "SUB_KAT");
                const kec = PB.pick(props, "Kecamatan", "KECAMATAN");

                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "suggestion-item";
                btn.setAttribute("role", "option");
                btn.setAttribute("aria-selected", "false");

                const dot = document.createElement("span");
                dot.className =
                    cat === "Sekolah"
                        ? "suggestion-item__dot suggestion-item__dot--sekolah"
                        : cat === "Pariwisata"
                        ? "suggestion-item__dot suggestion-item__dot--pariwisata"
                        : "suggestion-item__dot suggestion-item__dot--lainnya";

                const body = document.createElement("span");
                body.className = "suggestion-item__body";

                const nameEl = document.createElement("span");
                nameEl.className = "suggestion-item__name";
                appendHighlighted(nameEl, nama, trimmed);

                const metaEl = document.createElement("span");
                metaEl.className = "suggestion-item__meta";
                metaEl.textContent = [sub, kec ? "Kec. " + kec : ""].filter(Boolean).join(" \u00B7 ");

                body.appendChild(nameEl);
                body.appendChild(metaEl);
                btn.appendChild(dot);
                btn.appendChild(body);
                btn.addEventListener("click", () => selectFeatureFromSearch(feat));
                dom.searchSuggestions.appendChild(btn);
            });

            if (sorted.length > currentSuggestions.length) {
                const footer = document.createElement("div");
                footer.className = "suggestion-footer";
                footer.textContent = "+" + (sorted.length - currentSuggestions.length) + " lokasi lainnya";
                dom.searchSuggestions.appendChild(footer);
            }
        }

        dom.searchSuggestions.hidden = false;
        if (dom.searchInput) dom.searchInput.setAttribute("aria-expanded", "true");
    }

    /* ==========================================================
       Slide-over Panel Daftar Lokasi
       ========================================================== */

    function setLocationPanelOpen(open) {
        if (!dom.locationListPanel) return;
        const willOpen = Boolean(open);
        dom.locationListPanel.classList.toggle("is-open", willOpen);
        dom.locationListPanel.setAttribute("aria-hidden", String(!willOpen));
        if (dom.locationListBtn) {
            dom.locationListBtn.setAttribute("aria-expanded", String(willOpen));
        }
        if (willOpen) {
            if (typeof onOpenListCallback === "function") onOpenListCallback();
            renderLocationList();
        }
    }

    function renderLocationList() {
        if (!dom.locationListBody || !latestSnapshot) return;
        const PB = WebGIS.PopupBuilder;
        const q = panelSearchText.trim().toLowerCase();

        const list = (latestSnapshot.filteredFeatures || []).filter(feat => {
            if (!q) return true;
            const p = feat.properties || {};
            const txt = [
                PB.pick(p, "Nama_Objek", "NAMA_OBJ") || "",
                PB.pick(p, "Sub_Katego", "SUB_KAT") || "",
                PB.pick(p, "Kecamatan", "KECAMATAN") || ""
            ]
                .join(" ")
                .toLowerCase();
            return txt.includes(q);
        });

        if (dom.locationListSub) {
            dom.locationListSub.textContent =
                "Menampilkan " + list.length + " dari " + latestSnapshot.totalFeatures + " objek";
        }

        dom.locationListBody.replaceChildren();

        if (list.length === 0) {
            const empty = document.createElement("p");
            empty.className = "suggestion-empty";
            empty.textContent = "Tidak ada lokasi pada hasil filter saat ini.";
            dom.locationListBody.appendChild(empty);
            return;
        }

        list.forEach(feat => {
            const p = feat.properties || {};
            const cat = p._kat || "Lainnya";
            const nama = PB.pick(p, "Nama_Objek", "NAMA_OBJ") || "Objek";
            const sub = PB.pick(p, "Sub_Katego", "SUB_KAT");
            const kec = PB.pick(p, "Kecamatan", "KECAMATAN");

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "loc-row";

            const dot = document.createElement("span");
            dot.className =
                cat === "Sekolah"
                    ? "suggestion-item__dot suggestion-item__dot--sekolah"
                    : cat === "Pariwisata"
                    ? "suggestion-item__dot suggestion-item__dot--pariwisata"
                    : "suggestion-item__dot suggestion-item__dot--lainnya";

            const body = document.createElement("span");
            body.className = "loc-row__body";

            const nameEl = document.createElement("span");
            nameEl.className = "loc-row__name";
            nameEl.textContent = nama;

            const metaEl = document.createElement("span");
            metaEl.className = "loc-row__meta";
            metaEl.textContent = [sub, kec ? "Kec. " + kec : ""].filter(Boolean).join(" \u00B7 ");

            body.appendChild(nameEl);
            body.appendChild(metaEl);
            btn.appendChild(dot);
            btn.appendChild(body);

            btn.addEventListener("click", () => {
                setLocationPanelOpen(false);
                WebGIS.DataLoader.focusFeature(feat);
            });

            dom.locationListBody.appendChild(btn);
        });
    }

    /* ==========================================================
       Sync Reactive State ke Toolbar & Floating Legend
       ========================================================== */

    function syncState(snapshot) {
        if (!snapshot) return;
        latestSnapshot = snapshot;

        if (dom.toolbarCountVisible) {
            dom.toolbarCountVisible.textContent = String(snapshot.visibleCounts.total);
        }
        if (dom.legendCountSekolah) {
            dom.legendCountSekolah.textContent = String(snapshot.visibleCounts.Sekolah);
        }
        if (dom.legendCountPariwisata) {
            dom.legendCountPariwisata.textContent = String(snapshot.visibleCounts.Pariwisata);
        }
        if (dom.toggleLayerKecamatan) {
            dom.toggleLayerKecamatan.checked = Boolean(snapshot.layerVisible.kecamatan);
        }
        if (dom.toggleLayerKabupaten) {
            dom.toggleLayerKabupaten.checked = Boolean(snapshot.layerVisible.kabupaten);
        }
        if (dom.legendRowKabupaten && snapshot.boundaryAvailable) {
            dom.legendRowKabupaten.hidden = !snapshot.boundaryAvailable.kabupaten;
        }

        // Segmented Category Pills
        dom.categoryBtns.forEach(btn => {
            const active = btn.dataset.category === snapshot.categoryFilter;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-pressed", String(active));
        });

        // Kecamatan & Subkategori Dropdowns
        if (dom.kecamatanFilter && dom.kecamatanFilter.value !== snapshot.kecamatanFilter) {
            dom.kecamatanFilter.value = snapshot.kecamatanFilter;
        }

        const normCat =
            snapshot.categoryFilter === "Sekolah" || snapshot.categoryFilter === "Pariwisata"
                ? snapshot.categoryFilter
                : "Semua";
        if (cachedOptions && normCat !== lastRenderedCategoryForSub) {
            populateSubKategoriDropdown(normCat, snapshot.subKategoriFilter);
        } else if (dom.subKategoriFilter && dom.subKategoriFilter.value !== snapshot.subKategoriFilter) {
            dom.subKategoriFilter.value = snapshot.subKategoriFilter;
        }

        // Cluster Toggle Button
        if (dom.clusterToggleBtn) {
            const on = Boolean(snapshot.clusterEnabled);
            dom.clusterToggleBtn.classList.toggle("is-active", on);
            dom.clusterToggleBtn.setAttribute("aria-pressed", String(on));
        }

        // Search input & Reset button
        if (dom.searchInput && dom.searchInput.value !== snapshot.searchQuery) {
            dom.searchInput.value = snapshot.searchQuery;
        }
        if (dom.clearSearchBtn) {
            dom.clearSearchBtn.hidden = snapshot.searchQuery.trim() === "";
        }
        if (dom.resetFiltersBtn) {
            dom.resetFiltersBtn.hidden = !snapshot.isFiltered;
        }

        if (dom.searchSuggestions && !dom.searchSuggestions.hidden && snapshot.searchQuery.trim() !== "") {
            renderSuggestions(snapshot.searchQuery, snapshot.filteredFeatures);
        } else if (snapshot.searchQuery.trim() === "") {
            closeSuggestions();
        }

        if (dom.locationListPanel && dom.locationListPanel.classList.contains("is-open")) {
            renderLocationList();
        }
    }

    function bindEvents() {
        if (dom.searchInput) {
            dom.searchInput.addEventListener("input", e => {
                const val = e.target.value;
                WebGIS.DataLoader.setSearchQuery(val);
                renderSuggestions(val, WebGIS.DataLoader.getStateSnapshot().filteredFeatures);
            });
            dom.searchInput.addEventListener("focus", () => {
                const val = dom.searchInput.value;
                if (val.trim() !== "") {
                    renderSuggestions(val, WebGIS.DataLoader.getStateSnapshot().filteredFeatures);
                }
            });
            dom.searchInput.addEventListener("keydown", e => {
                if (!dom.searchSuggestions || dom.searchSuggestions.hidden) return;
                if (e.key === "ArrowDown" && currentSuggestions.length > 0) {
                    e.preventDefault();
                    highlightedIndex = (highlightedIndex + 1) % currentSuggestions.length;
                    updateHighlightVisual();
                } else if (e.key === "ArrowUp" && currentSuggestions.length > 0) {
                    e.preventDefault();
                    highlightedIndex = (highlightedIndex - 1 + currentSuggestions.length) % currentSuggestions.length;
                    updateHighlightVisual();
                } else if (e.key === "Enter" && currentSuggestions.length > 0) {
                    e.preventDefault();
                    const pick = highlightedIndex >= 0 ? currentSuggestions[highlightedIndex] : currentSuggestions[0];
                    selectFeatureFromSearch(pick);
                } else if (e.key === "Escape") {
                    closeSuggestions();
                }
            });
        }

        if (dom.clearSearchBtn) {
            dom.clearSearchBtn.addEventListener("click", () => {
                if (dom.searchInput) {
                    dom.searchInput.value = "";
                    dom.searchInput.focus();
                }
                closeSuggestions();
                WebGIS.DataLoader.setSearchQuery("");
            });
        }

        document.addEventListener("click", e => {
            if (dom.searchWrap && !dom.searchWrap.contains(e.target)) closeSuggestions();
        });

        dom.categoryBtns.forEach(btn => {
            btn.addEventListener("click", () => {
                WebGIS.DataLoader.setCategoryFilter(btn.dataset.category, { fitVisible: false });
            });
        });

        if (dom.subKategoriFilter) {
            dom.subKategoriFilter.addEventListener("change", e => {
                WebGIS.DataLoader.setSubKategoriFilter(e.target.value, { fitVisible: true });
            });
        }

        if (dom.kecamatanFilter) {
            dom.kecamatanFilter.addEventListener("change", e => {
                WebGIS.DataLoader.setKecamatanFilter(e.target.value, { zoomToKecamatan: true });
            });
        }

        if (dom.clusterToggleBtn) {
            dom.clusterToggleBtn.addEventListener("click", () => {
                const current = WebGIS.DataLoader.getStateSnapshot().clusterEnabled;
                WebGIS.DataLoader.setClusterEnabled(!current);
            });
        }

        if (dom.resetFiltersBtn) {
            dom.resetFiltersBtn.addEventListener("click", () => {
                if (dom.searchInput) dom.searchInput.value = "";
                closeSuggestions();
                WebGIS.DataLoader.resetFilters();
            });
        }

        // Slide-over Daftar Lokasi Panel
        if (dom.locationListBtn) {
            dom.locationListBtn.addEventListener("click", () => {
                const isOpen = dom.locationListPanel && dom.locationListPanel.classList.contains("is-open");
                setLocationPanelOpen(!isOpen);
            });
        }
        if (dom.closeLocationListBtn) {
            dom.closeLocationListBtn.addEventListener("click", () => setLocationPanelOpen(false));
        }
        if (dom.locationPanelSearch) {
            dom.locationPanelSearch.addEventListener("input", e => {
                panelSearchText = e.target.value;
                renderLocationList();
            });
        }

        // Batas Administrasi toggles di Floating Legend Card
        if (dom.toggleLayerKecamatan) {
            dom.toggleLayerKecamatan.addEventListener("change", e => {
                WebGIS.DataLoader.setBoundaryVisibility("kecamatan", e.target.checked);
            });
        }
        if (dom.toggleLayerKabupaten) {
            dom.toggleLayerKabupaten.addEventListener("change", e => {
                WebGIS.DataLoader.setBoundaryVisibility("kabupaten", e.target.checked);
            });
        }
    }

    function init(options) {
        const opts = options || {};
        if (typeof opts.onOpenList === "function") onOpenListCallback = opts.onOpenList;
        cacheDom();
        bindEvents();
    }

    WebGIS.FilterSearch = {
        init,
        populateOptions,
        syncState,
        setLocationPanelOpen,
        closeSuggestions
    };
})(window);
