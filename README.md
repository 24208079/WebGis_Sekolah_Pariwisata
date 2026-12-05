# WebGIS Kotamobagu — Sekolah & Pariwisata Kota Kotamobagu

Aplikasi **Enterprise WebGIS (Single Page Application berbasis 5 Tab)** untuk pemetaan interaktif, analisis spasial, statistik, dan pelaporan persebaran fasilitas pendidikan dan destinasi pariwisata di 4 kecamatan **Kota Kotamobagu, Sulawesi Utara**.

- **Dataset GeoJSON:** 68 objek titik (**39 Sekolah** & **29 Pariwisata**)
- **Batas Administrasi:** 4 Kecamatan Kota Kotamobagu (*Utara, Selatan, Timur, Barat*) & Batas Kota
- **Sistem Koordinat:** `WGS 1984 / EPSG:4326`
- **Sumber Data:** Google Maps — Survei & Kompilasi Data (2026)
- **Pengembang:**
  1. Yemima Milka Dalita
  2. Gloria Meylinda Papangge
  3. Marselia Rambing
  4. Faniza Mokoginta
  5. Jessika Maniahi

---

## Arsitektur 5 Tab Single Page Application

1. **Beranda:** Hero citra satelit Kota Kotamobagu (*Esri World Imagery*) dengan *navy gradient overlay*, CTA cepat ke Peta & Statistik, serta **Bottom KPI Summary Strip** 4 kolom dinamis dari GeoJSON (klik kartu Sekolah/Pariwisata langsung membuka peta terfilter).
2. **Peta Interaktif:** Kanvas peta penuh (`calc(100vh - 120px)`) dengan **Horizontal Filter Toolbar** (Live Search + Autocomplete, Segmented Pill *Semua/Sekolah/Pariwisata*, Dropdown Subkategori & Kecamatan dinamis, Toggle **Cluster** real-time, dan Slide-over **Daftar Lokasi**), Floating Controls (Zoom, GPS Lokasi Saya, Reset Tampilan Kotamobagu, Fullscreen, 4 Basemap gratis tanpa API key: OSM Default, Light Minimal, Satelit, Terrain), Dark Mode via CSS filter pada `.leaflet-tile-pane` (otomatis nonaktif pada Satelit), Floating Basemap Badge, Floating Legend Card (*minimize* `−`), serta Popup & Detail Panel anti-XSS dengan rute OSRM + Google Maps.
3. **Statistik:** Dashboard Enterprise 4 KPI Cards + 3 grafik **Chart.js** (*Distribusi Sekolah per Kecamatan*, *Distribusi Kategori Wisata*, *Perbandingan Sekolah vs Wisata*) dan *Ranking Kecamatan* interaktif yang responsif terhadap Light/Dark Mode.
4. **Analisis GIS:** Kanvas peta penuh (*full-bleed*) dengan **Floating Collapsible Tool Dock** (kiri atas pada desktop, *bottom sheet* pada mobile `< 768px`) dan segmented control 3 alat (**Tematik** Choropleth via `turf.booleanPointInPolygon`, **Buffer** 1/3/5 km via `turf.buffer` & `turf.pointsWithinPolygon`, serta **Terdekat** via `turf.nearestPoint` & `turf.distance`), lengkap dengan status pill saat dilipat, *progressive disclosure* hasil & reset, serta rute OSRM + fallback Google Maps.
5. **Data & Laporan:** Tabel atribut interaktif 68 objek (pencarian, filter, *sorting* kolom, tombol *Lihat di Peta*) dilengkapi tombol **Export Excel (`.xlsx`)**, **Export CSV (UTF-8 BOM)**, **Download Laporan PDF (Landscape A4)**, dan **Print Peta** (`@media print`).

---

## Struktur Folder & Modul

```text
5_WebGIS_Sekolah_Pariwisata/
├── index.html                      # SPA 5 Tab + Sticky Top Navbar + Modal Info + CDN
├── README.md                       # Dokumentasi proyek
├── js/
│   └── script.js                   # Entry point orchestrator 8 modul
├── assets/
│   ├── css/
│   │   └── style.css               # Enterprise Design System (Light/Dark Mode, Drawer, @media print)
│   ├── icons/                      # Marker SVG (sekolah, pariwisata, lainnya, favicon)
│   └── js/
│       ├── app-router.js           # Router 5 Tab SPA, Fix Hidden Container, Navbar, Theme, Modal
│       ├── map-init.js             # Hero Satellite Map, Interactive Map, 4 Basemaps Gratis, Floating Controls, GPS
│       ├── data-loader.js          # Loader GeoJSON, Toggle MarkerCluster (#1E293B), Filter & Statistik
│       ├── filter-search.js        # Horizontal Toolbar, Live Autocomplete, Slide-over Daftar Lokasi
│       ├── popup-builder.js        # Popup & Detail Panel DOM API (anti-XSS) + Foto Fallback + Rute GMaps
│       ├── ui-charts.js            # Beranda KPI Strip & Halaman Statistik (Chart.js + Ranking)
│       ├── spatial-analysis.js     # Choropleth, Buffer 1/3/5 km, Nearest Point (Turf.js), Rute OSRM
│       └── export-report.js        # Tabel Interaktif 68 Objek, Excel/CSV, PDF Landscape A4, Print Map
└── data/
    ├── sekolah_pariwisata.geojson  # 68 objek (39 sekolah, 29 pariwisata)
    ├── batas_kecamatan.geojson     # Poligon batas kecamatan
    └── batas_kabupaten.geojson     # Poligon batas kota/kabupaten
```

---

## Menjalankan Proyek Secara Lokal

Karena data GeoJSON dimuat lewat `fetch()`, jalankan lewat server HTTP lokal:

- **VS Code Live Server:** Klik kanan `index.html` → **Open with Live Server**.
- **Node.js:** `npx serve .`
- **Python:** `python -m http.server 8000`
