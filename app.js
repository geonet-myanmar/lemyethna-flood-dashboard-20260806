/**
 * Ayeyarwady Flood Assessment Dashboard JavaScript
 * Handles Leaflet GIS Mapping, Chart.js Visualizations, Data Filtering & Export
 */

document.addEventListener('DOMContentLoaded', async () => {
    // UI Elements
    const mapLoader = document.getElementById('mapLoader');
    const townshipSelect = document.getElementById('townshipSelect');
    const geeModal = document.getElementById('geeModal');
    const btnGeeInfo = document.getElementById('btn-gee-info');
    const btnCloseModal = document.getElementById('btnCloseModal');
    const btnExportCsv = document.getElementById('btn-export-csv');

    let dashboardStats = null;
    let townshipsGeoJSON = null;
    let floodGeoJSON = null;
    
    let townshipLayerGroup = null;
    let floodLayerGroup = null;
    let activeTownshipPcode = 'ALL';

    let barChart = null;
    let pieChart = null;

    // 1. Initialize Leaflet Map
    const map = L.map('map', {
        zoomControl: true,
        attributionControl: false
    }).setView([17.5, 95.15], 9.5);

    // Base Maps
    const darkCarto = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 19
    }).addTo(map);

    const esriSatellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 18
    });

    const openStreetMap = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
    });

    const baseMaps = {
        "<span style='color:#fff;'>Dark Canvas</span>": darkCarto,
        "<span style='color:#fff;'>Satellite Imagery</span>": esriSatellite,
        "<span style='color:#fff;'>OpenStreetMap</span>": openStreetMap
    };

    L.control.layers(baseMaps, null, { position: 'topright' }).addTo(map);

    // Scale Control
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

    // 2. Load Processed GeoJSON & Stats
    try {
        const [statsRes, tsRes, floodRes] = await Promise.all([
            fetch('data/dashboard_stats.json'),
            fetch('data/townships_4.geojson'),
            fetch('data/flood_polygons_4_townships_opt.geojson')
        ]);

        dashboardStats = await statsRes.json();
        townshipsGeoJSON = await tsRes.json();
        floodGeoJSON = await floodRes.json();

        // Render UI Components
        populateKPIs(dashboardStats);
        renderTownshipCards(dashboardStats.township_stats);
        renderTable(dashboardStats.township_stats);
        initCharts(dashboardStats.township_stats);

        // Render GIS Map Layers
        renderTownshipLayer(townshipsGeoJSON);
        renderFloodLayer(floodGeoJSON);

        // Hide Loader
        mapLoader.style.opacity = '0';
        setTimeout(() => mapLoader.style.display = 'none', 400);

    } catch (err) {
        console.error('Error loading dashboard data:', err);
        let errorMsg = err.message;
        if (err.message.includes('Failed to fetch') || window.location.protocol === 'file:') {
            errorMsg = "CORS Error: Please access the dashboard via a local web server (e.g., http://localhost:8000) rather than opening the HTML file directly. Run 'python -m http.server 8000' in the folder.";
        }
        mapLoader.innerHTML = `<div style="text-align: center; max-width: 80%;"><p style="color:#ff6b6b; font-size: 1.1rem; margin-bottom: 10px;"><i class="fa-solid fa-circle-exclamation"></i> Error loading datasets</p><p style="color:#cbd5e1; font-size: 0.85rem;">${errorMsg}</p></div>`;
    }

    // 3. Render Township Polygon Layer
    function renderTownshipLayer(geoJsonData) {
        if (townshipLayerGroup) map.removeLayer(townshipLayerGroup);

        townshipLayerGroup = L.geoJSON(geoJsonData, {
            style: (feature) => {
                const pct = feature.properties.inundation_percent || 0;
                return {
                    color: '#4facfe',
                    weight: 2,
                    dashArray: '4, 4',
                    fillColor: getChoroplethColor(pct),
                    fillOpacity: 0.25
                };
            },
            onEachFeature: (feature, layer) => {
                const props = feature.properties;
                const name = props.display_name || props.TS;
                const pcode = props.TS_PCODE;
                const totalSqkm = props.total_area_sqkm;
                const floodedSqkm = props.flooded_sqkm;
                const pct = props.inundation_percent;
                const patchCnt = props.patch_count;

                const popupHtml = `
                    <div style="font-family: var(--font-body); padding: 4px;">
                        <h4 style="font-family: var(--font-heading); color: #00f2fe; margin-bottom: 6px; font-size: 1rem;">
                            ${name} Township
                        </h4>
                        <div style="font-size: 0.78rem; color: #cbd5e1; line-height: 1.5;">
                            <div><b>PCODE:</b> ${pcode}</div>
                            <div><b>Total Area:</b> ${totalSqkm} km²</div>
                            <div><b>Inundated Area:</b> <span style="color:#ff6b6b; font-weight:600;">${floodedSqkm} km²</span></div>
                            <div><b>Inundation Rate:</b> <span style="color:#f1c40f; font-weight:600;">${pct}%</span></div>
                            <div><b>Flood Patches:</b> ${patchCnt.toLocaleString()}</div>
                        </div>
                    </div>
                `;

                layer.bindTooltip(`<b>${name}</b> (${pct}% flooded)`, { sticky: true, className: 'custom-tooltip' });
                layer.bindPopup(popupHtml);

                layer.on({
                    mouseover: (e) => {
                        const l = e.target;
                        l.setStyle({ weight: 3.5, dashArray: '', fillOpacity: 0.45 });
                        l.bringToFront();
                    },
                    mouseout: (e) => {
                        townshipLayerGroup.resetStyle(e.target);
                    },
                    click: () => {
                        selectTownship(pcode);
                    }
                });
            }
        }).addTo(map);

        map.fitBounds(townshipLayerGroup.getBounds(), { padding: [20, 20] });
    }

    // 4. Render Flood Layer
    function renderFloodLayer(geoJsonData) {
        if (floodLayerGroup) map.removeLayer(floodLayerGroup);

        floodLayerGroup = L.geoJSON(geoJsonData, {
            style: {
                color: '#00f2fe',
                weight: 0.8,
                fillColor: '#00d2ff',
                fillOpacity: 0.65
            },
            onEachFeature: (feature, layer) => {
                const props = feature.properties;
                const areaHa = props.area_ha || 0;
                const areaSqkm = props.area_sqkm || 0;
                const tsName = props.township_name || 'Township';

                layer.bindPopup(`
                    <div style="font-size: 0.78rem; color: #333;">
                        <b style="color:#0284c7;">Sentinel-1 Flood Polygon</b><br/>
                        <b>Township:</b> ${tsName}<br/>
                        <b>Patch Area:</b> ${areaHa} ha (${areaSqkm} km²)
                    </div>
                `);
            }
        }).addTo(map);
    }

    // Helper: Choropleth Colors
    function getChoroplethColor(pct) {
        return pct > 5 ? '#ff4b2b' :
               pct > 2 ? '#f1c40f' :
                         '#38ef7d';
    }

    // 5. Populate Top KPI Metrics
    function populateKPIs(stats) {
        document.getElementById('val-flooded-sqkm').textContent = `${stats.total_flooded_sqkm.toLocaleString()} km²`;
        document.getElementById('val-flooded-ha').textContent = `${(stats.total_flooded_sqkm * 100).toLocaleString()}`;
        document.getElementById('val-inundation-rate').textContent = `${stats.overall_inundation_percent}%`;
        document.getElementById('val-patch-count').textContent = stats.total_flood_patches.toLocaleString();

        const worst = [...stats.township_stats].sort((a, b) => b.inundation_percent - a.inundation_percent)[0];
        document.getElementById('val-worst-ts').textContent = worst.name;
        document.getElementById('val-max-patch').textContent = worst.max_patch_ha;
    }

    // 6. Render Township Cards
    function renderTownshipCards(townshipStats) {
        const container = document.getElementById('townshipCardsContainer');
        container.innerHTML = '';

        townshipStats.forEach(ts => {
            const badgeClass = ts.inundation_percent > 5 ? 'high' : ts.inundation_percent > 2 ? 'mid' : 'low';
            const badgeLabel = ts.inundation_percent > 5 ? 'High Risk' : ts.inundation_percent > 2 ? 'Moderate' : 'Mild Impact';

            const card = document.createElement('div');
            card.className = 'ts-card';
            card.dataset.pcode = ts.pcode;
            card.innerHTML = `
                <div class="ts-card-header">
                    <span class="ts-name">${ts.name}</span>
                    <span class="ts-badge ${badgeClass}">${badgeLabel}</span>
                </div>
                <div style="font-size:0.75rem; color:var(--text-muted);">
                    Inundated: <b style="color:var(--cyan-accent);">${ts.flooded_sqkm} km²</b> (${ts.inundation_percent}%)
                </div>
                <div class="progress-bar-bg">
                    <div class="progress-bar-fill" style="width: ${Math.min(ts.inundation_percent * 8, 100)}%;"></div>
                </div>
                <div class="ts-stats-mini">
                    <span>Total Area: ${ts.total_area_sqkm} km²</span>
                    <span>Patches: ${ts.patch_count.toLocaleString()}</span>
                </div>
            `;

            card.addEventListener('click', () => selectTownship(ts.pcode));
            container.appendChild(card);
        });
    }

    // 7. Render Data Table
    function renderTable(townshipStats) {
        const tbody = document.getElementById('tableStatsBody');
        tbody.innerHTML = '';

        townshipStats.forEach(ts => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><b>${ts.name}</b></td>
                <td>${ts.total_area_sqkm.toLocaleString()} km²</td>
                <td style="color:#00f2fe; font-weight:600;">${ts.flooded_sqkm.toLocaleString()} km²</td>
                <td><span style="color:${getChoroplethColor(ts.inundation_percent)}; font-weight:600;">${ts.inundation_percent}%</span></td>
                <td>${ts.patch_count.toLocaleString()}</td>
                <td>${ts.max_patch_ha} ha</td>
            `;
            tbody.appendChild(tr);
        });
    }

    // 8. Initialize Chart.js Charts
    function initCharts(townshipStats) {
        const labels = townshipStats.map(t => t.name);
        const floodedData = townshipStats.map(t => t.flooded_sqkm);
        const nonFloodedData = townshipStats.map(t => +(t.total_area_sqkm - t.flooded_sqkm).toFixed(2));

        // Bar Chart (Inundated vs Non-inundated)
        const ctxBar = document.getElementById('chartInundationBar').getContext('2d');
        barChart = new Chart(ctxBar, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: 'Inundated Area (km²)',
                        data: floodedData,
                        backgroundColor: 'rgba(0, 242, 254, 0.85)',
                        borderColor: '#00f2fe',
                        borderWidth: 1,
                        borderRadius: 6
                    },
                    {
                        label: 'Dry Land Area (km²)',
                        data: nonFloodedData,
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                        borderColor: 'rgba(255, 255, 255, 0.15)',
                        borderWidth: 1,
                        borderRadius: 6
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: {
                        stacked: true,
                        grid: { display: false },
                        ticks: { color: '#94a3b8', font: { family: 'Inter', size: 11 } }
                    },
                    y: {
                        stacked: true,
                        grid: { color: 'rgba(255, 255, 255, 0.05)' },
                        ticks: { color: '#94a3b8', font: { family: 'Inter', size: 10 } }
                    }
                },
                plugins: {
                    legend: {
                        labels: { color: '#cbd5e1', font: { family: 'Inter', size: 11 } }
                    }
                }
            }
        });

        // Patch Distribution Chart
        const smallPatches = townshipStats.reduce((acc, t) => acc + t.patches_small, 0);
        const medPatches = townshipStats.reduce((acc, t) => acc + t.patches_medium, 0);
        const largePatches = townshipStats.reduce((acc, t) => acc + t.patches_large, 0);
        const severePatches = townshipStats.reduce((acc, t) => acc + t.patches_severe, 0);

        const ctxPie = document.getElementById('chartPatchDistribution').getContext('2d');
        pieChart = new Chart(ctxPie, {
            type: 'doughnut',
            data: {
                labels: ['< 1 ha (Small)', '1 - 10 ha (Medium)', '10 - 100 ha (Large)', '> 100 ha (Severe)'],
                datasets: [{
                    data: [smallPatches, medPatches, largePatches, severePatches],
                    backgroundColor: [
                        'rgba(56, 239, 125, 0.8)',
                        'rgba(241, 196, 15, 0.8)',
                        'rgba(79, 172, 254, 0.8)',
                        'rgba(255, 75, 43, 0.85)'
                    ],
                    borderWidth: 2,
                    borderColor: '#141c2e'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: '#cbd5e1', font: { family: 'Inter', size: 10 } }
                    }
                }
            }
        });
    }

    // 9. Interactive Township Selection
    function selectTownship(pcode) {
        activeTownshipPcode = pcode;
        townshipSelect.value = pcode;

        // Highlight Active Card
        document.querySelectorAll('.ts-card').forEach(c => {
            c.classList.toggle('active', c.dataset.pcode === pcode);
        });

        // Zoom map to selected township
        if (pcode === 'ALL') {
            map.fitBounds(townshipLayerGroup.getBounds(), { padding: [20, 20] });
        } else {
            townshipLayerGroup.eachLayer(layer => {
                if (layer.feature.properties.TS_PCODE === pcode) {
                    map.fitBounds(layer.getBounds(), { padding: [40, 40] });
                    layer.openPopup();
                }
            });
        }
    }

    // Event Listener: Dropdown Select
    townshipSelect.addEventListener('change', (e) => {
        selectTownship(e.target.value);
    });

    // 10. GEE Modal Controls
    btnGeeInfo.addEventListener('click', () => geeModal.classList.add('active'));
    btnCloseModal.addEventListener('click', () => geeModal.classList.remove('active'));
    geeModal.addEventListener('click', (e) => {
        if (e.target === geeModal) geeModal.classList.remove('active');
    });

    // 11. CSV Export Functionality
    btnExportCsv.addEventListener('click', () => {
        if (!dashboardStats) return;

        let csvContent = "data:text/csv;charset=utf-8,";
        csvContent += "Township Name,PCODE,District,State,Total Area (sq km),Total Area (ha),Flooded Area (sq km),Flooded Area (ha),Inundation Rate (%),Flood Patches,Max Patch Area (ha)\n";

        dashboardStats.township_stats.forEach(t => {
            csvContent += `"${t.name}","${t.pcode}","${t.district}","${t.state}",${t.total_area_sqkm},${t.total_area_ha},${t.flooded_sqkm},${t.flooded_ha},${t.inundation_percent},${t.patch_count},${t.max_patch_ha}\n`;
        });

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", "Ayeyarwady_Sentinel1_Flood_Summary.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    });
});
