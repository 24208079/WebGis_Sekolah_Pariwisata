/* ==========================================================
   export-report.js (Enterprise 5-Tab SPA)
   - Halaman Data & Laporan: Tabel Interaktif 68 Objek
     (cari, filter, sort kolom, dan tombol "Lihat di Peta")
   - Export Excel (.xlsx via SheetJS) & CSV (UTF-8 BOM)
   - Download Laporan PDF Landscape A4 (html2canvas + jsPDF)
   - Print Peta (@media print) dengan pengaman SPA hidden map
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});
    const dom = {};

    let toastFn = null;
    let onNavigateFn = null;
    let ensureMapVisibleFn = null;
    let isExportingPdf = false;

    const tableState = {
        query: "",
        category: "Semua",
        kecamatan: "Semua",
        sortField: "nama",
        sortDir: "asc"
    };

    function notify(message, type) {
        if (typeof toastFn === "function") toastFn(message, type || "info");
    }

    function cacheDom() {
        dom.btnExportExcel = document.getElementById("btnExportExcel");
        dom.btnExportCsv = document.getElementById("btnExportCsv");
        dom.btnExportPdf = document.getElementById("btnExportPdf");
        dom.btnExportPdfLabel = document.getElementById("btnExportPdfLabel");
        dom.btnPrintMap = document.getElementById("btnPrintMap");

        dom.tableSearchInput = document.getElementById("tableSearchInput");
        dom.tableCategoryFilter = document.getElementById("tableCategoryFilter");
        dom.tableKecamatanFilter = document.getElementById("tableKecamatanFilter");
        dom.tableResetBtn = document.getElementById("tableResetBtn");
        dom.tableCountSummary = document.getElementById("tableCountSummary");
        dom.dataTableBody = document.getElementById("dataTableBody");
        dom.sortBtns = Array.from(document.querySelectorAll(".sort-btn[data-sort]"));

        dom.printReportMeta = document.getElementById("printReportMeta");
        dom.printSummarySection = document.getElementById("printSummarySection");
    }

    function getDateStamp() {
        const now = new Date();
        return (
            now.getFullYear() +
            "-" +
            String(now.getMonth() + 1).padStart(2, "0") +
            "-" +
            String(now.getDate()).padStart(2, "0")
        );
    }

    function getReadableDate() {
        try {
            return new Date().toLocaleDateString("id-ID", {
                day: "2-digit",
                month: "long",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit"
            });
        } catch (_) {
            return getDateStamp();
        }
    }

    /* ==========================================================
       1. Tabel Interaktif Data & Laporan (DOM API Anti-XSS)
       ========================================================== */

    function populateTableKecamatan(filterOptions) {
        if (!dom.tableKecamatanFilter || !filterOptions || !Array.isArray(filterOptions.kecamatan)) {
            return;
        }
        dom.tableKecamatanFilter.replaceChildren();
        const def = document.createElement("option");
        def.value = "Semua";
        def.textContent = "Semua Kecamatan";
        dom.tableKecamatanFilter.appendChild(def);

        filterOptions.kecamatan.forEach(item => {
            const opt = document.createElement("option");
            opt.value = item.value;
            opt.textContent = item.value;
            dom.tableKecamatanFilter.appendChild(opt);
        });
    }

    function getTableFilteredFeatures() {
        const PB = WebGIS.PopupBuilder;
        const all = WebGIS.DataLoader.getAllFeatures();
        const q = tableState.query.trim().toLowerCase();

        const filtered = all.filter(feat => {
            const p = feat.properties || {};
            const cat = p._kat || "Lainnya";
            const kec = PB.pick(p, "Kecamatan", "KECAMATAN") || "";
            if (tableState.category !== "Semua" && cat !== tableState.category) return false;
            if (tableState.kecamatan !== "Semua" && kec !== tableState.kecamatan) return false;
            if (q) {
                const text = [
                    PB.pick(p, "Nama_Objek", "NAMA_OBJ") || "",
                    PB.pick(p, "Sub_Katego", "SUB_KAT") || "",
                    kec,
                    PB.pick(p, "ID") || ""
                ]
                    .join(" ")
                    .toLowerCase();
                if (!text.includes(q)) return false;
            }
            return true;
        });

        const getSortVal = (feat, field) => {
            const p = feat.properties || {};
            if (field === "kategori") return p._kat || "";
            if (field === "subkategori") return PB.pick(p, "Sub_Katego", "SUB_KAT") || "";
            if (field === "kecamatan") return PB.pick(p, "Kecamatan", "KECAMATAN") || "";
            return PB.pick(p, "Nama_Objek", "NAMA_OBJ") || "";
        };

        const dir = tableState.sortDir === "desc" ? -1 : 1;
        filtered.sort((a, b) =>
            getSortVal(a, tableState.sortField).localeCompare(
                getSortVal(b, tableState.sortField),
                "id"
            ) * dir
        );

        return filtered;
    }

    function updateSortIndicators() {
        dom.sortBtns.forEach(btn => {
            const ind = btn.querySelector(".sort-ind");
            if (!ind) return;
            if (btn.dataset.sort === tableState.sortField) {
                ind.textContent = tableState.sortDir === "asc" ? "\u25B2" : "\u25BC";
            } else {
                ind.textContent = "";
            }
        });
    }

    function renderDataTable() {
        if (!dom.dataTableBody) return;
        const PB = WebGIS.PopupBuilder;
        const allCount = WebGIS.DataLoader.getAllFeatures().length;
        const rows = getTableFilteredFeatures();

        if (dom.tableCountSummary) {
            dom.tableCountSummary.textContent =
                "Menampilkan " + rows.length + " dari " + allCount + " objek";
        }

        updateSortIndicators();
        dom.dataTableBody.replaceChildren();

        if (rows.length === 0) {
            const tr = document.createElement("tr");
            const td = document.createElement("td");
            td.colSpan = 7;
            td.className = "table-empty-cell";
            td.textContent = "Tidak ada data yang cocok dengan filter pencarian.";
            tr.appendChild(td);
            dom.dataTableBody.appendChild(tr);
            return;
        }

        rows.forEach((feat, idx) => {
            const p = feat.properties || {};
            const cat = p._kat || "Lainnya";
            const nama = PB.pick(p, "Nama_Objek", "NAMA_OBJ") || "-";
            const sub = PB.pick(p, "Sub_Katego", "SUB_KAT") || "-";
            const kec = PB.pick(p, "Kecamatan", "KECAMATAN") || "-";
            const ll = PB.getLatLng(feat);

            const tr = document.createElement("tr");

            const tdNo = document.createElement("td");
            tdNo.className = "col-no";
            tdNo.textContent = String(idx + 1);

            const tdName = document.createElement("td");
            const strong = document.createElement("strong");
            strong.textContent = nama;
            tdName.appendChild(strong);

            const tdCat = document.createElement("td");
            const badge = document.createElement("span");
            badge.className =
                cat === "Sekolah"
                    ? "tag tag--blue"
                    : cat === "Pariwisata"
                    ? "tag tag--amber"
                    : "tag tag--neutral";
            badge.textContent = cat;
            tdCat.appendChild(badge);

            const tdSub = document.createElement("td");
            tdSub.textContent = sub;

            const tdKec = document.createElement("td");
            tdKec.textContent = kec;

            const tdCoord = document.createElement("td");
            tdCoord.className = "mono";
            tdCoord.textContent = PB.formatCoordText(ll);

            const tdAct = document.createElement("td");
            tdAct.className = "col-action";
            const btnView = document.createElement("button");
            btnView.type = "button";
            btnView.className = "btn btn--outline btn--sm";
            btnView.textContent = "Lihat di Peta";
            btnView.addEventListener("click", () => {
                if (typeof onNavigateFn === "function") {
                    onNavigateFn("map", { focusFeature: feat });
                } else {
                    WebGIS.DataLoader.focusFeature(feat);
                }
            });
            tdAct.appendChild(btnView);

            tr.appendChild(tdNo);
            tr.appendChild(tdName);
            tr.appendChild(tdCat);
            tr.appendChild(tdSub);
            tr.appendChild(tdKec);
            tr.appendChild(tdCoord);
            tr.appendChild(tdAct);

            dom.dataTableBody.appendChild(tr);
        });
    }

    /* ==========================================================
       2. Export Excel (.xlsx) & CSV (UTF-8 BOM)
       ========================================================== */

    function buildExportRows(features) {
        const PB = WebGIS.PopupBuilder;
        return (features || []).map((feat, idx) => {
            const p = feat.properties || {};
            const ll = PB.getLatLng(feat);
            const alamat = PB.pick(p, "Alamat", "ALAMAT") || PB.pick(p, "Desa_Kel", "DESA_KEL") || "-";
            return {
                No: idx + 1,
                ID: PB.pick(p, "ID", "Id", "id") || "-",
                "Nama Objek": PB.pick(p, "Nama_Objek", "NAMA_OBJ") || "-",
                Jenis: p._kat || PB.normalizeCategory(PB.pick(p, "Kategori", "KATEGORI")),
                "Sub-Kategori": PB.pick(p, "Sub_Katego", "SUB_KAT") || "-",
                Kecamatan: PB.pick(p, "Kecamatan", "KECAMATAN") || "-",
                Alamat: alamat,
                "Kabupaten/Kota": PB.pick(p, "Kabupaten", "KABUPATEN") || "Kota Kotamobagu",
                Latitude: ll ? Number(ll.lat.toFixed(6)) : "",
                Longitude: ll ? Number(ll.lng.toFixed(6)) : ""
            };
        });
    }

    function escapeCsvCell(value) {
        const str = value === null || value === undefined ? "" : String(value);
        return /[",\r\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
    }

    function generateCsvString(rows) {
        if (!rows || rows.length === 0) return "";
        const headers = Object.keys(rows[0]);
        const lines = [headers.map(escapeCsvCell).join(",")];
        rows.forEach(r => lines.push(headers.map(h => escapeCsvCell(r[h])).join(",")));
        return "\uFEFF" + lines.join("\r\n");
    }

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function getActiveExportFeatures() {
        const tableRows = getTableFilteredFeatures();
        return tableRows.length > 0 ? tableRows : WebGIS.DataLoader.getFilteredFeatures();
    }

    function exportToCsv() {
        const features = getActiveExportFeatures();
        if (!features || features.length === 0) {
            notify("Tidak ada data untuk diekspor.", "warn");
            return null;
        }
        const rows = buildExportRows(features);
        const csvContent = generateCsvString(rows);
        const filename = "WebGIS_Kotamobagu_" + getDateStamp() + ".csv";
        triggerDownload(new Blob([csvContent], { type: "text/csv;charset=utf-8;" }), filename);
        notify("Berhasil mengunduh " + rows.length + " objek ke " + filename + ".", "success");
        return { filename, count: rows.length, csvContent };
    }

    function exportToExcel() {
        const features = getActiveExportFeatures();
        if (!features || features.length === 0) {
            notify("Tidak ada data untuk diekspor.", "warn");
            return null;
        }
        const rows = buildExportRows(features);

        if (typeof global.XLSX === "undefined") {
            notify("SheetJS tidak tersedia \u2014 dialihkan ke ekspor CSV (UTF-8 BOM).", "warn");
            return exportToCsv();
        }

        const stats = WebGIS.DataLoader.computeStatistics();
        const summaryRows = stats.kecamatanRanking.map(item => ({
            Ranking: item.rank,
            Kecamatan: item.kecamatan,
            Sekolah: item.sekolah,
            Pariwisata: item.pariwisata,
            "Total Objek": item.total
        }));
        summaryRows.push({
            Ranking: "",
            Kecamatan: "TOTAL KOTA KOTAMOBAGU",
            Sekolah: stats.totalSekolah,
            Pariwisata: stats.totalPariwisata,
            "Total Objek": stats.total
        });

        const wb = global.XLSX.utils.book_new();
        const wsData = global.XLSX.utils.json_to_sheet(rows);
        wsData["!cols"] = [
            { wch: 5 }, { wch: 10 }, { wch: 36 }, { wch: 12 }, { wch: 24 },
            { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 12 }, { wch: 13 }
        ];
        global.XLSX.utils.book_append_sheet(wb, wsData, "Data Objek");

        const wsSummary = global.XLSX.utils.json_to_sheet(summaryRows);
        wsSummary["!cols"] = [{ wch: 10 }, { wch: 24 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
        global.XLSX.utils.book_append_sheet(wb, wsSummary, "Ringkasan Kecamatan");

        const filename = "WebGIS_Kotamobagu_" + getDateStamp() + ".xlsx";
        global.XLSX.writeFile(wb, filename);
        notify("Berhasil mengunduh " + rows.length + " objek ke " + filename + ".", "success");
        return { filename, count: rows.length };
    }

    /* ==========================================================
       3. Download Laporan PDF Landscape A4 & Print Map
       ========================================================== */

    function setPdfLoading(loading) {
        isExportingPdf = loading;
        if (dom.btnExportPdf) dom.btnExportPdf.disabled = loading;
        if (dom.btnExportPdfLabel) {
            dom.btnExportPdfLabel.textContent = loading ? "Menyiapkan PDF..." : "Download Laporan PDF";
        }
    }

    function waitMs(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    function exportToPdf() {
        if (isExportingPdf) return Promise.resolve(null);

        if (
            typeof global.html2canvas !== "function" ||
            !global.jspdf ||
            typeof global.jspdf.jsPDF !== "function"
        ) {
            notify("Library jsPDF atau html2canvas tidak tersedia.", "error");
            return Promise.resolve(null);
        }

        setPdfLoading(true);
        notify("Menyiapkan peta & laporan PDF Landscape A4...", "info");

        const prepare =
            typeof ensureMapVisibleFn === "function"
                ? Promise.resolve(ensureMapVisibleFn()).then(() => waitMs(350))
                : Promise.resolve();

        return prepare
            .then(() => {
                const mapEl = document.getElementById("map");
                if (!mapEl) throw new Error("Elemen peta tidak ditemukan");
                return global.html2canvas(mapEl, {
                    useCORS: true,
                    allowTaint: false,
                    scale: 1.5,
                    logging: false,
                    backgroundColor: "#F8FAFC",
                    ignoreElements: el =>
                        Boolean(el.classList && el.classList.contains("leaflet-control-container"))
                });
            })
            .then(canvas => {
                const imgData = canvas.toDataURL("image/png");
                const JsPDF = global.jspdf.jsPDF;
                const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
                const snap = WebGIS.DataLoader.getStateSnapshot();
                const stats = WebGIS.DataLoader.computeStatistics();

                // Header Bar
                doc.setFillColor(15, 23, 42);
                doc.rect(0, 0, 297, 20, "F");
                doc.setTextColor(255, 255, 255);
                doc.setFont("helvetica", "bold");
                doc.setFontSize(13.5);
                doc.text("Laporan Pemetaan WebGIS Sekolah & Pariwisata Kota Kotamobagu", 12, 9.5);
                doc.setFont("helvetica", "normal");
                doc.setFontSize(8.5);
                doc.text(
                    "Tanggal Unduh: " +
                        getReadableDate() +
                        "   |   CRS: WGS 1984 (EPSG:4326)   |   Objek: " +
                        snap.visibleCounts.total +
                        " / " +
                        stats.total,
                    12,
                    15.5
                );

                // Peta (Kiri)
                const mapX = 12;
                const mapY = 26;
                const mapW = 186;
                const mapH = 132;
                doc.setDrawColor(203, 213, 225);
                doc.setLineWidth(0.4);
                doc.rect(mapX - 0.3, mapY - 0.3, mapW + 0.6, mapH + 0.6);
                doc.addImage(imgData, "PNG", mapX, mapY, mapW, mapH);

                // Legenda Bawah Peta
                const legY = mapY + mapH + 6;
                doc.setFillColor(248, 250, 252);
                doc.setDrawColor(226, 232, 240);
                doc.roundedRect(mapX, legY, mapW, 24, 2, 2, "FD");
                doc.setTextColor(15, 23, 42);
                doc.setFont("helvetica", "bold");
                doc.setFontSize(8.5);
                doc.text("LEGENDA PETA", mapX + 4, legY + 6.5);

                doc.setFont("helvetica", "normal");
                doc.setFontSize(8);
                doc.setFillColor(37, 99, 235);
                doc.circle(mapX + 6, legY + 13.5, 2, "F");
                doc.text("Fasilitas Sekolah (" + stats.totalSekolah + ")", mapX + 10, legY + 14.5);

                doc.setFillColor(245, 158, 11);
                doc.circle(mapX + 58, legY + 13.5, 2, "F");
                doc.text("Objek Pariwisata (" + stats.totalPariwisata + ")", mapX + 62, legY + 14.5);

                doc.setDrawColor(5, 150, 105);
                doc.setLineWidth(0.8);
                doc.line(mapX + 112, legY + 13.5, mapX + 120, legY + 13.5);
                doc.text("Batas Kecamatan", mapX + 122, legY + 14.5);

                doc.setDrawColor(51, 65, 85);
                doc.line(mapX + 154, legY + 13.5, mapX + 162, legY + 13.5);
                doc.text("Batas Kota", mapX + 164, legY + 14.5);

                // Kolom Kanan: Ringkasan & Tabel per Kecamatan
                const rightX = 204;
                const rightW = 81;

                doc.setFillColor(248, 250, 252);
                doc.setDrawColor(226, 232, 240);
                doc.roundedRect(rightX, mapY, rightW, 32, 2, 2, "FD");
                doc.setTextColor(15, 23, 42);
                doc.setFont("helvetica", "bold");
                doc.setFontSize(9.5);
                doc.text("Ringkasan Dataset", rightX + 4, mapY + 7);

                const colW = (rightW - 8) / 3;
                [
                    { lbl: "Total", val: String(stats.total), c: [15, 23, 42] },
                    { lbl: "Sekolah", val: String(stats.totalSekolah), c: [37, 99, 235] },
                    { lbl: "Wisata", val: String(stats.totalPariwisata), c: [217, 119, 6] }
                ].forEach((it, idx) => {
                    const bx = rightX + 4 + idx * colW;
                    doc.setFont("helvetica", "normal");
                    doc.setFontSize(7.5);
                    doc.setTextColor(100, 116, 139);
                    doc.text(it.lbl, bx + 2, mapY + 15);
                    doc.setFont("helvetica", "bold");
                    doc.setFontSize(14);
                    doc.setTextColor(it.c[0], it.c[1], it.c[2]);
                    doc.text(it.val, bx + 2, mapY + 24);
                });

                const tblY = mapY + 38;
                doc.setTextColor(15, 23, 42);
                doc.setFont("helvetica", "bold");
                doc.setFontSize(9.5);
                doc.text("Statistik per Kecamatan", rightX, tblY);

                const headY = tblY + 4;
                const rowH = 8;
                doc.setFillColor(37, 99, 235);
                doc.rect(rightX, headY, rightW, rowH, "F");
                doc.setTextColor(255, 255, 255);
                doc.setFont("helvetica", "bold");
                doc.setFontSize(7.5);
                doc.text("Kecamatan", rightX + 2.5, headY + 5.3);
                doc.text("Sekolah", rightX + 46, headY + 5.3, { align: "right" });
                doc.text("Wisata", rightX + 62, headY + 5.3, { align: "right" });
                doc.text("Total", rightX + 78, headY + 5.3, { align: "right" });

                let curY = headY + rowH;
                stats.kecamatanRanking.forEach((row, idx) => {
                    if (idx % 2 === 1) {
                        doc.setFillColor(248, 250, 252);
                        doc.rect(rightX, curY, rightW, rowH, "F");
                    }
                    doc.setDrawColor(226, 232, 240);
                    doc.line(rightX, curY + rowH, rightX + rightW, curY + rowH);
                    doc.setTextColor(15, 23, 42);
                    doc.setFont("helvetica", "normal");
                    doc.setFontSize(7.5);
                    doc.text(row.kecamatan, rightX + 2.5, curY + 5.3);
                    doc.text(String(row.sekolah), rightX + 46, curY + 5.3, { align: "right" });
                    doc.text(String(row.pariwisata), rightX + 62, curY + 5.3, { align: "right" });
                    doc.setFont("helvetica", "bold");
                    doc.text(String(row.total), rightX + 78, curY + 5.3, { align: "right" });
                    curY += rowH;
                });

                doc.setFillColor(226, 232, 240);
                doc.rect(rightX, curY, rightW, rowH, "F");
                doc.setTextColor(15, 23, 42);
                doc.setFont("helvetica", "bold");
                doc.text("TOTAL", rightX + 2.5, curY + 5.3);
                doc.text(String(stats.totalSekolah), rightX + 46, curY + 5.3, { align: "right" });
                doc.text(String(stats.totalPariwisata), rightX + 62, curY + 5.3, { align: "right" });
                doc.text(String(stats.total), rightX + 78, curY + 5.3, { align: "right" });

                // Footer
                doc.setFont("helvetica", "normal");
                doc.setFontSize(7.5);
                doc.setTextColor(100, 116, 139);
                doc.text("Sumber Data: Google Maps (2026) — WebGIS Sekolah & Pariwisata Kota Kotamobagu", 12, 203);
                doc.text("Halaman 1 / 1", 285, 203, { align: "right" });

                const filename = "Laporan_WebGIS_Kotamobagu_" + getDateStamp() + ".pdf";
                doc.save(filename);
                notify("Laporan PDF berhasil diunduh (" + filename + ").", "success");
                return { filename };
            })
            .catch(err => {
                console.error("Gagal membuat PDF:", err);
                notify("Gagal mengekspor PDF. Pastikan basemap mendukung CORS atau gunakan Print Peta.", "error");
                return null;
            })
            .finally(() => {
                setPdfLoading(false);
            });
    }

    function populatePrintSummary() {
        const stats = WebGIS.DataLoader.computeStatistics();
        if (dom.printReportMeta) {
            dom.printReportMeta.textContent =
                "Tanggal Cetak: " +
                getReadableDate() +
                " | Sistem Koordinat: WGS 1984 (EPSG:4326) | Total: " +
                stats.total +
                " objek (" +
                stats.totalSekolah +
                " Sekolah, " +
                stats.totalPariwisata +
                " Pariwisata)";
        }

        if (!dom.printSummarySection) return;
        dom.printSummarySection.replaceChildren();

        const table = document.createElement("table");
        table.className = "print-table";
        const thead = document.createElement("thead");
        const htr = document.createElement("tr");
        ["Kecamatan", "Sekolah", "Pariwisata", "Total Objek"].forEach(h => {
            const th = document.createElement("th");
            th.textContent = h;
            htr.appendChild(th);
        });
        thead.appendChild(htr);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");
        stats.kecamatanRanking.forEach(item => {
            const tr = document.createElement("tr");
            [item.kecamatan, item.sekolah, item.pariwisata, item.total].forEach(val => {
                const td = document.createElement("td");
                td.textContent = String(val);
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        });

        const tRow = document.createElement("tr");
        ["TOTAL KOTA KOTAMOBAGU", stats.totalSekolah, stats.totalPariwisata, stats.total].forEach(v => {
            const td = document.createElement("td");
            const s = document.createElement("strong");
            s.textContent = String(v);
            td.appendChild(s);
            tRow.appendChild(td);
        });
        tbody.appendChild(tRow);
        table.appendChild(tbody);
        dom.printSummarySection.appendChild(table);
    }

    function printMap() {
        populatePrintSummary();
        const runPrint = () => {
            WebGIS.MapInit.invalidateSize(false);
            if (typeof global.print === "function") global.print();
        };

        if (typeof ensureMapVisibleFn === "function") {
            ensureMapVisibleFn();
            setTimeout(runPrint, 280);
        } else {
            runPrint();
        }
    }

    function bindEvents() {
        if (dom.btnExportExcel) dom.btnExportExcel.addEventListener("click", exportToExcel);
        if (dom.btnExportCsv) dom.btnExportCsv.addEventListener("click", exportToCsv);
        if (dom.btnExportPdf) dom.btnExportPdf.addEventListener("click", exportToPdf);
        if (dom.btnPrintMap) dom.btnPrintMap.addEventListener("click", printMap);

        if (dom.tableSearchInput) {
            dom.tableSearchInput.addEventListener("input", e => {
                tableState.query = e.target.value;
                renderDataTable();
            });
        }
        if (dom.tableCategoryFilter) {
            dom.tableCategoryFilter.addEventListener("change", e => {
                tableState.category = e.target.value;
                renderDataTable();
            });
        }
        if (dom.tableKecamatanFilter) {
            dom.tableKecamatanFilter.addEventListener("change", e => {
                tableState.kecamatan = e.target.value;
                renderDataTable();
            });
        }
        if (dom.tableResetBtn) {
            dom.tableResetBtn.addEventListener("click", () => {
                tableState.query = "";
                tableState.category = "Semua";
                tableState.kecamatan = "Semua";
                tableState.sortField = "nama";
                tableState.sortDir = "asc";
                if (dom.tableSearchInput) dom.tableSearchInput.value = "";
                if (dom.tableCategoryFilter) dom.tableCategoryFilter.value = "Semua";
                if (dom.tableKecamatanFilter) dom.tableKecamatanFilter.value = "Semua";
                renderDataTable();
            });
        }

        dom.sortBtns.forEach(btn => {
            btn.addEventListener("click", () => {
                const field = btn.dataset.sort;
                if (tableState.sortField === field) {
                    tableState.sortDir = tableState.sortDir === "asc" ? "desc" : "asc";
                } else {
                    tableState.sortField = field;
                    tableState.sortDir = "asc";
                }
                renderDataTable();
            });
        });
    }

    function onDataReady(filterOptions) {
        populateTableKecamatan(filterOptions);
        renderDataTable();
    }

    function init(options) {
        const opts = options || {};
        if (typeof opts.onToast === "function") toastFn = opts.onToast;
        if (typeof opts.onNavigate === "function") onNavigateFn = opts.onNavigate;
        if (typeof opts.ensureMapVisible === "function") ensureMapVisibleFn = opts.ensureMapVisible;
        cacheDom();
        bindEvents();
    }

    WebGIS.ExportReport = {
        init,
        onDataReady,
        renderDataTable,
        getTableFilteredFeatures,
        buildExportRows,
        generateCsvString,
        exportToCsv,
        exportToExcel,
        exportToPdf,
        populatePrintSummary,
        printMap
    };
})(window);
