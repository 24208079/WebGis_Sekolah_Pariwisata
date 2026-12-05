/* ==========================================================
   ui-charts.js (Enterprise 5-Tab SPA)
   - Beranda Bottom KPI Strip (dinamis dari GeoJSON + klik filter)
   - Halaman Statistik (4 KPI Cards + 3 Grafik Chart.js + Ranking)
   - Adaptasi otomatis tema Light & Dark Mode
   ========================================================== */

(function (global) {
    "use strict";

    const WebGIS = (global.WebGIS = global.WebGIS || {});

    let currentTheme = "light";
    let latestStats = null;
    let chartsRendered = false;
    let onNavigateCallback = null;

    const charts = {
        sekolahKecamatan: null,
        pariwisataKategori: null,
        perbandinganKecamatan: null
    };

    const dom = {};

    function cacheDom() {
        dom.heroKpiTotal = document.getElementById("heroKpiTotal");
        dom.heroKpiSekolah = document.getElementById("heroKpiSekolah");
        dom.heroKpiSekolahPct = document.getElementById("heroKpiSekolahPct");
        dom.heroKpiPariwisata = document.getElementById("heroKpiPariwisata");
        dom.heroKpiPariwisataPct = document.getElementById("heroKpiPariwisataPct");
        dom.heroKpiKecamatan = document.getElementById("heroKpiKecamatan");
        dom.heroKpiDensest = document.getElementById("heroKpiDensest");

        dom.heroKpiSekolahCard = document.getElementById("heroKpiSekolahCard");
        dom.heroKpiPariwisataCard = document.getElementById("heroKpiPariwisataCard");

        dom.statsCountTotal = document.getElementById("statsCountTotal");
        dom.statsCountSekolah = document.getElementById("statsCountSekolah");
        dom.statsPctSekolah = document.getElementById("statsPctSekolah");
        dom.statsCountPariwisata = document.getElementById("statsCountPariwisata");
        dom.statsPctPariwisata = document.getElementById("statsPctPariwisata");
        dom.statsTopKecName = document.getElementById("statsTopKecName");
        dom.statsTopKecSub = document.getElementById("statsTopKecSub");
        dom.statsGoToMapBtn = document.getElementById("statsGoToMapBtn");
        dom.statsJumpCards = Array.from(document.querySelectorAll("[data-stats-jump]"));

        dom.kecamatanRankingList = document.getElementById("kecamatanRankingList");
        dom.viewStats = document.getElementById("view-stats");
    }

    function getChartPalette(theme) {
        const isDark = theme === "dark";
        return {
            text: isDark ? "#F8FAFC" : "#0F172A",
            muted: isDark ? "#94A3B8" : "#64748B",
            grid: isDark ? "rgba(148, 163, 184, 0.16)" : "rgba(148, 163, 184, 0.25)",
            tooltipBg: isDark ? "#0F172A" : "#0F172A",
            tooltipBorder: isDark ? "#334155" : "#1E293B",
            tooltipText: "#F8FAFC",
            doughnutBorder: isDark ? "#1E293B" : "#FFFFFF",
            sekolah: "#2563EB",
            sekolahHover: "#1D4ED8",
            pariwisata: "#F59E0B",
            pariwisataHover: "#D97706",
            doughnutColors: [
                "#F59E0B", // Wisata Buatan
                "#10B981", // Wisata Alam
                "#2563EB", // Wisata Religi
                "#8B5CF6", // Wisata Budaya
                "#EC4899", // Wisata Sejarah
                "#06B6D4", // Olahraga
                "#64748B"
            ]
        };
    }

    function shortKecLabel(name) {
        const str = String(name || "").trim();
        return str.startsWith("Kotamobagu ") ? ["Kotamobagu", str.replace("Kotamobagu ", "")] : str;
    }

    function destroyCharts() {
        Object.keys(charts).forEach(k => {
            if (charts[k]) {
                charts[k].destroy();
                charts[k] = null;
            }
        });
        chartsRendered = false;
    }

    function showChartFallback(canvasId, message) {
        const canvas = document.getElementById(canvasId);
        if (!canvas || !canvas.parentElement) return;
        canvas.parentElement.replaceChildren();
        const box = document.createElement("div");
        box.className = "chart-fallback";
        box.textContent = message;
        canvas.parentElement.appendChild(box);
    }

    function renderCharts(stats) {
        if (!stats) return;
        if (typeof global.Chart === "undefined") {
            const msg = "Chart.js tidak tersedia (periksa koneksi CDN).";
            showChartFallback("chartSekolahKecamatan", msg);
            showChartFallback("chartPariwisataKategori", msg);
            showChartFallback("chartPerbandinganKecamatan", msg);
            return;
        }

        destroyCharts();
        const p = getChartPalette(currentTheme);

        const commonTooltip = {
            backgroundColor: p.tooltipBg,
            titleColor: p.tooltipText,
            bodyColor: p.tooltipText,
            borderColor: p.tooltipBorder,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 8
        };

        // 1. Bar Chart: Distribusi Sekolah per Kecamatan
        const ctx1 = document.getElementById("chartSekolahKecamatan");
        if (ctx1) {
            charts.sekolahKecamatan = new global.Chart(ctx1, {
                type: "bar",
                data: {
                    labels: stats.kecamatanOrder,
                    datasets: [
                        {
                            label: "Sekolah",
                            data: stats.sekolahByKecamatan,
                            backgroundColor: p.sekolah,
                            hoverBackgroundColor: p.sekolahHover,
                            borderRadius: 6,
                            barThickness: 24
                        }
                    ]
                },
                options: {
                    indexAxis: "y",
                    responsive: true,
                    maintainAspectRatio: false,
                    onClick: (_ev, els) => {
                        if (els && els.length > 0 && typeof onNavigateCallback === "function") {
                            const kec = stats.kecamatanOrder[els[0].index];
                            if (kec) onNavigateCallback("map", { kecamatan: kec, category: "Sekolah" });
                        }
                    },
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            ...commonTooltip,
                            callbacks: { label: ctx => " " + ctx.parsed.x + " fasilitas sekolah" }
                        }
                    },
                    scales: {
                        x: {
                            beginAtZero: true,
                            ticks: { stepSize: 5, precision: 0, color: p.muted, font: { size: 11 } },
                            grid: { color: p.grid }
                        },
                        y: {
                            ticks: { color: p.text, font: { size: 11.5, weight: "600" } },
                            grid: { display: false }
                        }
                    }
                }
            });
        }

        // 2. Doughnut Chart: Distribusi Kategori Wisata
        const ctx2 = document.getElementById("chartPariwisataKategori");
        if (ctx2) {
            const labels = stats.pariwisataBySubCategory.map(i => i.label);
            const counts = stats.pariwisataBySubCategory.map(i => i.count);
            const colors = labels.map((_, idx) => p.doughnutColors[idx % p.doughnutColors.length]);

            charts.pariwisataKategori = new global.Chart(ctx2, {
                type: "doughnut",
                data: {
                    labels,
                    datasets: [
                        {
                            label: "Pariwisata",
                            data: counts,
                            backgroundColor: colors,
                            borderColor: p.doughnutBorder,
                            borderWidth: 2,
                            hoverOffset: 6
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: "60%",
                    plugins: {
                        legend: {
                            position: "right",
                            labels: {
                                color: p.text,
                                usePointStyle: true,
                                pointStyle: "circle",
                                boxWidth: 8,
                                padding: 12,
                                font: { size: 11.5 }
                            }
                        },
                        tooltip: {
                            ...commonTooltip,
                            callbacks: {
                                label: ctx => {
                                    const val = ctx.parsed || 0;
                                    const pct =
                                        stats.totalPariwisata > 0
                                            ? ((val / stats.totalPariwisata) * 100).toFixed(1)
                                            : "0.0";
                                    return " " + ctx.label + ": " + val + " objek (" + pct + "%)";
                                }
                            }
                        }
                    }
                }
            });
        }

        // 3. Grouped Bar Chart: Perbandingan Sekolah vs Wisata per Kecamatan
        const ctx3 = document.getElementById("chartPerbandinganKecamatan");
        if (ctx3) {
            charts.perbandinganKecamatan = new global.Chart(ctx3, {
                type: "bar",
                data: {
                    labels: stats.kecamatanOrder.map(shortKecLabel),
                    datasets: [
                        {
                            label: "Sekolah",
                            data: stats.sekolahByKecamatan,
                            backgroundColor: p.sekolah,
                            hoverBackgroundColor: p.sekolahHover,
                            borderRadius: 5,
                            barPercentage: 0.78,
                            categoryPercentage: 0.72
                        },
                        {
                            label: "Pariwisata",
                            data: stats.pariwisataByKecamatan,
                            backgroundColor: p.pariwisata,
                            hoverBackgroundColor: p.pariwisataHover,
                            borderRadius: 5,
                            barPercentage: 0.78,
                            categoryPercentage: 0.72
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    onClick: (_ev, els) => {
                        if (els && els.length > 0 && typeof onNavigateCallback === "function") {
                            const kec = stats.kecamatanOrder[els[0].index];
                            if (kec) onNavigateCallback("map", { kecamatan: kec });
                        }
                    },
                    plugins: {
                        legend: {
                            position: "top",
                            align: "end",
                            labels: {
                                color: p.text,
                                usePointStyle: true,
                                pointStyle: "rectRounded",
                                boxWidth: 10,
                                padding: 14,
                                font: { size: 11.5, weight: "600" }
                            }
                        },
                        tooltip: {
                            ...commonTooltip,
                            callbacks: {
                                title: items =>
                                    items && items.length ? stats.kecamatanOrder[items[0].dataIndex] || "" : ""
                            }
                        }
                    },
                    scales: {
                        x: {
                            ticks: { color: p.text, font: { size: 11, weight: "600" } },
                            grid: { display: false }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: { stepSize: 5, precision: 0, color: p.muted, font: { size: 11 } },
                            grid: { color: p.grid }
                        }
                    }
                }
            });
        }

        chartsRendered = true;
    }

    function updateTheme(theme) {
        currentTheme = theme === "dark" ? "dark" : "light";
        if (!chartsRendered) return;
        const p = getChartPalette(currentTheme);

        function applyCommon(chart, hasScales) {
            if (!chart) return;
            if (chart.options.plugins && chart.options.plugins.legend && chart.options.plugins.legend.labels) {
                chart.options.plugins.legend.labels.color = p.text;
            }
            if (hasScales && chart.options.scales) {
                const { x, y } = chart.options.scales;
                const isH = chart.options.indexAxis === "y";
                if (x && x.ticks) x.ticks.color = isH ? p.muted : p.text;
                if (x && x.grid && x.grid.display !== false) x.grid.color = p.grid;
                if (y && y.ticks) y.ticks.color = isH ? p.text : p.muted;
                if (y && y.grid && y.grid.display !== false) y.grid.color = p.grid;
            }
        }

        if (charts.sekolahKecamatan) {
            applyCommon(charts.sekolahKecamatan, true);
            charts.sekolahKecamatan.update("none");
        }
        if (charts.pariwisataKategori) {
            charts.pariwisataKategori.data.datasets[0].borderColor = p.doughnutBorder;
            applyCommon(charts.pariwisataKategori, false);
            charts.pariwisataKategori.update("none");
        }
        if (charts.perbandinganKecamatan) {
            applyCommon(charts.perbandinganKecamatan, true);
            charts.perbandinganKecamatan.update("none");
        }
    }

    function renderRanking(stats) {
        if (!dom.kecamatanRankingList || !stats) return;
        dom.kecamatanRankingList.replaceChildren();

        const maxTotal =
            stats.kecamatanRanking.length > 0 ? Math.max(stats.kecamatanRanking[0].total, 1) : 1;

        stats.kecamatanRanking.forEach(item => {
            const li = document.createElement("li");
            li.className = "ranking-item";
            li.title = "Klik untuk melihat " + item.kecamatan + " di Peta Interaktif";

            const top = document.createElement("div");
            top.className = "ranking-item__top";

            const left = document.createElement("div");
            left.className = "ranking-item__left";

            const rank = document.createElement("span");
            rank.className = item.rank === 1 ? "ranking-rank ranking-rank--1" : "ranking-rank";
            rank.textContent = "#" + item.rank;

            const name = document.createElement("span");
            name.className = "ranking-item__name";
            name.textContent = item.kecamatan;

            left.appendChild(rank);
            left.appendChild(name);

            const total = document.createElement("span");
            total.className = "ranking-item__total";
            total.textContent = item.total + " objek";

            top.appendChild(left);
            top.appendChild(total);

            const bar = document.createElement("div");
            bar.className = "ranking-bar";

            const segS = document.createElement("div");
            segS.className = "ranking-bar__sekolah";
            segS.style.width = ((item.sekolah / maxTotal) * 100).toFixed(1) + "%";

            const segP = document.createElement("div");
            segP.className = "ranking-bar__pariwisata";
            segP.style.width = ((item.pariwisata / maxTotal) * 100).toFixed(1) + "%";

            bar.appendChild(segS);
            bar.appendChild(segP);

            const meta = document.createElement("div");
            meta.className = "ranking-item__meta";

            const split = document.createElement("span");
            split.textContent = item.sekolah + " Sekolah \u00B7 " + item.pariwisata + " Pariwisata";

            const pct = stats.total > 0 ? ((item.total / stats.total) * 100).toFixed(1) : "0.0";
            const pctEl = document.createElement("span");
            pctEl.textContent = pct + "%";

            meta.appendChild(split);
            meta.appendChild(pctEl);

            li.appendChild(top);
            li.appendChild(bar);
            li.appendChild(meta);

            li.addEventListener("click", () => {
                if (typeof onNavigateCallback === "function") {
                    onNavigateCallback("map", { kecamatan: item.kecamatan });
                }
            });

            dom.kecamatanRankingList.appendChild(li);
        });
    }

    function updateStats(stats) {
        if (!stats) return;
        latestStats = stats;

        const pctSekolah = stats.total > 0 ? ((stats.totalSekolah / stats.total) * 100).toFixed(1) : "0.0";
        const pctPariwisata =
            stats.total > 0 ? ((stats.totalPariwisata / stats.total) * 100).toFixed(1) : "0.0";
        const densest = stats.kecamatanRanking && stats.kecamatanRanking[0];

        // Beranda KPI Strip
        if (dom.heroKpiTotal) dom.heroKpiTotal.textContent = String(stats.total);
        if (dom.heroKpiSekolah) dom.heroKpiSekolah.textContent = String(stats.totalSekolah);
        if (dom.heroKpiSekolahPct) dom.heroKpiSekolahPct.textContent = "Proporsi " + pctSekolah + "%";
        if (dom.heroKpiPariwisata) dom.heroKpiPariwisata.textContent = String(stats.totalPariwisata);
        if (dom.heroKpiPariwisataPct) {
            dom.heroKpiPariwisataPct.textContent = "Proporsi " + pctPariwisata + "%";
        }
        if (dom.heroKpiKecamatan) dom.heroKpiKecamatan.textContent = String(stats.kecamatanCount || 4);
        if (dom.heroKpiDensest && densest) {
            dom.heroKpiDensest.textContent =
                "Terpadat: Kec. " + densest.kecamatan + " (" + densest.total + " objek)";
        }

        // Statistik Page KPI Cards
        if (dom.statsCountTotal) dom.statsCountTotal.textContent = String(stats.total);
        if (dom.statsCountSekolah) dom.statsCountSekolah.textContent = String(stats.totalSekolah);
        if (dom.statsPctSekolah) dom.statsPctSekolah.textContent = pctSekolah + "% dari total";
        if (dom.statsCountPariwisata) dom.statsCountPariwisata.textContent = String(stats.totalPariwisata);
        if (dom.statsPctPariwisata) dom.statsPctPariwisata.textContent = pctPariwisata + "% dari total";
        if (dom.statsTopKecName && densest) dom.statsTopKecName.textContent = densest.kecamatan;
        if (dom.statsTopKecSub && densest) {
            dom.statsTopKecSub.textContent =
                densest.total + " objek (" + densest.sekolah + " Sekolah, " + densest.pariwisata + " Wisata)";
        }

        renderRanking(stats);

        // Render Chart.js segera jika tab Statistik sedang aktif
        if (dom.viewStats && !dom.viewStats.hidden) {
            renderCharts(stats);
        }
    }

    function onViewActivated() {
        const schedule = global.requestAnimationFrame || (fn => setTimeout(fn, 20));
        schedule(() => {
            if (latestStats && !chartsRendered) {
                renderCharts(latestStats);
            } else {
                Object.values(charts).forEach(ch => {
                    if (ch && typeof ch.resize === "function") {
                        ch.resize();
                        ch.update("none");
                    }
                });
            }
        });
    }

    function bindEvents() {
        if (dom.heroKpiSekolahCard) {
            dom.heroKpiSekolahCard.addEventListener("click", () => {
                if (typeof onNavigateCallback === "function") {
                    onNavigateCallback("map", { category: "Sekolah" });
                }
            });
        }
        if (dom.heroKpiPariwisataCard) {
            dom.heroKpiPariwisataCard.addEventListener("click", () => {
                if (typeof onNavigateCallback === "function") {
                    onNavigateCallback("map", { category: "Pariwisata" });
                }
            });
        }
        if (dom.statsGoToMapBtn) {
            dom.statsGoToMapBtn.addEventListener("click", () => {
                if (typeof onNavigateCallback === "function") onNavigateCallback("map");
            });
        }
        dom.statsJumpCards.forEach(btn => {
            btn.addEventListener("click", () => {
                if (typeof onNavigateCallback === "function") {
                    onNavigateCallback("map", { category: btn.dataset.statsJump });
                }
            });
        });
    }

    function init(options) {
        const opts = options || {};
        currentTheme = opts.theme === "dark" ? "dark" : "light";
        if (typeof opts.onNavigate === "function") onNavigateCallback = opts.onNavigate;
        cacheDom();
        bindEvents();
    }

    WebGIS.UICharts = {
        init,
        updateStats,
        updateTheme,
        onViewActivated
    };
})(window);
