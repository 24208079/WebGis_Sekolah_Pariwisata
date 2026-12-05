/* ==========================================================
   popup-builder.js (Enterprise 5-Tab SPA)
   Popup Leaflet & Slide-over Panel Detail berbasis DOM API
   (100% anti-XSS tanpa innerHTML), mendukung foto + fallback
   visual kategori, Rute OSRM, dan Rute Google Maps.
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});
    const SVG_NS = "http://www.w3.org/2000/svg";
    const EMPTY_TEXT = "Tidak tersedia";

    function pick(props, ...keys) {
        if (!props) return null;
        for (let i = 0; i < keys.length; i++) {
            const val = props[keys[i]];
            if (val !== undefined && val !== null && String(val).trim() !== "") {
                return String(val).trim();
            }
        }
        return null;
    }

    function normalizeCategory(raw) {
        const text = raw ? String(raw).trim() : "";
        if (text === "Pendidikan" || text === "Sekolah") return "Sekolah";
        if (text === "Pariwisata") return "Pariwisata";
        return text || "Lainnya";
    }

    function safeUrl(value) {
        if (!value) return null;
        const text = String(value).trim();
        try {
            const parsed = new URL(text);
            if (parsed.protocol === "http:" || parsed.protocol === "https:") {
                return parsed.href;
            }
        } catch (_) {
            return null;
        }
        return null;
    }

    function getLatLng(feature) {
        if (
            feature &&
            feature.geometry &&
            Array.isArray(feature.geometry.coordinates) &&
            feature.geometry.coordinates.length >= 2
        ) {
            const lng = Number(feature.geometry.coordinates[0]);
            const lat = Number(feature.geometry.coordinates[1]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                return { lat, lng };
            }
        }
        return null;
    }

    function formatCoordText(latlng) {
        if (!latlng) return EMPTY_TEXT;
        return latlng.lat.toFixed(6) + ", " + latlng.lng.toFixed(6);
    }

    function getLocationSummary(props) {
        const alamat = pick(props, "Alamat", "ALAMAT");
        const desa = pick(props, "Desa_Kel", "DESA_KEL");
        const kec = pick(props, "Kecamatan", "KECAMATAN");
        const kab = pick(props, "Kabupaten", "KABUPATEN");

        const parts = [];
        if (alamat) parts.push(alamat);
        if (desa) parts.push(desa);
        if (kec) parts.push("Kec. " + kec);
        if (kab) parts.push(kab);
        return parts.length > 0 ? parts.join(", ") : EMPTY_TEXT;
    }

    function getPhotoUrl(props) {
        return safeUrl(
            pick(props, "FOTO_URL", "Foto_URL", "FOTO", "Foto", "IMAGE_URL", "Image_URL", "GAMBAR", "Gambar")
        );
    }

    function el(tag, className, textContent) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (textContent !== undefined && textContent !== null) {
            node.textContent = String(textContent);
        }
        return node;
    }

    function createSvgIcon(type) {
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("width", "14");
        svg.setAttribute("height", "14");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");

        if (type === "pin") {
            const p = document.createElementNS(SVG_NS, "path");
            p.setAttribute("d", "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z");
            const c = document.createElementNS(SVG_NS, "circle");
            c.setAttribute("cx", "12");
            c.setAttribute("cy", "10");
            c.setAttribute("r", "3");
            svg.appendChild(p);
            svg.appendChild(c);
        } else if (type === "coord") {
            const c = document.createElementNS(SVG_NS, "circle");
            c.setAttribute("cx", "12");
            c.setAttribute("cy", "12");
            c.setAttribute("r", "3");
            const p = document.createElementNS(SVG_NS, "path");
            p.setAttribute("d", "M12 2v4M12 18v4M2 12h4M18 12h4");
            svg.appendChild(c);
            svg.appendChild(p);
        } else if (type === "route") {
            const c1 = document.createElementNS(SVG_NS, "circle");
            c1.setAttribute("cx", "6");
            c1.setAttribute("cy", "19");
            c1.setAttribute("r", "3");
            const c2 = document.createElementNS(SVG_NS, "circle");
            c2.setAttribute("cx", "18");
            c2.setAttribute("cy", "5");
            c2.setAttribute("r", "3");
            const p = document.createElementNS(SVG_NS, "path");
            p.setAttribute("d", "M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15");
            svg.appendChild(c1);
            svg.appendChild(c2);
            svg.appendChild(p);
        } else if (type === "external") {
            const p1 = document.createElementNS(SVG_NS, "path");
            p1.setAttribute("d", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6");
            const poly = document.createElementNS(SVG_NS, "polyline");
            poly.setAttribute("points", "15 3 21 3 21 9");
            const l = document.createElementNS(SVG_NS, "line");
            l.setAttribute("x1", "10");
            l.setAttribute("y1", "14");
            l.setAttribute("x2", "21");
            l.setAttribute("y2", "3");
            svg.appendChild(p1);
            svg.appendChild(poly);
            svg.appendChild(l);
        }
        return svg;
    }

    function getCategoryTagClass(category) {
        if (category === "Sekolah") return "tag tag--blue";
        if (category === "Pariwisata") return "tag tag--amber";
        return "tag tag--neutral";
    }

    function createMediaPlaceholder(category, subCategory, kecamatan) {
        const variant =
            category === "Sekolah"
                ? "detail-media-placeholder--sekolah"
                : category === "Pariwisata"
                ? "detail-media-placeholder--pariwisata"
                : "";
        const wrap = el("div", ("detail-media-placeholder " + variant).trim());

        const iconWrap = el("div", "detail-media-placeholder__icon-wrap");
        const iconImg = el("img", "detail-media-placeholder__icon");
        iconImg.src =
            category === "Sekolah"
                ? "assets/icons/sekolah.svg"
                : category === "Pariwisata"
                ? "assets/icons/pariwisata.svg"
                : "assets/icons/lainnya.svg";
        iconImg.alt = "";
        iconWrap.appendChild(iconImg);

        const textWrap = el("div", "detail-media-placeholder__text");
        textWrap.appendChild(
            el(
                "span",
                "detail-media-placeholder__title",
                subCategory || (category === "Sekolah" ? "Fasilitas Sekolah" : "Destinasi Pariwisata")
            )
        );
        textWrap.appendChild(
            el(
                "span",
                "detail-media-placeholder__sub",
                kecamatan ? "Kec. " + kecamatan + " \u00B7 Kota Kotamobagu" : "Kota Kotamobagu"
            )
        );

        wrap.appendChild(iconWrap);
        wrap.appendChild(textWrap);
        return wrap;
    }

    function createPopupContent(feature, callbacks) {
        const props = (feature && feature.properties) || {};
        const category = props._kat || normalizeCategory(pick(props, "Kategori", "KATEGORI"));
        const subCategory = pick(props, "Sub_Katego", "SUB_KAT");
        const nama = pick(props, "Nama_Objek", "NAMA_OBJ") || EMPTY_TEXT;
        const fotoUrl = getPhotoUrl(props);
        const latlng = getLatLng(feature);

        const root = el("div", "wg-popup");

        const badges = el("div", "wg-popup__badges");
        badges.appendChild(el("span", getCategoryTagClass(category), category));
        if (subCategory) badges.appendChild(el("span", "tag tag--neutral", subCategory));
        root.appendChild(badges);

        root.appendChild(el("h3", "wg-popup__title", nama));

        if (fotoUrl) {
            const img = el("img", "wg-popup__img");
            img.src = fotoUrl;
            img.alt = "Foto " + nama;
            img.loading = "lazy";
            img.addEventListener("error", () => img.remove());
            root.appendChild(img);
        }

        const meta = el("div", "wg-popup__meta");

        const locRow = el("div", "wg-popup__row");
        locRow.appendChild(createSvgIcon("pin"));
        locRow.appendChild(el("span", "", getLocationSummary(props)));
        meta.appendChild(locRow);

        const coordRow = el("div", "wg-popup__row");
        coordRow.appendChild(createSvgIcon("coord"));
        coordRow.appendChild(el("span", "mono", formatCoordText(latlng)));
        meta.appendChild(coordRow);

        root.appendChild(meta);

        // Aksi Popup: Lihat Detail, Rute OSRM, dan Rute Google Maps
        const actions = el("div", "wg-popup__actions");

        const detailBtn = el("button", "btn btn--primary btn--sm", "Lihat Detail");
        detailBtn.type = "button";
        detailBtn.addEventListener("click", event => {
            event.stopPropagation();
            if (callbacks && typeof callbacks.onShowDetail === "function") {
                callbacks.onShowDetail(feature);
            }
        });
        actions.appendChild(detailBtn);

        const routeBtn = el("button", "btn btn--outline btn--sm");
        routeBtn.type = "button";
        routeBtn.appendChild(createSvgIcon("route"));
        routeBtn.appendChild(el("span", "", "Rute Peta"));
        routeBtn.addEventListener("click", event => {
            event.stopPropagation();
            if (callbacks && typeof callbacks.onRouteToFeature === "function") {
                callbacks.onRouteToFeature(feature);
            }
        });
        actions.appendChild(routeBtn);

        if (latlng) {
            const gmaps = el("a", "btn btn--outline btn--sm btn--full");
            gmaps.href =
                "https://www.google.com/maps/dir/?api=1&destination=" +
                encodeURIComponent(latlng.lat + "," + latlng.lng);
            gmaps.target = "_blank";
            gmaps.rel = "noopener noreferrer";
            gmaps.appendChild(el("span", "", "Rute Google Maps"));
            gmaps.appendChild(createSvgIcon("external"));
            actions.appendChild(gmaps);
        }

        root.appendChild(actions);
        return root;
    }

    function createDetailField(label, value, isMono) {
        const field = el("div", "detail-field");
        field.appendChild(el("span", "detail-field__label", label));
        field.appendChild(
            el(
                "span",
                isMono ? "detail-field__value mono" : "detail-field__value",
                value || EMPTY_TEXT
            )
        );
        return field;
    }

    function renderDetailPanel(containerEl, feature, contextStats, callbacks) {
        if (!containerEl || !feature) return;
        containerEl.replaceChildren();

        const props = feature.properties || {};
        const category = props._kat || normalizeCategory(pick(props, "Kategori", "KATEGORI"));
        const rawCategory = pick(props, "Kategori", "KATEGORI");
        const subCategory = pick(props, "Sub_Katego", "SUB_KAT");
        const nama = pick(props, "Nama_Objek", "NAMA_OBJ") || EMPTY_TEXT;
        const idObjek = pick(props, "ID", "Id", "id");
        const alamat = pick(props, "Alamat", "ALAMAT");
        const desa = pick(props, "Desa_Kel", "DESA_KEL");
        const kecamatan = pick(props, "Kecamatan", "KECAMATAN");
        const kabupaten = pick(props, "Kabupaten", "KABUPATEN");
        const fotoUrl = getPhotoUrl(props);
        const webUrl = safeUrl(pick(props, "WEBSITE", "Website"));
        const latlng = getLatLng(feature);

        const accentCls =
            category === "Pariwisata" ? "detail-accent detail-accent--pariwisata" : "detail-accent";
        containerEl.appendChild(el("div", accentCls));

        const header = el("div", "detail-header");
        const headerLeft = el("div", "detail-header__left");

        const badges = el("div", "detail-badges");
        badges.appendChild(el("span", getCategoryTagClass(category), category));
        if (idObjek) badges.appendChild(el("span", "detail-id", idObjek));
        headerLeft.appendChild(badges);
        headerLeft.appendChild(el("h2", "detail-title", nama));
        if (subCategory) headerLeft.appendChild(el("p", "detail-sub", subCategory));
        header.appendChild(headerLeft);

        const closeBtn = el("button", "panel-close-btn", "\u00D7");
        closeBtn.type = "button";
        closeBtn.setAttribute("aria-label", "Tutup panel detail");
        closeBtn.addEventListener("click", () => {
            if (callbacks && typeof callbacks.onClose === "function") callbacks.onClose();
        });
        header.appendChild(closeBtn);
        containerEl.appendChild(header);

        const body = el("div", "detail-body");

        // Foto dengan fallback kartu visual kategori (tanpa broken image)
        const mediaBox = el("div", "detail-media");
        if (fotoUrl) {
            const img = el("img", "detail-img");
            img.src = fotoUrl;
            img.alt = "Foto " + nama;
            img.loading = "lazy";
            img.addEventListener("error", () => {
                mediaBox.replaceChildren();
                mediaBox.appendChild(createMediaPlaceholder(category, subCategory, kecamatan));
            });
            mediaBox.appendChild(img);
        } else {
            mediaBox.appendChild(createMediaPlaceholder(category, subCategory, kecamatan));
        }
        body.appendChild(mediaBox);

        const grid = el("div", "detail-grid");
        const catDisplay =
            rawCategory && rawCategory !== category ? category + " (" + rawCategory + ")" : category;
        grid.appendChild(createDetailField("Kategori", catDisplay, false));
        grid.appendChild(createDetailField("Subkategori", subCategory || EMPTY_TEXT, false));
        if (alamat) grid.appendChild(createDetailField("Alamat", alamat, false));
        if (desa) grid.appendChild(createDetailField("Desa / Kelurahan", desa, false));
        grid.appendChild(createDetailField("Kecamatan", kecamatan || EMPTY_TEXT, false));
        grid.appendChild(createDetailField("Kabupaten / Kota", kabupaten || EMPTY_TEXT, false));
        grid.appendChild(createDetailField("Koordinat (WGS 1984)", formatCoordText(latlng), true));
        body.appendChild(grid);

        if (kecamatan && contextStats && contextStats.kecamatanMap && contextStats.kecamatanMap[kecamatan]) {
            const kStat = contextStats.kecamatanMap[kecamatan];
            const ctxBox = el("div", "detail-context");
            ctxBox.textContent =
                "Kec. " +
                kecamatan +
                " memiliki total " +
                kStat.total +
                " objek terpetakan (" +
                kStat.sekolah +
                " Sekolah & " +
                kStat.pariwisata +
                " Pariwisata).";
            body.appendChild(ctxBox);
        }

        const actions = el("div", "detail-actions");

        const routeBtn = el("button", "btn btn--primary btn--sm btn--full");
        routeBtn.type = "button";
        routeBtn.appendChild(createSvgIcon("route"));
        routeBtn.appendChild(el("span", "", "Rute ke Lokasi (Peta)"));
        routeBtn.addEventListener("click", () => {
            if (callbacks && typeof callbacks.onRouteToFeature === "function") {
                callbacks.onRouteToFeature(feature);
            }
        });
        actions.appendChild(routeBtn);

        const focusBtn = el("button", "btn btn--outline btn--sm", "Pusatkan Peta");
        focusBtn.type = "button";
        focusBtn.addEventListener("click", () => {
            if (callbacks && typeof callbacks.onFocusFeature === "function") {
                callbacks.onFocusFeature(feature);
            }
        });
        actions.appendChild(focusBtn);

        const copyBtn = el("button", "btn btn--outline btn--sm", "Salin Koordinat");
        copyBtn.type = "button";
        copyBtn.addEventListener("click", () => {
            if (!latlng) return;
            const coordStr = formatCoordText(latlng);
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard
                    .writeText(coordStr)
                    .then(() => {
                        copyBtn.textContent = "Tersalin!";
                        setTimeout(() => { copyBtn.textContent = "Salin Koordinat"; }, 1600);
                    })
                    .catch(() => {});
            }
        });
        actions.appendChild(copyBtn);

        if (latlng) {
            const gmapsLink = el("a", "btn btn--outline btn--sm btn--full");
            gmapsLink.href =
                "https://www.google.com/maps/dir/?api=1&destination=" +
                encodeURIComponent(latlng.lat + "," + latlng.lng);
            gmapsLink.target = "_blank";
            gmapsLink.rel = "noopener noreferrer";
            gmapsLink.appendChild(el("span", "", "Rute Google Maps"));
            gmapsLink.appendChild(createSvgIcon("external"));
            actions.appendChild(gmapsLink);
        }

        if (webUrl) {
            const webLink = el("a", "btn btn--outline btn--sm btn--full");
            webLink.href = webUrl;
            webLink.target = "_blank";
            webLink.rel = "noopener noreferrer";
            webLink.appendChild(el("span", "", "Kunjungi Website"));
            webLink.appendChild(createSvgIcon("external"));
            actions.appendChild(webLink);
        }

        body.appendChild(actions);
        containerEl.appendChild(body);
    }

    WebGIS.PopupBuilder = {
        pick,
        normalizeCategory,
        safeUrl,
        getLatLng,
        formatCoordText,
        createPopupContent,
        renderDetailPanel
    };
})(window);
