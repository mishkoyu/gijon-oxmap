// Safe routing — "dismount" transfer edges between bike lanes and the street/footway
// network (Track 2 / Phase C). All three are tunable.
var TRANSFER_MAX_DISTANCE_M = 25;  // max straight-line length of a transfer edge (metres)
var TRANSFER_WEIGHT = 4;           // cost multiplier per metre walked with the bike
var TRANSFER_PENALTY_M = 100;      // fixed cost per dismount, in metre-equivalents (added in the pathfinder)

// Busy main roads (trunk/primary/secondary and their _link) are a last resort for the safe route.
// 1 m of main road costs more than any main-road-free route across Gijón (the longest is
// ~25 km of streets at weight 3 = 75,000), so A* uses one only when there is no other way, and
// then takes the fewest main-road metres. A route that uses one is flagged "no safe route".
var MAIN_ROAD_WEIGHT = 100000;
var MAIN_ROAD_HIGHWAY_RE = /^(trunk|primary|secondary)(_link)?$/;

// Ways closed to bikes (v0.19). Never added to the safe-routing graph, at any weight, in either
// direction, in the bike, street or main-road layer. Footways keep their links: walking the bike
// on a pavement stays allowed, even where the pavement is tagged bicycle=no.
// Banned when any of: highway=motorway|motorway_link; motorroad=yes; bicycle=no;
// access=no with no bicycle allowance (bicycle=yes|designated|permissive|destination).
// access=private (and permit, destination…) stays routable: private service roads, the El Musel
// port roads and similar would otherwise cut whole areas off the network (v0.19 decision).
// Tag values are compared lowercase and trimmed. The tags come from scripts/export-network.py.
var BIKE_ALLOWED_RE = /^(yes|designated|permissive|destination)$/;
// Ways treated as closed to bikes by name, because OSM has no tag that says so (v0.19). The
// AS-II's trunk sections inside Gijón carry no motorroad/bicycle/access tag (checked on Overpass,
// Dec 2026); only its motorway sections are caught by the tag rule. Delete an entry to go back to tags.
var SAFE_ROUTING_BANNED_NAMES = {
    'Autovía Oviedo - Gijón/Xixón (Autovía Industrial)': 'AS-II, trunk sections untagged in OSM'
};
function safeRoutingIsBannedForBikes(props) {
    var tag = function (k) { return String(props[k] == null ? '' : props[k]).toLowerCase().trim(); };
    if (props.name && SAFE_ROUTING_BANNED_NAMES[props.name]) return true;
    var hw = tag('highway');
    if (hw === 'motorway' || hw === 'motorway_link') return true;
    if (tag('motorroad') === 'yes') return true;
    var bicycle = tag('bicycle');
    if (bicycle === 'no') return true;
    var access = tag('access');
    if (access === 'no' && !BIKE_ALLOWED_RE.test(bicycle)) return true;
    return false;
}

// Initialize map centered on Gijón
// Leaflet.Rotate (optional): enables heading-up rotation during navigation.
// All user-facing rotation gestures/controls are disabled — only navigation rotates the map.
// pitchDrag/shiftKeyRotate are off because they hijack right-drag (used by the report context menu).
var MAP_ROTATE_SUPPORTED = typeof L.Map.prototype.setBearing === 'function';
if (!MAP_ROTATE_SUPPORTED) {
    console.warn('⚠ leaflet-rotate no disponible: la navegación funcionará en modo norte arriba');
}
const map = L.map('map', Object.assign({
    zoomControl: false  // Remove default zoom controls
}, MAP_ROTATE_SUPPORTED ? {
    rotate: true,
    bearing: 0,
    rotateControl: false,
    touchRotate: false,
    touchPitch: false,
    shiftKeyRotate: false,
    pitchDrag: false,
    compassBearing: false
} : {})).setView([43.5322, -5.6611], 13);

// Add OpenStreetMap base layer
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19
}).addTo(map);

// Layer groups for toggling
let cyclingLayer = L.layerGroup();
let busLayer = L.layerGroup();
let pollutionLayer = L.layerGroup();
let iqairLayer = L.layerGroup();
let schoolsLayer = L.layerGroup();

// IQAir API configuration
const IQAIR_API_KEY = '155ae5ba-cd36-4228-8138-fb443109e176';

// Custom bus stop icon
const busIcon = L.divIcon({
    html: '🚌',
    className: 'bus-icon',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12]
});

// Custom school icon
const schoolIcon = L.divIcon({
    html: '<div style="background: #f97316; border-radius: 50%; width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">🏫</div>',
    className: 'school-icon',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15]
});

// Function to get pollution circle color
function getPollutionColor(level) {
    const colors = {
        'Good': '#22c55e',
        'Moderate': '#eab308',
        'Poor': '#f97316',
        'Very Poor': '#ef4444',
        'Inactive': '#9ca3af',
        'No data': '#9ca3af'
    };
    return colors[level] || '#9ca3af';
}

// Function to get AQI badge class
function getAqiBadgeClass(level) {
    const classes = {
        'Good': 'aqi-good',
        'Moderate': 'aqi-moderate',
        'Poor': 'aqi-poor',
        'Very Poor': 'aqi-verypoor'
    };
    return classes[level] || '';
}

// Load and display cycling lanes
fetch('data/cycling-lanes.geojson')
    .then(response => response.json())
    .then(data => {
        L.geoJSON(data, {
            style: function(feature) {
                return {
                    color: '#2563eb',
                    weight: 3,
                    opacity: 0.7
                };
            },
            onEachFeature: function(feature, layer) {
                const props = feature.properties;
                let popupContent = '<div class="popup-title">';
                
                if (props.name) {
                    popupContent += props.name;
                } else {
                    popupContent += 'Carril bici';
                }
                
                popupContent += '</div>';
                
                if (props.highway === 'cycleway') {
                    popupContent += '<div class="popup-detail"><strong>Tipo:</strong> Carril bici dedicado</div>';
                } else if (props.cycleway) {
                    popupContent += '<div class="popup-detail"><strong>Tipo:</strong> Carril compartido</div>';
                } else if (props.bicycle === 'designated') {
                    popupContent += '<div class="popup-detail"><strong>Tipo:</strong> Camino peatonal/ciclista</div>';
                }
                
                if (props.surface) {
                    popupContent += `<div class="popup-detail"><strong>Superficie:</strong> ${props.surface}</div>`;
                }
                
                if (props.lit === 'yes') {
                    popupContent += '<div class="popup-detail"><strong>Iluminación:</strong> Sí</div>';
                }
                
                if (props.maxspeed) {
                    popupContent += `<div class="popup-detail"><strong>Velocidad máx:</strong> ${props.maxspeed} km/h</div>`;
                }
                
                layer.bindPopup(popupContent);
            }
        }).addTo(cyclingLayer);
        
        console.log('Cycling lanes loaded');
    })
    .catch(error => console.error('Error loading cycling lanes:', error));

// Load and display bus stops
// Bus routes and stops with offsetting loaded below

// Load and display pollution data (hybrid: live API with fallback)
async function loadPollutionData() {
    const LIVE_API = 'https://opendata.gijon.es/descargar.php?id=1&tipo=JSON';
    const FALLBACK_FILE = 'data/pollution.geojson';
    
    let data;
    let dataSource = 'live';
    
    try {
        // Try live API first
        console.log('Fetching live pollution data from API...');
        const response = await fetch(LIVE_API);
        
        if (!response.ok) {
            throw new Error(`API returned ${response.status}`);
        }
        
        const apiData = await response.json();
        
        // Convert API format to GeoJSON
        data = convertApiToGeoJSON(apiData);
        console.log('✓ Live pollution data loaded from API');
        
    } catch (error) {
        // Fall back to static file
        console.warn('⚠ Live API failed, falling back to static file:', error.message);
        dataSource = 'cached';
        
        try {
            const response = await fetch(FALLBACK_FILE);
            data = await response.json();
            console.log('✓ Pollution data loaded from static file (cached)');
        } catch (fallbackError) {
            console.error('✗ Both live API and fallback failed:', fallbackError);
            return;
        }
    }
    
    // Display the data on the map
    displayPollutionData(data, dataSource);
}

// Convert API response to GeoJSON format
function convertApiToGeoJSON(apiData) {
    const stations = {};
    const readings = apiData.calidadairemediatemporales.calidadairemediatemporal;
    
    // Group readings by station and calculate averages
    readings.forEach(reading => {
        const stationId = reading.estacion;
        
        if (!stations[stationId]) {
            stations[stationId] = {
                id: stationId,
                name: reading.título,
                lat: reading.latitud,
                lon: reading.longitud,
                pm25: [],
                pm10: [],
                no2: [],
                o3: [],
                latestDate: null,
                latestPeriod: 0
            };
        }
        
        const station = stations[stationId];
        
        // Collect readings
        if (reading.pm25) station.pm25.push(parseFloat(reading.pm25));
        if (reading.pm10) station.pm10.push(parseFloat(reading.pm10));
        if (reading.no2) station.no2.push(parseFloat(reading.no2));
        if (reading.o3) station.o3.push(parseFloat(reading.o3));
        
        // Track latest reading
        const readingDate = reading.fecha;
        const readingPeriod = reading.periodo;
        
        if (!station.latestDate || readingDate > station.latestDate || 
            (readingDate === station.latestDate && readingPeriod > station.latestPeriod)) {
            station.latestDate = readingDate;
            station.latestPeriod = readingPeriod;
        }
    });
    
    // Convert to GeoJSON
    const features = Object.values(stations).map(station => {
        const avg = (arr) => arr.length > 0 ? arr.reduce((a, b) => a + b) / arr.length : null;
        
        // Check if station data is stale (more than 30 days old)
        const isStale = (() => {
            if (!station.latestDate) return true;
            const latestDate = new Date(station.latestDate);
            const today = new Date();
            const daysDiff = (today - latestDate) / (1000 * 60 * 60 * 24);
            return daysDiff > 30;
        })();
        
        const pm25Avg = avg(station.pm25);
        const pm10Avg = avg(station.pm10);
        const no2Avg = avg(station.no2);
        const o3Avg = avg(station.o3);
        
        let aqiScore = null;
        let aqiLevel, color;
        
        if (isStale) {
            // Station is inactive - mark as gray
            aqiLevel = 'Inactive';
            color = 'gray';
            aqiScore = null;
        } else {
            // Calculate AQI for active stations
            const scores = [];
            if (pm25Avg) scores.push(pm25Avg / 25 * 100);
            if (pm10Avg) scores.push(pm10Avg / 50 * 100);
            if (no2Avg) scores.push(no2Avg / 40 * 100);
            if (scores.length > 0) aqiScore = scores.reduce((a, b) => a + b) / scores.length;
            
            if (aqiScore < 50) {
                aqiLevel = 'Good';
                color = 'green';
            } else if (aqiScore < 75) {
                aqiLevel = 'Moderate';
                color = 'yellow';
            } else if (aqiScore < 100) {
                aqiLevel = 'Poor';
                color = 'orange';
            } else {
                aqiLevel = 'Very Poor';
                color = 'red';
            }
        }
        
        // Format timestamp
        const latestReading = station.latestDate ? 
            `${station.latestDate} ${String(station.latestPeriod).padStart(2, '0')}:00` : null;
        
        return {
            type: 'Feature',
            properties: {
                station_id: station.id,
                name: station.name,
                pm25_avg: pm25Avg ? Math.round(pm25Avg * 10) / 10 : null,
                pm10_avg: pm10Avg ? Math.round(pm10Avg * 10) / 10 : null,
                no2_avg: no2Avg ? Math.round(no2Avg * 10) / 10 : null,
                o3_avg: o3Avg ? Math.round(o3Avg * 10) / 10 : null,
                aqi_score: aqiScore ? Math.round(aqiScore * 10) / 10 : null,
                aqi_level: aqiLevel,
                color: color,
                latest_reading: latestReading
            },
            geometry: {
                type: 'Point',
                coordinates: [station.lon, station.lat]
            }
        };
    });
    
    return {
        type: 'FeatureCollection',
        features: features
    };
}

// Display pollution data on map
function displayPollutionData(data, dataSource) {
        L.geoJSON(data, {
            pointToLayer: function(feature, latlng) {
                const color = getPollutionColor(feature.properties.aqi_level);
                
                // Create glow/halo effect (larger transparent circle)
                const glowRadius = 150; // meters (~2 blocks)
                const glow = L.circle(latlng, {
                    radius: glowRadius,
                    fillColor: color,
                    fillOpacity: 0.15,
                    color: color,
                    weight: 1,
                    opacity: 0.3,
                    className: 'pollution-glow'
                });
                
                // Create main station marker (smaller solid circle)
                const marker = L.circleMarker(latlng, {
                    radius: 10,
                    fillColor: color,
                    color: '#fff',
                    weight: 2,
                    opacity: 1,
                    fillOpacity: 0.9
                });
                
                // Store reference to marker for popup binding
                marker._isMainMarker = true;
                
                // Group them together
                const layerGroup = L.layerGroup([glow, marker]);
                
                return layerGroup;
            },
            onEachFeature: function(feature, layer) {
                // Find the main marker within the layer group
                let mainMarker = null;
                if (layer instanceof L.LayerGroup) {
                    layer.eachLayer(function(l) {
                        if (l._isMainMarker) {
                            mainMarker = l;
                        }
                    });
                } else {
                    mainMarker = layer;
                }
                
                if (!mainMarker) return;
                
                const props = feature.properties;
                let popupContent = '<div class="popup-title">' + props.name + '</div>';

                // Check if station is inactive
                if (props.aqi_level === 'Inactive') {
                    popupContent += '<div class="popup-detail" style="font-size: 11px; color: #888; margin-bottom: 6px;">Estación inactiva</div>';
                    popupContent += `<div class="popup-detail">
                        <span class="aqi-badge" style="background-color: #9ca3af;">
                            Fuera de servicio
                        </span>
                    </div>`;

                    if (props.latest_reading) {
                        popupContent += `<div class="popup-detail" style="margin-top: 8px; font-size: 12px; color: #666;">Última lectura: ${props.latest_reading}</div>`;
                        popupContent += `<div class="popup-detail" style="font-size: 11px; color: #999; margin-top: 4px;">Esta estación lleva más de 30 días sin reportar datos.</div>`;
                    }

                    mainMarker.bindPopup(popupContent);
                    return;
                }

                // Active station - show normal data
                const sourceLabel = dataSource === 'live' ?
                    'Datos en tiempo real' : 'Datos en caché';
                popupContent += `<div class="popup-detail" style="font-size: 11px; color: #888; margin-bottom: 6px;">${sourceLabel}</div>`;

                popupContent += `<div class="popup-detail">
                    <span class="aqi-badge ${getAqiBadgeClass(props.aqi_level)}">
                        ${props.aqi_level}
                    </span>
                </div>`;

                if (props.aqi_score) {
                    popupContent += `<div class="popup-detail" style="margin-top: 8px;"><strong>Índice de calidad:</strong> ${props.aqi_score}</div>`;
                }

                if (props.pm25_avg) {
                    popupContent += `<div class="popup-detail"><strong>PM2.5:</strong> ${props.pm25_avg} μg/m³</div>`;
                }

                if (props.pm10_avg) {
                    popupContent += `<div class="popup-detail"><strong>PM10:</strong> ${props.pm10_avg} μg/m³</div>`;
                }

                if (props.no2_avg) {
                    popupContent += `<div class="popup-detail"><strong>NO₂:</strong> ${props.no2_avg} μg/m³</div>`;
                }

                if (props.o3_avg) {
                    popupContent += `<div class="popup-detail"><strong>O₃:</strong> ${props.o3_avg} μg/m³</div>`;
                }

                // Add timestamp if available
                if (props.latest_reading) {
                    popupContent += `<div class="popup-detail" style="margin-top: 6px; font-size: 11px; color: #888;">Última lectura: ${props.latest_reading}</div>`;
                } else {
                    popupContent += '<div class="popup-detail" style="margin-top: 6px; font-size: 11px; color: #888;">Promedio de últimas lecturas</div>';
                }

                // Placeholder for 7-day trend (loaded lazily on popup open)
                popupContent += '<div id="trend-' + props.station_id + '" style="margin-top:10px;border-top:1px solid #eee;padding-top:8px;font-size:11px;color:#9ca3af;">Cargando tendencia semanal...</div>';

                mainMarker.bindPopup(popupContent, { minWidth: 220 });

                mainMarker.on('popupopen', function () {
                    pollutionLoadTrend(props.station_id);
                });
            }
        }).addTo(pollutionLayer);
        
        console.log(`Pollution data displayed (source: ${dataSource})`);
}

// Load pollution data on page load
loadPollutionData();

// ============================================================================
// 7-DAY POLLUTION TREND (lazy-loaded on popup open)
// ============================================================================

var _pollutionHistory = null;

function pollutionBuildSparkline(values, color) {
    var filtered = values.filter(function (v) { return v !== null; });
    if (filtered.length < 2) return '';

    var w = 120, h = 28, pad = 2;
    var min = Math.min.apply(null, filtered);
    var max = Math.max.apply(null, filtered);
    var range = max - min || 1;

    var points = [];
    var step = (w - pad * 2) / (values.length - 1);
    values.forEach(function (v, i) {
        if (v === null) return;
        var x = pad + i * step;
        var y = h - pad - ((v - min) / range) * (h - pad * 2);
        points.push(x.toFixed(1) + ',' + y.toFixed(1));
    });

    return '<svg width="' + w + '" height="' + h + '" style="display:block;margin:2px 0">'
        + '<polyline points="' + points.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
        + '</svg>';
}

function pollutionRenderTrend(stationId, history) {
    var el = document.getElementById('trend-' + stationId);
    if (!el) return;

    var station = history[String(stationId)];
    if (!station || !station.daily || station.daily.length === 0) {
        el.innerHTML = '<span style="color:#9ca3af">Sin datos históricos</span>';
        return;
    }

    var days = station.daily;
    var pollutants = [
        { key: 'pm25', label: 'PM2.5', color: '#3b82f6' },
        { key: 'pm10', label: 'PM10', color: '#10b981' },
        { key: 'no2',  label: 'NO₂',  color: '#f59e0b' },
        { key: 'o3',   label: 'O₃',   color: '#8b5cf6' }
    ];

    var html = '<div style="font-size:11px;font-weight:600;color:#374151;margin-bottom:4px">Tendencia 7 días</div>';

    pollutants.forEach(function (p) {
        var values = days.map(function (d) { return d[p.key]; });
        var hasData = values.some(function (v) { return v !== null; });
        if (!hasData) return;

        var latest = null;
        for (var i = values.length - 1; i >= 0; i--) {
            if (values[i] !== null) { latest = values[i]; break; }
        }

        var sparkline = pollutionBuildSparkline(values, p.color);

        html += '<div style="display:flex;align-items:center;gap:6px;margin:3px 0">'
            + '<span style="font-size:10px;color:#6b7280;width:36px">' + p.label + '</span>'
            + sparkline
            + '<span style="font-size:10px;color:#374151">' + latest + '</span>'
            + '</div>';
    });

    // Date range label
    var first = days[0].date.slice(5);
    var last = days[days.length - 1].date.slice(5);
    html += '<div style="font-size:9px;color:#9ca3af;margin-top:2px">' + first + ' → ' + last + '</div>';

    el.innerHTML = html;
}

function pollutionLoadTrend(stationId) {
    if (_pollutionHistory) {
        pollutionRenderTrend(stationId, _pollutionHistory);
        return;
    }

    fetch('data/pollution-history.json')
        .then(function (r) { return r.json(); })
        .then(function (data) {
            _pollutionHistory = data;
            pollutionRenderTrend(stationId, data);
        })
        .catch(function () {
            var el = document.getElementById('trend-' + stationId);
            if (el) el.innerHTML = '<span style="color:#9ca3af">Sin datos históricos</span>';
        });
}

// Load and display IQAir data
async function loadIQAirData() {
    try {
        // Use GPS coordinates for Gijón instead of city/state names
        const lat = 43.5138;
        const lon = -5.6535;
        const url = `https://api.airvisual.com/v2/nearest_city?lat=${lat}&lon=${lon}&key=${IQAIR_API_KEY}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            console.error('IQAir API error:', response.status);
            return;
        }
        
        const data = await response.json();
        
        if (data.status !== 'success') {
            console.error('IQAir API returned error:', data);
            return;
        }
        
        const pollution = data.data.current.pollution;
        const weather = data.data.current.weather;
        
        // Calculate color based on AQI
        let color;
        const aqi = pollution.aqius;
        if (aqi <= 50) {
            color = '#22c55e'; // Good - green
        } else if (aqi <= 100) {
            color = '#eab308'; // Moderate - yellow
        } else if (aqi <= 150) {
            color = '#f97316'; // Unhealthy for sensitive - orange
        } else {
            color = '#ef4444'; // Unhealthy - red
        }
        
        // Create IQAir marker (different style - diamond shape)
        const iqairMarker = L.circleMarker([lat, lon], {
            radius: 12,
            fillColor: color,
            color: '#6366f1', // Indigo border to distinguish from official stations
            weight: 3,
            opacity: 1,
            fillOpacity: 0.7
        }).addTo(iqairLayer);
        
        // Create popup content
        let popupContent = '<div class="popup-title">IQAir - Gijón (Ciudad)</div>';
        popupContent += '<div class="popup-detail" style="font-size: 11px; color: #888; margin-bottom: 6px;">Estimación a nivel ciudad</div>';
        
        let aqiLevel;
        if (aqi <= 50) {
            aqiLevel = 'Good';
        } else if (aqi <= 100) {
            aqiLevel = 'Moderate';
        } else if (aqi <= 150) {
            aqiLevel = 'Unhealthy for Sensitive';
        } else {
            aqiLevel = 'Unhealthy';
        }
        
        popupContent += `<div class="popup-detail">
            <span class="aqi-badge" style="background-color: ${color};">
                ${aqiLevel}
            </span>
        </div>`;
        
        popupContent += `<div class="popup-detail" style="margin-top: 8px;"><strong>AQI (US):</strong> ${aqi}</div>`;
        
        if (pollution.pm25) {
            popupContent += `<div class="popup-detail"><strong>PM2.5:</strong> ${pollution.pm25} μg/m³</div>`;
        }
        
        if (weather.tp) {
            popupContent += `<div class="popup-detail"><strong>Temperatura:</strong> ${weather.tp}°C</div>`;
        }
        
        if (weather.hu) {
            popupContent += `<div class="popup-detail"><strong>Humedad:</strong> ${weather.hu}%</div>`;
        }
        
        popupContent += '<div class="popup-detail" style="margin-top: 6px; font-size: 11px; color: #888;">Datos en tiempo real de IQAir</div>';
        
        iqairMarker.bindPopup(popupContent);
        
        console.log('IQAir data loaded successfully');
    } catch (error) {
        console.error('Error loading IQAir data:', error);
    }
}

// Load IQAir data when map loads
loadIQAirData();

// Layer toggle controls
document.getElementById('toggle-carriles-bici').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(cyclingLayer);
    } else {
        map.removeLayer(cyclingLayer);
    }
});

document.getElementById('toggle-paradas-autobus').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(busLayer);
    } else {
        map.removeLayer(busLayer);
    }
});

document.getElementById('toggle-calidad-aire').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(pollutionLayer);
    } else {
        map.removeLayer(pollutionLayer);
    }
});

document.getElementById('toggle-iqair').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(iqairLayer);
    } else {
        map.removeLayer(iqairLayer);
    }
});

document.getElementById('toggle-colegios-publicos').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(schoolsLayer);
    } else {
        map.removeLayer(schoolsLayer);
    }
});

// Load schools
fetch('data/schools.geojson')
    .then(response => response.json())
    .then(data => {
        L.geoJSON(data, {
            pointToLayer: function(feature, latlng) {
                return L.marker(latlng, { icon: schoolIcon });
            },
            onEachFeature: function(feature, layer) {
                const props = feature.properties;
                let popupContent = '<div class="popup-title">🏫 ' + props.name + '</div>';
                if (props.address) popupContent += `<div class="popup-detail"><strong>Dirección:</strong> ${props.address}</div>`;
                if (props.phone) popupContent += `<div class="popup-detail"><strong>Teléfono:</strong> ${props.phone}</div>`;
                if (props.email) popupContent += `<div class="popup-detail"><strong>Email:</strong> ${props.email}</div>`;
                if (props.hours) popupContent += `<div class="popup-detail"><strong>Horario:</strong> ${props.hours}</div>`;
                if (props.info) popupContent += `<div class="popup-detail" style="font-size: 12px; color: #666; margin-top: 6px;">${props.info}</div>`;
                layer.bindPopup(popupContent);
            }
        }).addTo(schoolsLayer);
        console.log('Schools loaded');
    })
    .catch(error => console.error('Error loading schools:', error));

// Add scale control
L.control.scale({ imperial: false, metric: true }).addTo(map);

console.log('Map initialized');


// ============================================================================
// BUS SYSTEM - WITH LINE OFFSETTING FOR OVERLAPPING ROUTES
// ============================================================================

let busRoutesLayer = L.layerGroup();
let routesByLine = {};
let allRouteReferences = [];

const busLineColors = [
    '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', 
    '#1abc9c', '#e67e22', '#16a085', '#c0392b', '#9c27b0',
    '#ff5722', '#00bcd4', '#795548', '#607d8b', '#ff9800'
];

function getBusLineColor(lineRef) {
    if (!lineRef) return '#999999';
    let hash = 0;
    for (let i = 0; i < lineRef.length; i++) {
        hash = lineRef.charCodeAt(i) + ((hash << 5) - hash);
    }
    return busLineColors[Math.abs(hash) % busLineColors.length];
}


function updateLineButtons() {
    const container = document.getElementById('line-buttons-container');
    if (!container) return;
    
    container.innerHTML = '';
    
    const sortedLines = Object.keys(routesByLine).sort((a, b) => {
        const numA = parseInt(a.replace(/[^0-9]/g, '')) || 999;
        const numB = parseInt(b.replace(/[^0-9]/g, '')) || 999;
        return numA - numB;
    });
    
    sortedLines.forEach(line => {
        const color = getBusLineColor(line);
        const button = document.createElement('button');
        button.textContent = line;
        button.className = 'line-selector-btn';
        button.dataset.line = line;
        button.style.cssText = `
            background: ${color};
            color: white;
            border: none;
            padding: 6px 12px;
            border-radius: 4px;
            cursor: pointer;
            font-weight: bold;
            font-size: 12px;
            transition: all 0.2s;
        `;
        
        button.onclick = function() {
            highlightBusLine(line);
        };
        
        container.appendChild(button);
    });
}

// Function to offset a LineString by a perpendicular distance
function offsetLineString(coordinates, offsetPixels) {
    if (coordinates.length < 2) return coordinates;
    
    const offsetDegrees = offsetPixels * 0.00001; // Approximate conversion
    const offsetCoords = [];
    
    for (let i = 0; i < coordinates.length - 1; i++) {
        const p1 = coordinates[i];
        const p2 = coordinates[i + 1];
        
        // Calculate perpendicular vector
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        const len = Math.sqrt(dx * dx + dy * dy);
        
        if (len === 0) {
            offsetCoords.push([p1[0], p1[1]]);
            continue;
        }
        
        // Perpendicular vector (rotated 90 degrees)
        const perpX = -dy / len;
        const perpY = dx / len;
        
        // Apply offset
        const offsetPoint = [
            p1[0] + perpX * offsetDegrees,
            p1[1] + perpY * offsetDegrees
        ];
        
        offsetCoords.push(offsetPoint);
    }
    
    // Add last point
    const lastIdx = coordinates.length - 1;
    const p1 = coordinates[lastIdx - 1];
    const p2 = coordinates[lastIdx];
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    
    if (len > 0) {
        const perpX = -dy / len;
        const perpY = dx / len;
        offsetCoords.push([
            p2[0] + perpX * offsetDegrees,
            p2[1] + perpY * offsetDegrees
        ]);
    } else {
        offsetCoords.push([p2[0], p2[1]]);
    }
    
    return offsetCoords;
}

// Apply offset to geometry
function offsetGeometry(geometry, offsetPixels) {
    if (geometry.type === 'LineString') {
        return {
            type: 'LineString',
            coordinates: offsetLineString(geometry.coordinates, offsetPixels)
        };
    } else if (geometry.type === 'MultiLineString') {
        return {
            type: 'MultiLineString',
            coordinates: geometry.coordinates.map(line => 
                offsetLineString(line, offsetPixels)
            )
        };
    }
    return geometry;
}

// Load bus routes with offsetting
fetch('data/gijon-bus-routes.geojson')
    .then(response => response.json())
    .then(data => {
        console.log(`Loading ${data.features.length} route features...`);
        
        // Group by line
        data.features.forEach(feature => {
            const line = feature.properties.line;
            if (!routesByLine[line]) {
                routesByLine[line] = [];
            }
            routesByLine[line].push(feature);
        });
        
        console.log(`Grouped into ${Object.keys(routesByLine).length} unique lines`);
        
        // Assign offset to each route based on its position in the list
        // Routes will be offset from -15 to +15 pixels perpendicular to the line
        const totalRoutes = data.features.length;
        
        data.features.forEach((feature, index) => {
            const line = feature.properties.line;
            const color = getBusLineColor(line);
            
            // Calculate offset: spread routes across a range
            // For overlapping routes, this creates parallel lines
            const offsetPixels = ((index % 7) - 3) * 5; // -15, -10, -5, 0, 5, 10, 15
            
            // Apply offset to geometry
            const offsetGeom = offsetGeometry(feature.geometry, offsetPixels);
            
            // Create feature with offset geometry
            const offsetFeature = {
                type: 'Feature',
                properties: feature.properties,
                geometry: offsetGeom
            };
            
            // Create layer
            const routeLayer = L.geoJSON(offsetFeature, {
                style: {
                    color: color,
                    weight: 4,
                    opacity: 0.7,
                    lineCap: 'round',
                    lineJoin: 'round'
                },
                onEachFeature: function(feat, layer) {
                    const props = feat.properties;
                    let popup = `<div class="popup-title">🚌 Línea ${props.line}</div>`;
                    if (props.name) {
                        popup += `<div class="popup-detail"><strong>${props.name}</strong></div>`;
                    }
                    if (props.from && props.to) {
                        popup += `<div class="popup-detail" style="margin-top: 6px;">
                            <strong>Desde:</strong> ${props.from}<br>
                            <strong>Hasta:</strong> ${props.to}
                        </div>`;
                    }
                    layer.bindPopup(popup);
                }
            });
            
            routeLayer.addTo(busRoutesLayer);
            
            allRouteReferences.push({
                layer: routeLayer,
                line: line,
                color: color
            });
        });
        
        updateLineButtons();
        
        console.log(`✓ Loaded ${allRouteReferences.length} route layers with offsets`);
    })
    .catch(error => console.error('Error loading bus routes:', error));

// Load bus stops
fetch('data/bus-stops.geojson')
    .then(response => response.json())
    .then(data => {
        L.geoJSON(data, {
            pointToLayer: function(feature, latlng) {
                return L.marker(latlng, { icon: busIcon });
            },
            onEachFeature: function(feature, layer) {
                const props = feature.properties;
                let popup = '<div class="popup-title">🚏 Parada de Autobús</div>';
                
                if (props.name) {
                    popup += `<div class="popup-detail"><strong>${props.name}</strong></div>`;
                }
                
                if (props.lines_array && props.lines_array.length > 0) {
                    popup += `<div class="popup-detail" style="margin-top: 8px;">
                        <strong>🚌 Líneas que paran aquí:</strong>
                    </div>`;
                    popup += '<div style="display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px;">';
                    
                    props.lines_array.forEach(line => {
                        const color = getBusLineColor(line);
                        popup += `<button 
                            class="stop-line-btn" 
                            data-line="${line}"
                            style="background: ${color}; color: white; border: none; 
                                   padding: 5px 11px; border-radius: 4px; cursor: pointer;
                                   font-weight: bold; font-size: 12px; transition: all 0.2s;">
                            ${line}
                        </button>`;
                    });
                    
                    popup += '</div>';
                    popup += `<div class="popup-detail" style="margin-top: 6px; font-size: 11px; color: #888;">
                        Click una línea para resaltarla
                    </div>`;
                }
                
                layer.bindPopup(popup);
                
                layer.on('popupopen', function() {
                    document.querySelectorAll('.stop-line-btn').forEach(btn => {
                        btn.onmouseover = function() {
                            this.style.transform = 'scale(1.1)';
                        };
                        btn.onmouseout = function() {
                            this.style.transform = 'scale(1)';
                        };
                        btn.onclick = function() {
                            highlightBusLine(this.dataset.line);
                        };
                    });
                });
            }
        }).addTo(busLayer);
        
        console.log('Bus stops loaded');
    })
    .catch(error => console.error('Error loading bus stops:', error));

function highlightBusLine(lineRef) {
    console.log('Highlighting line:', lineRef);
    
    allRouteReferences.forEach(ref => {
        ref.layer.eachLayer(layer => {
            if (layer.setStyle) {
                layer.setStyle({
                    opacity: 0.2,
                    weight: 3
                });
            }
        });
    });
    
    allRouteReferences.forEach(ref => {
        if (ref.line === lineRef) {
            ref.layer.eachLayer(layer => {
                if (layer.setStyle) {
                    layer.setStyle({
                        opacity: 1,
                        weight: 6,
                        color: ref.color
                    });
                    layer.bringToFront();
                }
            });
        }
    });
    
    document.querySelectorAll('.line-selector-btn').forEach(btn => {
        if (btn.dataset.line === lineRef) {
            btn.style.boxShadow = '0 0 0 3px rgba(0,0,0,0.3)';
        } else {
            btn.style.boxShadow = 'none';
        }
    });
}

function resetAllBusRoutes() {
    console.log('Resetting all routes');
    
    allRouteReferences.forEach(ref => {
        ref.layer.eachLayer(layer => {
            if (layer.setStyle) {
                layer.setStyle({
                    opacity: 0.7,
                    weight: 4,
                    color: ref.color
                });
            }
        });
    });
    
    document.querySelectorAll('.line-selector-btn').forEach(btn => {
        btn.style.boxShadow = 'none';
    });
}

document.getElementById('toggle-rutas-autobus').addEventListener('change', function(e) {
    const section = document.getElementById('bus-line-section');

    if (e.target.checked) {
        map.addLayer(busRoutesLayer);
        if (section) section.style.display = 'block';
    } else {
        map.removeLayer(busRoutesLayer);
        if (section) section.style.display = 'none';
        resetAllBusRoutes();
    }
});

window.highlightBusLine = highlightBusLine;
window.resetAllBusRoutes = resetAllBusRoutes;

console.log('✓ Enhanced bus system with line offsetting loaded');


// ============================================================================
// RED DE SENDAS CICLABLES (CYCLING PATHS NETWORK)
// ============================================================================

let sendasLayer = L.layerGroup();

// Load cycling paths network
fetch('data/red-de-sendas-ciclables.geojson')
    .then(response => response.json())
    .then(data => {
        L.geoJSON(data, {
            style: function(feature) {
                return {
                    color: '#10b981',  // Green color for cycling paths
                    weight: 4,
                    opacity: 0.8,
                    lineCap: 'round',
                    lineJoin: 'round',
                    dashArray: '8, 4'  // Dashed line to differentiate from bike lanes
                };
            },
            onEachFeature: function(feature, layer) {
                const props = feature.properties;
                
                let popupContent = '<div class="popup-title">🚴 Senda Ciclable</div>';
                
                if (props.layer) {
                    popupContent += `<div class="popup-detail"><strong>Tipo:</strong> ${props.layer}</div>`;
                }
                
                if (props.longitud) {
                    const lengthKm = (props.longitud / 1000).toFixed(2);
                    popupContent += `<div class="popup-detail"><strong>Longitud:</strong> ${lengthKm} km</div>`;
                }
                
                layer.bindPopup(popupContent);
                
                // Highlight on hover
                layer.on('mouseover', function() {
                    this.setStyle({ weight: 6, opacity: 1 });
                });
                
                layer.on('mouseout', function() {
                    this.setStyle({ weight: 4, opacity: 0.8 });
                });
            }
        }).addTo(sendasLayer);
        
        console.log('Sendas ciclables loaded');
    })
    .catch(error => console.error('Error loading sendas ciclables:', error));

// Toggle sendas ciclables
document.getElementById('toggle-sendas').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(sendasLayer);
    } else {
        map.removeLayer(sendasLayer);
    }
});


// ============================================================================
// RED DE CICLOCARRILES (SHARED CAR/BIKE STREETS)
// ============================================================================

let ciclocarrilesLayer = L.layerGroup();

// Load ciclocarriles (shared streets with bike markings)
fetch('data/red-de-ciclocarriles.geojson')
    .then(response => response.json())
    .then(data => {
        L.geoJSON(data, {
            style: function(feature) {
                return {
                    color: '#f59e0b',  // Amber/orange color for shared use
                    weight: 4,
                    opacity: 0.7,
                    lineCap: 'round',
                    lineJoin: 'round',
                    dashArray: '10, 5, 2, 5'  // Dash-dot pattern to show shared nature
                };
            },
            onEachFeature: function(feature, layer) {
                const props = feature.properties;
                
                let popupContent = '<div class="popup-title">🚴🚗 Ciclocarril</div>';
                popupContent += '<div class="popup-detail" style="font-size: 12px; color: #666; margin-top: 4px;">Calle compartida con marcas ciclistas</div>';
                
                if (props.tipo) {
                    popupContent += `<div class="popup-detail" style="margin-top: 6px;"><strong>Tipo:</strong> ${props.tipo}</div>`;
                }
                
                if (props.longitud_m) {
                    const lengthKm = (props.longitud_m / 1000).toFixed(2);
                    popupContent += `<div class="popup-detail"><strong>Longitud:</strong> ${lengthKm} km</div>`;
                }
                
                layer.bindPopup(popupContent);
                
                // Highlight on hover
                layer.on('mouseover', function() {
                    this.setStyle({ weight: 6, opacity: 0.95 });
                });
                
                layer.on('mouseout', function() {
                    this.setStyle({ weight: 4, opacity: 0.7 });
                });
            }
        }).addTo(ciclocarrilesLayer);
        
        console.log('Ciclocarriles loaded');
    })
    .catch(error => console.error('Error loading ciclocarriles:', error));

// Toggle ciclocarriles
document.getElementById('toggle-ciclocarriles').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(ciclocarrilesLayer);
    } else {
        map.removeLayer(ciclocarrilesLayer);
    }
});


// ============================================================================
// APARCAMIENTOS PARA BICICLETAS (BIKE PARKING)
// ============================================================================

let bikesParkingLayer = L.layerGroup();

// Custom bike parking icon
const bikeParkingIcon = L.divIcon({
    html: '<div style="background: #8b5cf6; border-radius: 50%; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3); font-size: 14px;">🅿️</div>',
    className: 'bike-parking-icon',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12]
});

// Load bike parking locations
fetch('data/aparcamientos-para-bicicletas.geojson')
    .then(response => response.json())
    .then(data => {
        L.geoJSON(data, {
            pointToLayer: function(feature, latlng) {
                return L.marker(latlng, { icon: bikeParkingIcon });
            },
            onEachFeature: function(feature, layer) {
                const props = feature.properties;
                
                let popupContent = '<div class="popup-title">🅿️ Aparcamiento de Bicicletas</div>';
                
                // Show coordinates as reference
                if (props.latitud && props.longitud) {
                    popupContent += `<div class="popup-detail" style="font-size: 11px; color: #888;">
                        ${props.latitud.toFixed(5)}, ${props.longitud.toFixed(5)}
                    </div>`;
                }
                
                // If capacity info exists
                if (props.plazas) {
                    popupContent += `<div class="popup-detail" style="margin-top: 6px;">
                        <strong>Plazas:</strong> ${props.plazas}
                    </div>`;
                }
                
                // If type info exists
                if (props.tipo) {
                    popupContent += `<div class="popup-detail">
                        <strong>Tipo:</strong> ${props.tipo}
                    </div>`;
                }
                
                layer.bindPopup(popupContent);
            }
        }).addTo(bikesParkingLayer);
        
        console.log(`Bike parking loaded: ${data.features.length} locations`);
    })
    .catch(error => console.error('Error loading bike parking:', error));

// Toggle bike parking
document.getElementById('toggle-aparcamientos-bici').addEventListener('change', function(e) {
    if (e.target.checked) {
        map.addLayer(bikesParkingLayer);
    } else {
        map.removeLayer(bikesParkingLayer);
    }
});

// ============================================================================
// ADDRESS SEARCH — live autocomplete (Nominatim, biased to Gijón)
// ============================================================================

(function () {
    var searchInput = document.getElementById('search-input');
    var clearBtn = document.getElementById('search-clear-btn');
    var searchBar = document.getElementById('search-bar');
    if (!searchInput || !clearBtn || !searchBar) return;

    var searchMarker = null;
    var debounceTimer = null;
    var currentResults = [];
    var highlightIndex = -1;

    // Create dropdown element
    var dropdown = document.createElement('div');
    dropdown.id = 'search-dropdown';
    searchBar.appendChild(dropdown);

    function buildQuery(raw) {
        var q = raw.trim();
        if (!q) return '';
        if (q.toLowerCase().includes('gijón') || q.toLowerCase().includes('gijon')) return q;
        return q + ', Gijón, Asturias, Spain';
    }

    function fetchResults(query) {
        var url = 'https://nominatim.openstreetmap.org/search?format=json&limit=6'
            + '&viewbox=-5.73,43.58,-5.58,43.47&bounded=0&countrycodes=es'
            + '&q=' + encodeURIComponent(query);

        return fetch(url).then(function (r) { return r.json(); });
    }

    function shortenName(displayName) {
        var parts = displayName.split(',');
        // Show up to 3 parts (street, area, city) to keep it readable
        return parts.slice(0, 3).map(function (s) { return s.trim(); }).join(', ');
    }

    function renderDropdown(results) {
        currentResults = results;
        highlightIndex = -1;
        dropdown.innerHTML = '';

        if (results.length === 0) {
            dropdown.innerHTML = '<div class="search-dropdown-empty">Sin resultados</div>';
            dropdown.style.display = 'block';
            return;
        }

        results.forEach(function (result, i) {
            var item = document.createElement('div');
            item.className = 'search-dropdown-item';
            item.textContent = shortenName(result.display_name);
            item.addEventListener('mousedown', function (e) {
                e.preventDefault();
                selectResult(result);
            });
            dropdown.appendChild(item);
        });

        dropdown.style.display = 'block';
    }

    function closeDropdown() {
        dropdown.style.display = 'none';
        dropdown.innerHTML = '';
        currentResults = [];
        highlightIndex = -1;
    }

    function selectResult(result) {
        var lat = parseFloat(result.lat);
        var lng = parseFloat(result.lon);

        if (searchMarker) map.removeLayer(searchMarker);

        searchMarker = L.marker([lat, lng]).addTo(map);
        var popupHtml = '<strong>' + shortenName(result.display_name) + '</strong>'
            + '<div style="margin-top:8px"><button onclick="routeDirectionsTo('
            + lat + ',' + lng + ',\'' + shortenName(result.display_name).replace(/'/g, "\\'") + '\')"'
            + ' style="background:#3b82f6;color:white;border:none;border-radius:4px;padding:5px 10px;font-size:11px;cursor:pointer;width:100%">'
            + '🧭 Cómo llegar</button></div>';
        searchMarker.bindPopup(popupHtml).openPopup();

        map.flyTo([lat, lng], 17, { duration: 1 });

        searchInput.value = shortenName(result.display_name);
        clearBtn.style.display = 'block';
        closeDropdown();
    }

    function updateHighlight() {
        var items = dropdown.querySelectorAll('.search-dropdown-item');
        items.forEach(function (el, i) {
            el.classList.toggle('highlighted', i === highlightIndex);
        });
    }

    function doLiveSearch() {
        var raw = searchInput.value.trim();
        if (raw.length < 3) {
            closeDropdown();
            return;
        }

        var query = buildQuery(raw);
        fetchResults(query)
            .then(function (data) {
                if (searchInput.value.trim().length < 3) return;
                renderDropdown(data || []);
            })
            .catch(function () {
                closeDropdown();
            });
    }

    // Debounced input handler
    searchInput.addEventListener('input', function () {
        clearBtn.style.display = searchInput.value ? 'block' : 'none';
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(doLiveSearch, 350);
    });

    // Keyboard navigation
    searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (currentResults.length > 0) {
                highlightIndex = Math.min(highlightIndex + 1, currentResults.length - 1);
                updateHighlight();
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (currentResults.length > 0) {
                highlightIndex = Math.max(highlightIndex - 1, 0);
                updateHighlight();
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (highlightIndex >= 0 && highlightIndex < currentResults.length) {
                selectResult(currentResults[highlightIndex]);
            } else if (currentResults.length > 0) {
                selectResult(currentResults[0]);
            } else {
                doLiveSearch();
            }
        } else if (e.key === 'Escape') {
            closeDropdown();
            searchInput.blur();
        }
    });

    // Close on blur (with small delay so mousedown on items fires first)
    searchInput.addEventListener('blur', function () {
        setTimeout(closeDropdown, 150);
    });

    // Clear button
    clearBtn.addEventListener('click', function () {
        searchInput.value = '';
        clearBtn.style.display = 'none';
        closeDropdown();
        if (searchMarker) {
            map.removeLayer(searchMarker);
            searchMarker = null;
        }
    });

    console.log('✓ Address search loaded');
})();

// ============================================================================
// WALK ROUTING (OSRM)
// ============================================================================

var routeFromCoords = null;
var routeToCoords = null;
var routeLine = null;
var routeStartMarker = null;
var routeEndMarker = null;
var routeMode = 'foot';
var bikeInfraLines = null; // cached merged bike infrastructure LineStrings

function routeNominatimSearch(query, callback) {
    var q = query.trim();
    if (q.length < 3) { callback([]); return; }
    if (!q.toLowerCase().includes('gijón') && !q.toLowerCase().includes('gijon')) {
        q += ', Gijón, Asturias, Spain';
    }
    var url = 'https://nominatim.openstreetmap.org/search?format=json&limit=5'
        + '&viewbox=-5.73,43.58,-5.58,43.47&bounded=0&countrycodes=es'
        + '&q=' + encodeURIComponent(q);
    fetch(url)
        .then(function (r) { return r.json(); })
        .then(callback)
        .catch(function () { callback([]); });
}

function routeShortenName(displayName) {
    return displayName.split(',').slice(0, 3).map(function (s) { return s.trim(); }).join(', ');
}

function routeTogglePanel(show) {
    var panel = document.getElementById('route-panel');
    var btn = document.getElementById('route-toggle-btn');
    if (show === undefined) show = panel.style.display === 'none';
    // The route planner stays closed while navigating (navShowCard reopens it on stop)
    if (show && document.body.classList.contains('navigating')) return;
    panel.style.display = show ? 'block' : 'none';
    btn.classList.toggle('active', show);

    // Push layer controls down when panel is visible
    var lc = document.querySelector('.layer-controls');
    if (window.innerWidth >= 769 && lc) {
        lc.style.top = show ? '' : '';
    }
}

// "Mi ubicación": watch for up to ROUTE_LOC_WAIT_MS for a fix of ROUTE_LOC_GOOD_M or better.
// If none arrives, use the most accurate fix seen and say the start point may be approximate.
var ROUTE_LOC_GOOD_M = 50;
var ROUTE_LOC_WAIT_MS = 8000;
var _routeLocWatch = null;

function routeFromNote(text) {
    var el = document.getElementById('route-from-note');
    if (!el) return;
    el.textContent = text || '';
    el.style.display = text ? '' : 'none';
}

function routeGetUserLocation(callback) {
    if (!navigator.geolocation) {
        urShowToast('Tu navegador no soporta geolocalización');
        return;
    }
    routeFromNote(null);
    if (_routeLocWatch) { // a new request replaces one still waiting
        _routeLocWatch.done = true;
        if (_routeLocWatch.id !== null) navigator.geolocation.clearWatch(_routeLocWatch.id);
        clearTimeout(_routeLocWatch.timer);
    }
    var w = { id: null, timer: null, best: null, done: false };
    _routeLocWatch = w;

    function finish(fix) {
        if (w.done) return;
        w.done = true;
        if (w.id !== null) navigator.geolocation.clearWatch(w.id);
        clearTimeout(w.timer);
        if (_routeLocWatch === w) _routeLocWatch = null;
        if (!fix) { urShowToast('No se pudo obtener tu ubicación'); return; }
        if (fix.acc > ROUTE_LOC_GOOD_M) {
            routeFromNote('El punto de partida puede ser aproximado (precisión ' + Math.ceil(fix.acc) + ' m)');
            console.log('Mi ubicación: no fix ≤ ' + ROUTE_LOC_GOOD_M + ' m in ' + (ROUTE_LOC_WAIT_MS / 1000)
                + ' s, using the best one (accuracy ' + Math.ceil(fix.acc) + ' m)');
        }
        callback(fix.lat, fix.lon);
    }

    w.id = navigator.geolocation.watchPosition(function (pos) {
        if (w.done) return;
        var c = pos.coords;
        gpsAccuracyShow(c.accuracy);
        var acc = (typeof c.accuracy === 'number' && isFinite(c.accuracy)) ? c.accuracy : 0;
        var fix = { lat: c.latitude, lon: c.longitude, acc: acc };
        if (!w.best || fix.acc < w.best.acc) w.best = fix;
        if (fix.acc <= ROUTE_LOC_GOOD_M) finish(fix);
    }, function (err) {
        if (err && err.code === 1) finish(null); // permission denied; otherwise keep waiting for the timer
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: ROUTE_LOC_WAIT_MS });

    w.timer = setTimeout(function () { finish(w.best); }, ROUTE_LOC_WAIT_MS);
}

function routeSetupDropdown(inputId, dropdownId, onSelect) {
    var input = document.getElementById(inputId);
    var dropdown = document.getElementById(dropdownId);
    var timer = null;

    input.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
            var q = input.value.trim();
            if (q.length < 3) { dropdown.style.display = 'none'; dropdown.innerHTML = ''; return; }
            routeNominatimSearch(q, function (results) {
                dropdown.innerHTML = '';
                if (!results.length) { dropdown.style.display = 'none'; return; }
                results.forEach(function (r) {
                    var item = document.createElement('div');
                    item.className = 'route-dropdown-item';
                    item.textContent = routeShortenName(r.display_name);
                    item.addEventListener('mousedown', function (e) {
                        e.preventDefault();
                        onSelect(parseFloat(r.lat), parseFloat(r.lon), routeShortenName(r.display_name));
                        dropdown.style.display = 'none';
                    });
                    dropdown.appendChild(item);
                });
                dropdown.style.display = 'block';
            });
        }, 350);
    });

    input.addEventListener('blur', function () {
        setTimeout(function () { dropdown.style.display = 'none'; }, 150);
    });

    input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { dropdown.style.display = 'none'; }
    });
}

var _routeBothResults = null; // {safe, fastest}
var _routeDisplayed = null;   // {route, type: 'safe'|'fastest'|'foot'} — route currently drawn

function routeCalculate() {
    if (!routeFromCoords || !routeToCoords) {
        urShowToast('Selecciona origen y destino');
        return;
    }

    var calcBtn = document.getElementById('route-calculate-btn');
    calcBtn.disabled = true;
    calcBtn.textContent = '⏳ Calculando...';

    // Bike mode with safe routing graph → calculate both safe + fastest
    if (routeMode === 'bike' && window.safeRoutingGraph) {
        var safeResult = null;
        try {
            safeResult = calculateSafeRoute(
                routeFromCoords[0], routeFromCoords[1],
                routeToCoords[0], routeToCoords[1]
            );
        } catch (err) {
            console.error('Safe routing error:', err);
        }

        // Also fetch GraphHopper fastest route
        routeFetchGraphHopper('bike').then(function (fastResult) {
            calcBtn.disabled = false;
            calcBtn.textContent = 'Calcular ruta';

            if (!safeResult && !fastResult) {
                urShowToast('No se encontró ruta');
                return;
            }

            routeClearFromMap();
            _routeBothResults = { safe: safeResult, fastest: fastResult };
            window.currentSafeRoute = safeResult;
            window.currentFastestRoute = fastResult;

            if (safeResult && fastResult) {
                routeShowComparison(safeResult, fastResult);
            } else if (safeResult) {
                routeShowSingleBike(safeResult, 'safe');
            } else {
                routeShowSingleBike(fastResult, 'fastest');
            }

            routeAddEndpointMarkers();
            document.getElementById('route-result').style.display = 'block';
        });
        return;
    }

    // Walk mode or no graph: GraphHopper only
    var profile = routeMode === 'bike' ? 'bike' : 'foot';
    routeFetchGraphHopper(profile).then(function (result) {
        calcBtn.disabled = false;
        calcBtn.textContent = 'Calcular ruta';

        if (!result) {
            urShowToast('No se encontró ruta');
            return;
        }

        routeClearFromMap();
        _routeBothResults = null;

        routeLine = L.geoJSON(result.geometry, {
            style: { color: '#3b82f6', weight: 5, opacity: 0.8 }
        }).addTo(map);
        window.currentRoutePolyline = routeLine;
        _routeDisplayed = { route: result, type: 'foot' };

        routeAddEndpointMarkers();

        var resultInfo = document.getElementById('route-result-info');
        resultInfo.innerHTML = '🚶 <strong>' + result.distKm.toFixed(1) + ' km</strong> · '
            + result.durMin + ' min a pie';
        document.getElementById('route-comparison').style.display = 'none';
        document.getElementById('route-result').style.display = 'block';
    });
}

function routeFetchGraphHopper(profile) {
    var url = 'https://graphhopper.com/api/1/route?profile=' + profile + '&locale=es&instructions=true&points_encoded=false'
        + '&point=' + routeFromCoords[0] + ',' + routeFromCoords[1]
        + '&point=' + routeToCoords[0] + ',' + routeToCoords[1]
        + '&key=[YOUR_API_KEY]';

    return fetch(url)
        .then(function (r) { return r.json(); })
        .then(function (data) {
            if (!data.paths || !data.paths.length) return null;
            var path = data.paths[0];
            var coords = path.points.coordinates;
            var distKm = path.distance / 1000;
            var durMin = Math.round(path.time / 60000);
            if (!path.instructions) console.warn('⚠ GraphHopper response has no instructions');
            // GraphHopper's Spanish text is used as-is; interval = [first, last] point index
            var steps = (path.instructions || []).map(function (ins) {
                var iv = ins.interval || [0, 0];
                return {
                    text: ins.text || '',
                    distance: Math.round(ins.distance || 0),
                    startIdx: iv[0],
                    endIdx: iv[1],
                    sign: ins.sign,
                    streetName: ins.street_name || null
                };
            });
            return {
                coordinates: coords,
                coordsRaw: coords,
                steps: steps,
                geometry: path.points,
                distKm: distKm,
                durMin: durMin,
                distance: distKm,
                duration: durMin,
                score: null,
                safety: null
            };
        })
        .catch(function (err) {
            console.error('GraphHopper error:', err);
            return null;
        });
}

// "No hay ruta segura" flag in the planner: shown when the safe-graph route still needs a busy
// main road (route.noSafeRoute). null hides it.
function routeSetNoSafeFlag(route) {
    var el = document.getElementById('route-no-safe');
    if (!el) return;
    if (!route || !route.noSafeRoute) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.innerHTML = '<strong>⚠️ No hay ruta segura para este trayecto</strong>'
        + 'La única ruta pasa ' + safeRoutingFormatDist(route.mainRoadDist || 0)
        + ' por vías principales con mucho tráfico (en rojo en el mapa).';
    el.style.display = 'block';
}

function routeShowComparison(safe, fast) {
    // Populate tab labels. With no safe route, the safe tab becomes "Ruta menos segura".
    document.getElementById('safe-tab-label').textContent = safe.noSafeRoute ? '⚠️ Ruta menos segura' : '🚴 Segura';
    document.getElementById('safe-dist').textContent = safe.distKm.toFixed(1) + ' km · ' + safe.durMin + ' min';
    var safeIcon = safe.noSafeRoute ? '🔴' : safe.score.safePercent >= 70 ? '🟢' : safe.score.safePercent >= 40 ? '🟡' : '🔴';
    document.getElementById('safe-safety').textContent = safeIcon + ' ' + safe.score.safePercent + '% protegida';

    document.getElementById('fastest-dist').textContent = fast.distKm.toFixed(1) + ' km · ' + fast.durMin + ' min';
    document.getElementById('fastest-safety').textContent = 'Ruta más directa';

    document.getElementById('route-comparison').style.display = 'block';
    document.getElementById('route-result-info').innerHTML = '';

    // Set up tab switching
    var tabs = document.querySelectorAll('.route-tab');
    tabs.forEach(function (tab) {
        tab.onclick = function () {
            tabs.forEach(function (t) { t.classList.remove('active'); });
            tab.classList.add('active');
            var which = tab.dataset.route;
            routeSwitchDisplay(which === 'safe' ? safe : fast, which);
        };
    });

    // Default: show safe route
    tabs[0].classList.add('active');
    tabs[1].classList.remove('active');
    routeSwitchDisplay(safe, 'safe');
}

function routeSwitchDisplay(route, type) {
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }

    if (type === 'safe' && route.score && route.score.safeSegments) {
        routeDrawSafeRoute(route);
    } else {
        // Fast route or fallback — single-color polyline
        var latlngs = route.coordinates.map(function (c) { return [c[1], c[0]]; });
        routeLine = L.polyline(latlngs, {
            color: type === 'safe' ? '#22c55e' : '#f59e0b', weight: 5, opacity: 0.8
        }).addTo(map);
    }
    window.currentRoutePolyline = routeLine;
    _routeDisplayed = { route: route, type: type };
    if (type === 'safe') routeSetNoSafeFlag(route);

    // Update result info
    var label = type === 'safe' ? (route.noSafeRoute ? '⚠️ Ruta menos segura' : '🚴 Ruta Segura') : '⚡ Ruta Rápida';
    var html = '<strong>' + label + '</strong>'
        + '<div style="margin-top:4px">'
        + '<strong>' + route.distKm.toFixed(1) + ' km</strong> · ' + route.durMin + ' min en bici'
        + '</div>';

    if (route.score) {
        var icon = route.noSafeRoute ? '🔴' : route.score.safePercent >= 70 ? '🟢' : route.score.safePercent >= 40 ? '🟡' : '🔴';
        html += '<div style="margin-top:4px;font-size:12px;color:#374151">'
            + icon + ' <strong>' + route.score.safePercent + '%</strong> en carril bici segregado'
            + '</div>'
            + '<div style="font-size:11px;color:#6b7280;margin-top:2px">'
            + '(' + (route.score.bikeDist / 1000).toFixed(1) + ' km en carril bici de '
            + (route.score.totalDist / 1000).toFixed(1) + ' km total'
            + (route.score.mainRoadDist ? '; ' + safeRoutingFormatDist(route.score.mainRoadDist) + ' por vías principales' : '')
            + ')</div>';
    }

    document.getElementById('route-result-info').innerHTML = html;
}

function routeShowSingleBike(route, type) {
    document.getElementById('route-comparison').style.display = 'none';
    routeSwitchDisplay(route, type);
}

function routeAddEndpointMarkers() {
    var startIcon = L.divIcon({
        html: '<div style="background:#22c55e;border:2px solid white;border-radius:50%;width:14px;height:14px;box-shadow:0 2px 4px rgba(0,0,0,0.3)"></div>',
        className: '', iconSize: [14, 14], iconAnchor: [7, 7]
    });
    var endIcon = L.divIcon({
        html: '<div style="background:#ef4444;border:2px solid white;border-radius:50%;width:14px;height:14px;box-shadow:0 2px 4px rgba(0,0,0,0.3)"></div>',
        className: '', iconSize: [14, 14], iconAnchor: [7, 7]
    });
    routeStartMarker = L.marker(routeFromCoords, { icon: startIcon }).addTo(map);
    routeEndMarker = L.marker(routeToCoords, { icon: endIcon }).addTo(map);
}

// ============================================================================
// CYCLE ROUTE SCORING
// ============================================================================

function routeLoadBikeInfra() {
    if (bikeInfraLines) return Promise.resolve(bikeInfraLines);

    return Promise.all([
        fetch('data/cycling-lanes.geojson').then(function (r) { return r.json(); }),
        fetch('data/red-de-sendas-ciclables.geojson').then(function (r) { return r.json(); }),
        fetch('data/red-de-ciclocarriles.geojson').then(function (r) { return r.json(); })
    ]).then(function (results) {
        bikeInfraLines = [];
        results.forEach(function (geojson) {
            if (!geojson || !geojson.features) return;
            geojson.features.forEach(function (f) {
                if (f.geometry && (f.geometry.type === 'LineString' || f.geometry.type === 'MultiLineString')) {
                    bikeInfraLines.push(f);
                }
            });
        });
        console.log('✓ Bike infrastructure loaded: ' + bikeInfraLines.length + ' segments');
        return bikeInfraLines;
    });
}

function routePointNearBikeInfra(lon, lat, infraLines, thresholdKm) {
    var pt = turf.point([lon, lat]);
    for (var i = 0; i < infraLines.length; i++) {
        var line = infraLines[i];
        try {
            var snapped = turf.nearestPointOnLine(line, pt);
            if (snapped.properties.dist <= thresholdKm) {
                return true;
            }
        } catch (e) {
            // skip malformed geometries
        }
    }
    return false;
}

function routeScoreCycling(coordinates) {
    // coordinates is an array of [lon, lat] from GraphHopper GeoJSON
    if (!bikeInfraLines || !coordinates || coordinates.length < 2) {
        return { safePercent: 0, safeDistance: 0, totalDistance: 0 };
    }

    var thresholdKm = 0.015; // 15 meters
    var safeDistance = 0;
    var totalDistance = 0;
    var safeSegments = [];
    var unsafeSegments = [];
    var currentSafe = [];
    var currentUnsafe = [];

    for (var i = 0; i < coordinates.length - 1; i++) {
        var from = coordinates[i];
        var to = coordinates[i + 1];
        var segDist = turf.distance(turf.point(from), turf.point(to), { units: 'kilometers' }) * 1000;
        totalDistance += segDist;

        // Check midpoint of segment against bike infra
        var midLon = (from[0] + to[0]) / 2;
        var midLat = (from[1] + to[1]) / 2;
        var isSafe = routePointNearBikeInfra(midLon, midLat, bikeInfraLines, thresholdKm);

        if (isSafe) {
            safeDistance += segDist;
            if (currentUnsafe.length > 0) {
                unsafeSegments.push(currentUnsafe);
                currentUnsafe = [];
            }
            currentSafe.push(from);
            if (i === coordinates.length - 2) currentSafe.push(to);
        } else {
            // No bike infra — assume mixed road, apply 0.3 factor (conservative)
            safeDistance += segDist * 0.3;
            if (currentSafe.length > 0) {
                safeSegments.push(currentSafe);
                currentSafe = [];
            }
            currentUnsafe.push(from);
            if (i === coordinates.length - 2) currentUnsafe.push(to);
        }
    }
    if (currentSafe.length > 0) safeSegments.push(currentSafe);
    if (currentUnsafe.length > 0) unsafeSegments.push(currentUnsafe);

    var safePercent = totalDistance > 0 ? Math.round((safeDistance / totalDistance) * 100) : 0;

    return {
        safePercent: safePercent,
        safeDistance: Math.round(safeDistance),
        totalDistance: Math.round(totalDistance),
        safeSegments: safeSegments,
        unsafeSegments: unsafeSegments
    };
}

function routeDrawBikeRoute(path) {
    var score = routeScoreCycling(path.points.coordinates);

    // Draw safe segments in green, unsafe in orange/red
    routeLine = L.layerGroup();

    if (score.safeSegments) {
        score.safeSegments.forEach(function (coords) {
            if (coords.length >= 2) {
                var latlngs = coords.map(function (c) { return [c[1], c[0]]; });
                L.polyline(latlngs, { color: '#22c55e', weight: 5, opacity: 0.85 }).addTo(routeLine);
            }
        });
    }

    if (score.unsafeSegments) {
        score.unsafeSegments.forEach(function (coords) {
            if (coords.length >= 2) {
                var latlngs = coords.map(function (c) { return [c[1], c[0]]; });
                L.polyline(latlngs, { color: '#f59e0b', weight: 5, opacity: 0.85 }).addTo(routeLine);
            }
        });
    }

    routeLine.addTo(map);
}

// ============================================================================
// SAFE ROUTING — Phase 3: Pathfinding
// ============================================================================

function safeRoutingSnapToNode(lat, lon) {
    var graph = window.safeRoutingGraph;
    if (!graph) return null;

    var nearest = null;
    var minDist = Infinity;

    graph.forEachNode(function (node) {
        var d = node.data;
        if (!d || d.mainOnly) return; // nodes only on main roads (v0.18) are never a start or end point
        var dx = d.lat - lat;
        var dy = d.lon - lon;
        var dist = dx * dx + dy * dy;
        if (dist < minDist) {
            minDist = dist;
            nearest = node;
        }
    });

    if (minDist > 0.0001) { // ~1km squared threshold
        console.warn('Snap distance: ' + (Math.sqrt(minDist) * 111).toFixed(2) + ' km');
    }

    return nearest;
}

function safeRoutingFindPath(startNodeId, endNodeId) {
    var graph = window.safeRoutingGraph;
    if (!graph) return null;

    var pathFinderFactory = (window.ngraphPath && window.ngraphPath.aStar)
        || (window.ngraph && window.ngraph.path && window.ngraph.path.aStar)
        || null;

    if (!pathFinderFactory) {
        console.warn('⚠ ngraph.path not available');
        return null;
    }

    var pathFinder = pathFinderFactory(graph, {
        // Oriented: only links from→to are followed, so one-way streets are respected.
        // Two-way edges (footways, dismounts, untagged streets, legal bike contraflow) have both links.
        oriented: true,
        heuristic: function (fromNode, toNode) {
            var a = fromNode.data, b = toNode.data;
            if (!a || !b) return 0;
            var dx = a.lat - b.lat;
            var dy = (a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180);
            return Math.sqrt(dx * dx + dy * dy) * 111;
        },
        distance: function (fromNode, toNode, link) {
            var cost = link.data.weight * link.data.distance;
            // Each dismount has a fixed price, so the router doesn't hop across roads to save a few metres
            if (link.data.type === 'dismount') cost += TRANSFER_PENALTY_M;
            return cost;
        }
    });

    var path = pathFinder.find(startNodeId, endNodeId);
    if (!path || path.length < 2) return null;
    // ngraph.path returns the path destination-first: order it start → end
    // (route.coordinates, steps and navigation all assume origin first)
    if (path[0].id !== startNodeId && path[path.length - 1].id === startNodeId) path.reverse();
    return path;
}

function safeRoutingPathToCoords(nodePath) {
    var coords = [];
    for (var i = 0; i < nodePath.length; i++) {
        var d = nodePath[i].data;
        if (d) coords.push([d.lon, d.lat]);
    }
    return coords;
}

function safeRoutingScorePath(nodePath) {
    var graph = window.safeRoutingGraph;
    if (!graph) return { safePercent: 0, bikeDist: 0, totalDist: 0, mainRoadDist: 0, noSafeRoute: false, safeSegments: [], unsafeSegments: [], mainRoadSegments: [], dismountSegments: [], transferCount: 0 };

    var bikeDist = 0;
    var totalDist = 0;
    var mainRoadDist = 0;
    var safeSegments = [];       // segregated lanes (green)
    var unsafeSegments = [];     // streets, pavements, ciclocarriles on quiet streets, dismounts (orange)
    var mainRoadSegments = [];   // busy main roads, with or without a painted lane (red)
    var runsByCls = { safe: safeSegments, unsafe: unsafeSegments, main: mainRoadSegments };
    var curCls = null, curRun = [];
    var dismountSegments = []; // [{index, from: [lon, lat], to: [lon, lat], distance}] — walk the bike

    for (var i = 0; i < nodePath.length - 1; i++) {
        var fromId = nodePath[i].id;
        var toId = nodePath[i + 1].id;
        var edgeType = 'residential';
        var edgeDist = 0;

        var link = safeRoutingLinkBetween(graph, fromId, toId);
        if (link) {
            edgeType = link.data.type;
            edgeDist = link.data.distance;
        }

        totalDist += edgeDist;

        var fromData = nodePath[i].data;
        var toData = nodePath[i + 1].data;
        var fromCoord = fromData ? [fromData.lon, fromData.lat] : null;
        var toCoord = toData ? [toData.lon, toData.lat] : null;

        // Dismount transfers are recorded, and count as NOT protected below
        if (edgeType === 'dismount') {
            dismountSegments.push({ index: i, from: fromCoord, to: toCoord, distance: Math.round(edgeDist) });
        }

        // Protected = segregated lanes only ('bike'). Painted ciclocarriles carry the street's
        // type ('residential' or 'main'), so they score like the street they lie on.
        var cls = edgeType === 'bike' ? 'safe' : (edgeType === 'main' ? 'main' : 'unsafe');
        if (cls === 'safe') bikeDist += edgeDist;
        // Main-road metres are shown to the rider, so measure them on the ground (cos(lat)),
        // not with the graph's edge distance
        if (cls === 'main' && fromCoord && toCoord) {
            mainRoadDist += Math.hypot((toCoord[1] - fromCoord[1]) * 111320,
                (toCoord[0] - fromCoord[0]) * 111320 * Math.cos(fromCoord[1] * Math.PI / 180));
        }
        if (cls !== curCls && curRun.length > 0) {
            if (fromCoord) curRun.push(fromCoord); // runs join up on the map
            runsByCls[curCls].push(curRun);
            curRun = [];
        }
        curCls = cls;
        if (fromCoord) curRun.push(fromCoord);
        if (i === nodePath.length - 2 && toCoord) curRun.push(toCoord);
    }
    if (curRun.length > 1) runsByCls[curCls].push(curRun);

    return {
        safePercent: totalDist > 0 ? Math.round((bikeDist / totalDist) * 100) : 0,
        bikeDist: Math.round(bikeDist),
        totalDist: Math.round(totalDist),
        mainRoadDist: Math.round(mainRoadDist),
        noSafeRoute: mainRoadDist > 0,
        safeSegments: safeSegments,
        unsafeSegments: unsafeSegments,
        mainRoadSegments: mainRoadSegments,
        dismountSegments: dismountSegments,
        transferCount: dismountSegments.length
    };
}

function safeRoutingCalcDistance(coords) {
    var total = 0;
    for (var i = 0; i < coords.length - 1; i++) {
        var dx = coords[i + 1][0] - coords[i][0];
        var dy = coords[i + 1][1] - coords[i][1];
        total += Math.sqrt(dx * dx + dy * dy) * 111.32;
    }
    return total;
}

function calculateRouteDistance(coordinates) {
    var total = 0;
    for (var i = 0; i < coordinates.length - 1; i++) {
        total += turf.distance(coordinates[i], coordinates[i + 1], { units: 'kilometers' });
    }
    return total;
}

function estimateRouteDuration(coordinates) {
    return Math.round((calculateRouteDistance(coordinates) / 15) * 60);
}

// Check (v0.19): ground metres of a path that are ridden (not walked) on a segment of a way closed
// to bikes. Banned ways are never in the graph, so this only finds something if a link from another
// layer sits on exactly the same segment. Footway and dismount links are walking, so they don't count.
function safeRoutingBannedMetres(nodePath) {
    var banned = window.safeRoutingBannedSegments;
    if (!banned || !nodePath) return 0;
    var m = 0;
    for (var i = 0; i < nodePath.length - 1; i++) {
        var a = nodePath[i], b = nodePath[i + 1];
        if (!banned.has(a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id)) continue;
        var link = safeRoutingLinkBetween(window.safeRoutingGraph, a.id, b.id);
        if (link && (link.data.type === 'pedestrian' || link.data.type === 'dismount')) continue;
        m += Math.hypot((b.data.lat - a.data.lat) * 111320,
            (b.data.lon - a.data.lon) * 111320 * Math.cos(a.data.lat * Math.PI / 180));
    }
    return Math.round(m);
}

function calculateSafeRoute(fromLat, fromLon, toLat, toLon) {
    console.log('Calculating safe route...');

    var startNode = safeRoutingSnapToNode(fromLat, fromLon);
    var endNode = safeRoutingSnapToNode(toLat, toLon);

    if (!startNode || !endNode) {
        console.error('Could not snap points to routing network');
        return null;
    }

    console.log('Snapped: node ' + startNode.id + ' → node ' + endNode.id);

    var nodePath = safeRoutingFindPath(startNode.id, endNode.id);
    if (!nodePath) {
        console.error('No safe route found');
        return null;
    }

    console.log('✓ Path found: ' + nodePath.length + ' nodes');

    var coords = safeRoutingPathToCoords(nodePath);
    var score = safeRoutingScorePath(nodePath);
    var steps = safeRoutingBuildSteps(nodePath, coords);
    var distKm = calculateRouteDistance(coords);
    var durMin = Math.round((distKm / 15) * 60);
    var bannedDist = safeRoutingBannedMetres(nodePath);
    if (bannedDist > 0) console.error('✗ Route uses ' + bannedDist + ' m of road closed to bikes (should be 0) — see safeRoutingBannedMetres()');

    console.log('✓ Route: ' + distKm.toFixed(1) + ' km, ' + score.safePercent + '% safe'
        + (score.transferCount ? ', ' + score.transferCount + ' dismount(s)' : '')
        + (score.noSafeRoute ? ' — NO SAFE ROUTE: ' + score.mainRoadDist + ' m on busy main roads' : ''));

    return {
        noSafeRoute: score.noSafeRoute,     // the best route still needs a busy main road
        mainRoadDist: score.mainRoadDist,
        bannedDist: bannedDist,             // ground metres on ways closed to bikes; always 0 unless something is wrong
        coordinates: coords,
        nodePath: nodePath,
        score: score,
        safety: score,
        distKm: distKm,
        durMin: durMin,
        distance: distKm,
        duration: durMin,
        transferCount: score.transferCount,
        dismountSegments: score.dismountSegments,
        steps: steps
    };
}

// ---------- Turn-by-turn steps for the safe route ----------
// Same shape as GraphHopper steps: [{ text, distance, startIdx, endIdx, sign, streetName }]
// (plus `type`). Consecutive edges with the same name (or the same type when unnamed)
// form one step; a dismount edge is always its own step. Then:
//  - unnamed footway/path edges borrow the nearest named street within 15 m (pavements)
//  - dismounts under 5 m are dropped (distance added to the step before)
//  - other steps under 15 m are merged into the step that follows (keeping their turn)

var STEP_PAVEMENT_NAME_M = 15;   // pavement borrows a street name within this distance
var STEP_MIN_M = 15;             // shorter (non-dismount) steps are merged
var STEP_MIN_DISMOUNT_M = 5;     // shorter dismounts are not shown

// The link used to travel fromId → toId: the from→to link when there is one (the graph is
// oriented, and the two directions of a segment can carry different data, e.g. a one-way
// street one way and a footway or contraflow link the other), else the reverse link.
function safeRoutingLinkBetween(graph, fromId, toId) {
    var exact = null, reverse = null;
    graph.forEachLinkedNode(fromId, function (linkedNode, link) {
        if (link.fromId === fromId && link.toId === toId) exact = link;
        else if (link.fromId === toId && link.toId === fromId) reverse = link;
    });
    return exact || reverse;
}

function safeRoutingFormatDist(m) {
    if (m >= 1000) return (Math.round(m / 100) / 10).toString().replace('.', ',') + ' km';
    return Math.max(10, navRoundDist(m)) + ' m';
}

// Bearing over the first / last ~10 m of a step (single 1 m grid segments are too noisy)
function safeRoutingStepBearing(coords, step, atEnd) {
    var i, a, b;
    if (atEnd) {
        b = coords[step.endIdx];
        for (i = step.endIdx - 1; i > step.startIdx && navDist(coords[i], b) < 10; i--) { }
        a = coords[i];
    } else {
        a = coords[step.startIdx];
        for (i = step.startIdx + 1; i < step.endIdx && navDist(a, coords[i]) < 10; i++) { }
        b = coords[i];
    }
    return navBearing(a, b);
}

// Lazy spatial index (50 m grid, local metres) of named street segments, used to name pavements.
// Streets = data/network/streets.geojson plus named road features of the bike-infra data
// (the OSM export has no primary/secondary roads).
var _safeRoutingNameIndex = null;
var SR_M_LAT = 111320, SR_M_LON = 111320 * Math.cos(43.53 * Math.PI / 180), SR_NAME_CELL = 50;

function safeRoutingNameIndex() {
    if (_safeRoutingNameIndex) return _safeRoutingNameIndex;
    var grid = {};
    var feats = ((window.residentialStreets && window.residentialStreets.features) || []).concat(
        ((window.bikeInfrastructure && window.bikeInfrastructure.features) || []).filter(function (f) {
            var hw = f.properties && f.properties.highway;
            return hw && !/^(cycleway|footway|path|pedestrian|steps)$/.test(hw);
        }));
    feats.forEach(function (f) {
        var name = f.properties && f.properties.name;
        if (!name || !f.geometry) return;
        var lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates]
            : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
        lines.forEach(function (cs) {
            for (var i = 0; i < cs.length - 1; i++) {
                var ax = cs[i][0] * SR_M_LON, ay = cs[i][1] * SR_M_LAT;
                var bx = cs[i + 1][0] * SR_M_LON, by = cs[i + 1][1] * SR_M_LAT;
                var seg = { ax: ax, ay: ay, bx: bx, by: by, name: name };
                // register in every cell the segment's bbox touches
                for (var cx = Math.floor(Math.min(ax, bx) / SR_NAME_CELL); cx <= Math.floor(Math.max(ax, bx) / SR_NAME_CELL); cx++) {
                    for (var cy = Math.floor(Math.min(ay, by) / SR_NAME_CELL); cy <= Math.floor(Math.max(ay, by) / SR_NAME_CELL); cy++) {
                        (grid[cx + ':' + cy] || (grid[cx + ':' + cy] = [])).push(seg);
                    }
                }
            }
        });
    });
    _safeRoutingNameIndex = grid;
    return grid;
}

// Name of the nearest named street within STEP_PAVEMENT_NAME_M of a [lon, lat] point, or null
function safeRoutingNearestStreetName(pt) {
    var grid = safeRoutingNameIndex();
    var px = pt[0] * SR_M_LON, py = pt[1] * SR_M_LAT;
    var cx = Math.floor(px / SR_NAME_CELL), cy = Math.floor(py / SR_NAME_CELL);
    var best = null, bestD = STEP_PAVEMENT_NAME_M;
    for (var dx = -1; dx <= 1; dx++) {
        for (var dy = -1; dy <= 1; dy++) {
            var cell = grid[(cx + dx) + ':' + (cy + dy)];
            if (!cell) continue;
            for (var k = 0; k < cell.length; k++) {
                var s = cell[k], ex = s.bx - s.ax, ey = s.by - s.ay, len2 = ex * ex + ey * ey;
                var t = len2 > 0 ? Math.max(0, Math.min(1, ((px - s.ax) * ex + (py - s.ay) * ey) / len2)) : 0;
                var d = Math.hypot(s.ax + t * ex - px, s.ay + t * ey - py);
                if (d <= bestD) { bestD = d; best = s.name; }
            }
        }
    }
    return best;
}

function safeRoutingStepLabel(step) {
    if (step.streetName) return step.streetName;
    if (step.type === 'bike') return 'el carril bici';
    if (step.type === 'pedestrian') return step.highway === 'cycleway' ? 'el carril bici' : 'el camino peatonal';
    return 'la calle';
}

function safeRoutingTurnSign(angle) {
    if (Math.abs(angle) <= NAV_TURN_DEG) return 0;
    if (Math.abs(angle) > 150) return -98;
    return angle > 0 ? 2 : -2;
}

function safeRoutingBuildSteps(nodePath, coords) {
    var graph = window.safeRoutingGraph;
    if (!graph || !nodePath || nodePath.length < 2 || coords.length !== nodePath.length) return [];

    // 1. Group edges (pavements borrow the nearest street name first)
    var steps = [], cur = null;
    for (var i = 0; i < nodePath.length - 1; i++) {
        var link = safeRoutingLinkBetween(graph, nodePath[i].id, nodePath[i + 1].id);
        var d = link ? link.data : { type: 'residential', distance: 0, name: null, highway: null };
        var name = d.name || null;
        if (!name && d.type === 'pedestrian' && (d.highway === 'footway' || d.highway === 'path')) {
            var a = coords[i], b = coords[i + 1];
            name = safeRoutingNearestStreetName([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        }
        var key = d.type === 'dismount' ? null : (name ? 'n:' + name : 't:' + d.type + ':' + (d.type === 'pedestrian' && d.highway === 'cycleway' ? 'cw' : ''));
        if (cur && key !== null && cur.key === key) {
            cur.endIdx = i + 1;
            cur.distance += d.distance;
        } else {
            cur = { key: key, type: d.type, highway: d.highway || null, streetName: name,
                    startIdx: i, endIdx: i + 1, distance: d.distance };
            steps.push(cur);
        }
    }

    // 2. Turn direction of each raw step vs the step before it
    steps.forEach(function (st, k) {
        st.sign = (k > 0 && st.type !== 'dismount')
            ? safeRoutingTurnSign(navAngleDiff(safeRoutingStepBearing(coords, st, false) - safeRoutingStepBearing(coords, steps[k - 1], true)))
            : 0;
    });

    // 3. Drop short dismounts: distance goes to the step before (or after, at the start)
    for (i = 0; i < steps.length; i++) {
        var st = steps[i];
        if (st.type !== 'dismount' || st.distance >= STEP_MIN_DISMOUNT_M) continue;
        var host = steps[i - 1] || steps[i + 1];
        if (!host) continue;
        if (host === steps[i - 1]) host.endIdx = st.endIdx; else host.startIdx = st.startIdx;
        host.distance += st.distance;
        steps.splice(i, 1);
        i--;
    }

    // 4. Merge consecutive same-key steps (can appear after step 3 / 5)
    function joinSameKey() {
        for (var j = 1; j < steps.length; j++) {
            var p = steps[j - 1], s = steps[j];
            if (p.key !== null && p.key === s.key) {
                p.endIdx = s.endIdx; p.distance += s.distance;
                steps.splice(j, 1); j--;
            }
        }
    }
    joinSameKey();

    // 5. Merge short non-dismount steps into the following step (keep their turn);
    //    if the next one is a dismount or there is none, into the previous non-dismount step
    var changed = true;
    while (changed) {
        changed = false;
        for (i = 0; i < steps.length; i++) {
            var sh = steps[i];
            if (sh.type === 'dismount' || sh.distance >= STEP_MIN_M || steps.length < 2) continue;
            var next = steps[i + 1], prev = steps[i - 1];
            if (next && next.type !== 'dismount') {
                next.startIdx = sh.startIdx;
                next.distance += sh.distance;
                if (sh.sign !== 0) next.sign = sh.sign;
            } else if (prev && prev.type !== 'dismount') {
                prev.endIdx = sh.endIdx;
                prev.distance += sh.distance;
            } else continue; // isolated between dismounts: keep it
            steps.splice(i, 1);
            joinSameKey();
            changed = true;
            break;
        }
    }

    // 6. Text
    steps.forEach(function (st, k) {
        var next = steps[k + 1];
        if (st.type === 'dismount') {
            var target = !next ? 'tu destino' : next.type === 'bike' ? 'el carril'
                : next.type === 'pedestrian' ? (next.highway === 'cycleway' ? 'el carril' : 'el camino peatonal') : 'la calle';
            st.sign = 0;
            st.text = 'Empuja la bici unos ' + Math.max(1, Math.round(st.distance)) + ' m hasta ' + target;
        } else {
            var label = safeRoutingStepLabel(st), dist = safeRoutingFormatDist(st.distance);
            if (k === 0) st.sign = 0;
            if (st.sign === 0) st.text = 'Sigue por ' + label + ', ' + dist;
            else if (st.sign === -98) st.text = 'Da la vuelta y sigue por ' + label + ', ' + dist;
            else st.text = 'Gira a la ' + (st.sign > 0 ? 'derecha' : 'izquierda') + ' en ' + label + ', sigue ' + dist;
        }
        st.distance = Math.round(st.distance);
        delete st.key;
        delete st.highway;
    });

    var last = coords.length - 1;
    steps.push({ text: 'Llegada a tu destino', distance: 0, startIdx: last, endIdx: last, sign: 4, streetName: null, type: 'finish' });
    return steps;
}

function routeDrawSafeRoute(result) {
    routeLine = L.layerGroup();

    if (result.score.safeSegments) {
        result.score.safeSegments.forEach(function (coords) {
            if (coords.length >= 2) {
                var latlngs = coords.map(function (c) { return [c[1], c[0]]; });
                L.polyline(latlngs, { color: '#22c55e', weight: 5, opacity: 0.85 }).addTo(routeLine);
            }
        });
    }

    if (result.score.unsafeSegments) {
        result.score.unsafeSegments.forEach(function (coords) {
            if (coords.length >= 2) {
                var latlngs = coords.map(function (c) { return [c[1], c[0]]; });
                L.polyline(latlngs, { color: '#f59e0b', weight: 5, opacity: 0.85 }).addTo(routeLine);
            }
        });
    }

    if (result.score.mainRoadSegments) {
        result.score.mainRoadSegments.forEach(function (coords) {
            if (coords.length >= 2) {
                var latlngs = coords.map(function (c) { return [c[1], c[0]]; });
                L.polyline(latlngs, { color: '#dc2626', weight: 6, opacity: 0.9 }).addTo(routeLine);
            }
        });
    }

    routeLine.addTo(map);
}

function routeClearFromMap() {
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
    window.currentRoutePolyline = null;
    _routeDisplayed = null;
    if (routeStartMarker) { map.removeLayer(routeStartMarker); routeStartMarker = null; }
    if (routeEndMarker) { map.removeLayer(routeEndMarker); routeEndMarker = null; }
    routeSetNoSafeFlag(null);
    document.getElementById('route-result').style.display = 'none';
}

function routeClearAll() {
    routeClearFromMap();
    routeFromCoords = null;
    routeToCoords = null;
    _routeBothResults = null;
    document.getElementById('route-from-input').value = '';
    document.getElementById('route-to-input').value = '';
    routeFromNote(null);
    document.getElementById('route-comparison').style.display = 'none';
}

function routeDirectionsTo(lat, lng, name) {
    routeTogglePanel(true);
    document.getElementById('route-to-input').value = name;
    routeToCoords = [lat, lng];

    // Pre-fill from with geolocation
    var fromInput = document.getElementById('route-from-input');
    if (!routeFromCoords) {
        fromInput.value = 'Localizando...';
        routeGetUserLocation(function (uLat, uLng) {
            routeFromCoords = [uLat, uLng];
            fromInput.value = 'Mi ubicación';
        });
    }
}

// Initialize routing panel
(function () {
    // Toggle button
    document.getElementById('route-toggle-btn').addEventListener('click', function (e) {
        e.stopPropagation();
        routeTogglePanel();
    });

    // Close button
    document.getElementById('route-panel-close').addEventListener('click', function () {
        routeTogglePanel(false);
    });

    // From: location button
    document.getElementById('route-from-locate').addEventListener('click', function () {
        var fromInput = document.getElementById('route-from-input');
        fromInput.value = 'Localizando...';
        routeGetUserLocation(function (lat, lng) {
            routeFromCoords = [lat, lng];
            fromInput.value = 'Mi ubicación';
        });
    });

    // From: autocomplete
    routeSetupDropdown('route-from-input', 'route-from-dropdown', function (lat, lng, name) {
        routeFromCoords = [lat, lng];
        routeFromNote(null);
        document.getElementById('route-from-input').value = name;
    });

    // To: autocomplete
    routeSetupDropdown('route-to-input', 'route-to-dropdown', function (lat, lng, name) {
        routeToCoords = [lat, lng];
        document.getElementById('route-to-input').value = name;
    });

    // Mode buttons
    var modeBtns = document.querySelectorAll('.route-mode-btn');
    modeBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
            modeBtns.forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            routeMode = btn.dataset.mode;
            if (routeMode === 'bike') routeLoadBikeInfra();
        });
    });

    // Calculate button
    document.getElementById('route-calculate-btn').addEventListener('click', function () {
        if (routeMode === 'bike' && !bikeInfraLines) {
            routeLoadBikeInfra().then(routeCalculate);
        } else {
            routeCalculate();
        }
    });

    // Clear button
    document.getElementById('route-clear-btn').addEventListener('click', routeClearAll);

    document.getElementById('route-info-btn').addEventListener('click', function () {
        alert('ℹ️ Sobre las opciones de ruta\n\n'
            + '🚴 Ruta Segura: prioriza carriles bici segregados y sendas ciclables, y evita las vías principales con mucho tráfico. '
            + 'Los ciclocarriles pintados cuentan como la calle por la que van, no como infraestructura protegida. '
            + 'Puede ser más larga pero te mantiene en infraestructura protegida.\n\n'
            + '⚠️ Si no hay forma de evitar una vía principal, se avisa "No hay ruta segura" y la ruta se muestra como "Ruta menos segura".\n\n'
            + '⚡ Ruta Rápida: el camino más directo. '
            + 'Usa infraestructura ciclista cuando está disponible, pero toma el camino más rápido cuando no.\n\n'
            + 'Elige según tu preferencia: seguridad o velocidad.');
    });

    // Enter key in inputs triggers calculate
    document.getElementById('route-from-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); routeCalculate(); }
    });
    document.getElementById('route-to-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); routeCalculate(); }
    });

    console.log('✓ Routing loaded (walk + bike)');
})();

// ============================================================================
// LIVE NAVIGATION (follows any calculated route: safe, fastest or walk)
// Does not change routing/scoring — only consumes route.coordinates ([lon, lat]).
// ============================================================================

var NAV_OFF_ROUTE_M = 40;          // distance from route considered "off-route"
var NAV_OFF_ROUTE_MS = 5000;       // must stay off-route this long before recalculating
var NAV_RECALC_COOLDOWN_MS = 20000;
var NAV_ARRIVAL_M = 25;
var NAV_GPS_WAIT_MS = 15000;
var NAV_TURN_DEG = 30;
var NAV_TURN_GROUP_M = 20;
var NAV_DEFAULT_KMH = 15;
// GPS filter (display / follow / progress / bearing only — routing is unaffected)
var NAV_MAX_ACCURACY_M = 30;       // fixes less accurate than this are ignored
var NAV_MAX_JUMP_MS = 25;          // implied speed above this (90 km/h) = impossible jump
var NAV_JUMP_ACCEPT_AFTER = 3;     // ...unless this many jumps in a row agree (the old fix was the bad one)
var NAV_SMOOTH_ALPHA = 0.4;        // exponential smoothing of lat/lon
var NAV_STOPPED_KMH = 1;           // GPS speed below this for NAV_STOPPED_MS = stopped → freeze at an anchor
var NAV_STOPPED_MS = 2000;
var NAV_MOVING_KMH = 2;            // GPS speed above this unfreezes
var NAV_UNFREEZE_MIN_M = 15;       // ...or smoothed position further than max(this, k × accuracy) from the anchor
var NAV_UNFREEZE_ACC_MULT = 3;
var NAV_DISPLAY_SNAP_M = 15;       // marker drawn on the route when this close to it
// Weak-signal start: until the first fix is accepted, fixes up to NAV_START_MAX_ACCURACY_M are
// remembered; if nothing within NAV_MAX_ACCURACY_M arrives in NAV_START_WAIT_MS, navigation
// starts from the most accurate one seen. After that the normal 30 m gate applies.
var NAV_START_MAX_ACCURACY_M = 100;
var NAV_START_WAIT_MS = 8000;

window.navigationState = { active: false, routeType: null, destination: null };
var _nav = null;           // internal state while navigating
var _navStarting = false;  // guards double-press during async permission check
var _navRestoreTimer = null;

// ---------- geometry helpers ([lon, lat] points) ----------

function navDist(a, b) {
    var R = 6371000, toRad = Math.PI / 180;
    var dLat = (b[1] - a[1]) * toRad, dLon = (b[0] - a[0]) * toRad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2)
        + Math.cos(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function navBearing(a, b) {
    var toRad = Math.PI / 180;
    var lat1 = a[1] * toRad, lat2 = b[1] * toRad, dLon = (b[0] - a[0]) * toRad;
    var y = Math.sin(dLon) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// Normalise an angle difference to (-180, 180]
function navAngleDiff(d) {
    d = ((d + 180) % 360 + 360) % 360 - 180;
    return d === -180 ? 180 : d;
}

// Clean coordinates, build cumulative distances and detect turns once per route.
// Route steps (GraphHopper or safe route) are placed by distance along the route.
function navPrepareRoute(route) {
    var pts = [], cum = [], origAlong = [];
    (route.coordinates || []).forEach(function (c) {
        if (!pts.length) { pts.push(c); cum.push(0); }
        else if (navDist(pts[pts.length - 1], c) > 2) {
            cum.push(cum[cum.length - 1] + navDist(pts[pts.length - 1], c));
            pts.push(c);
        }
        origAlong.push(cum[cum.length - 1]); // dropped points sit < 2 m from the last kept one
    });
    var steps = [];
    (route.steps || []).forEach(function (st) {
        if (!st || !st.text || !origAlong.length) return;
        var idx = Math.max(0, Math.min(origAlong.length - 1, st.startIdx | 0));
        steps.push({ text: st.text, along: origAlong[idx], sign: st.sign });
    });
    return { pts: pts, cum: cum, total: cum[cum.length - 1] || 0, turns: navDetectTurns(pts, cum), steps: steps };
}

// A turn = net bearing change > 30° at a vertex. Vertices whose changes lie within
// ~20 m of each other are grouped so one real turn yields one instruction.
function navDetectTurns(pts, cum) {
    var n = pts.length, turns = [];
    if (n < 3) return turns;
    var bearings = [];
    for (var i = 0; i < n - 1; i++) bearings.push(navBearing(pts[i], pts[i + 1]));
    var delta = function (v) { return navAngleDiff(bearings[v] - bearings[v - 1]); };

    var v = 1;
    while (v <= n - 2) {
        if (Math.abs(delta(v)) < 8) { v++; continue; }
        var start = v, last = v, j = v + 1;
        while (j <= n - 2 && cum[j] - cum[last] < NAV_TURN_GROUP_M && cum[j] - cum[start] < 2 * NAV_TURN_GROUP_M) {
            if (Math.abs(delta(j)) >= 8) last = j;
            j++;
        }
        var net = navAngleDiff(bearings[last] - bearings[start - 1]);
        if (Math.abs(net) > NAV_TURN_DEG) {
            turns.push({ along: (cum[start] + cum[last]) / 2, angle: net });
        }
        v = last + 1;
    }
    return turns;
}

// Snap a position to the nearest point on the route's segments (local planar approx.)
function navSnap(geo, lat, lon) {
    var k = Math.PI / 180 * 6371000, cosLat = Math.cos(lat * Math.PI / 180);
    var best = null;
    for (var i = 0; i < geo.pts.length - 1; i++) {
        var ax = (geo.pts[i][0] - lon) * cosLat * k, ay = (geo.pts[i][1] - lat) * k;
        var bx = (geo.pts[i + 1][0] - lon) * cosLat * k, by = (geo.pts[i + 1][1] - lat) * k;
        var dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        var t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        var px = ax + t * dx, py = ay + t * dy;
        var d = Math.sqrt(px * px + py * py);
        if (!best || d < best.dist) best = { idx: i, t: t, dist: d };
    }
    if (!best) return null;
    var a = geo.pts[best.idx], b = geo.pts[best.idx + 1];
    best.point = [a[0] + best.t * (b[0] - a[0]), a[1] + best.t * (b[1] - a[1])];
    best.along = geo.cum[best.idx] + best.t * (geo.cum[best.idx + 1] - geo.cum[best.idx]);
    return best;
}

// Point on the route at a given distance along it
function navPointAt(geo, along) {
    if (along <= 0) return geo.pts[0];
    for (var i = 0; i < geo.pts.length - 1; i++) {
        if (geo.cum[i + 1] >= along) {
            var seg = geo.cum[i + 1] - geo.cum[i];
            var t = seg > 0 ? (along - geo.cum[i]) / seg : 0;
            var a = geo.pts[i], b = geo.pts[i + 1];
            return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        }
    }
    return geo.pts[geo.pts.length - 1];
}

function navRoundDist(m) {
    return m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50;
}

function navInstruction(geo, along) {
    for (var i = 0; i < geo.turns.length; i++) {
        var turn = geo.turns[i];
        if (turn.along < along - 3) continue;
        var a = turn.angle, verb;
        if (Math.abs(a) > 150) verb = 'Da la vuelta';
        else if (a > 0) verb = 'Gira a la derecha';
        else verb = 'Gira a la izquierda';
        var d = navRoundDist(Math.max(0, turn.along - along));
        return d <= 0 ? verb + ' ahora' : verb + ' en ' + d + ' m';
    }
    return 'Llegando a tu destino';
}

// Next instruction for the card: { dist: 'En 150 m' | 'Ahora' | null, text }.
// Uses route steps when present; otherwise the bearing-based turn detection.
function navNextInstruction(geo, along) {
    if (!geo.steps || !geo.steps.length) return { dist: null, text: navInstruction(geo, along) };
    for (var i = 0; i < geo.steps.length; i++) {
        var st = geo.steps[i];
        if (st.along < along - 3) continue; // already passed
        var d = navRoundDist(Math.max(0, st.along - along));
        return { dist: d <= 0 ? 'Ahora' : 'En ' + d + ' m', text: st.text };
    }
    return { dist: null, text: 'Llegando a tu destino' };
}

// Average speed (km/h) over the last ~30 s of fixes, or null
function navMeasuredSpeed() {
    var h = _nav.history;
    if (h.length < 2) return null;
    var span = (h[h.length - 1].t - h[0].t) / 1000;
    if (span < 5) return null;
    var d = 0;
    for (var i = 1; i < h.length; i++) d += navDist(h[i - 1].p, h[i].p);
    return (d / span) * 3.6;
}

// ---------- UI ----------

// GPS accuracy readout (display only — never used by the filter or routing).
// Shows the raw accuracy the device reports for the most recent position, in every
// .gps-acc element (navigation bar + route planner). Colour: ≤30 m green, ≤50 m orange,
// above red. Shown rounded up, so a reading the 30 m gate rejects never shows as "30 m".
var _gpsLastAccuracy = null;
function gpsAccuracyShow(acc) {
    if (typeof acc !== 'number' || !isFinite(acc)) return;
    _gpsLastAccuracy = acc;
    var cls = acc <= 30 ? 'acc-good' : (acc <= 50 ? 'acc-mid' : 'acc-bad');
    var text = 'Precisión ' + Math.ceil(acc) + ' m';
    var els = document.querySelectorAll('.gps-acc');
    for (var i = 0; i < els.length; i++) {
        els[i].textContent = text;
        els[i].classList.remove('acc-good', 'acc-mid', 'acc-bad');
        els[i].classList.add(cls);
        els[i].style.display = '';
    }
}
window.gpsAccuracyShow = gpsAccuracyShow;

function navSetStatus(text, warn) {
    var el = document.getElementById('nav-status');
    el.textContent = text;
    el.classList.toggle('warn', !!warn);
}

function navSetInstruction(text, dist) {
    document.getElementById('nav-instruction').textContent = text;
    var el = document.getElementById('nav-step-dist');
    el.textContent = dist || '';
    el.style.display = dist ? 'block' : 'none';
    var card = document.getElementById('nav-card');
    card.classList.toggle('has-step-dist', !!dist);
    // Yellow accent (mobile strip) for instructions that need a manoeuvre
    card.classList.toggle('turn', /izquierda|derecha|vuelta|rotonda|Empuja|Gira|Gire/i.test(text));
}

// Navigation card on/off. While it is shown the route planner, search bar and header
// are hidden (body.navigating); turning it off brings the planner back.
function navShowCard(show) {
    document.body.classList.toggle('navigating', !!show);
    document.getElementById('nav-card').style.display = show ? 'block' : 'none';
    if (show) {
        routeTogglePanel(false);
        if (typeof tapSheetClose === 'function') tapSheetClose();
    } else {
        routeTogglePanel(true);
    }
}

function navDrawRoute(route, type) {
    if (type === 'foot') {
        if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
        var latlngs = route.coordinates.map(function (c) { return [c[1], c[0]]; });
        routeLine = L.polyline(latlngs, { color: '#3b82f6', weight: 5, opacity: 0.8 }).addTo(map);
        window.currentRoutePolyline = routeLine;
        _routeDisplayed = { route: route, type: 'foot' };
    } else {
        routeSwitchDisplay(route, type); // updates routeLine + currentRoutePolyline
    }
    if (_nav && _nav.doneLine) _nav.doneLine.bringToFront();
}

// ---------- wake lock ----------

function navRequestWakeLock() {
    if (!_nav || !('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function (lock) {
        if (!_nav || !_nav.active) { lock.release().catch(function () {}); return; }
        _nav.wakeLock = lock;
    }).catch(function () { /* unsupported / denied: ignore */ });
}

document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && _nav && _nav.active) navRequestWakeLock();
});

// ---------- core loop ----------

// GPS filter: reject inaccurate fixes and impossible jumps, smooth lat/lon,
// freeze while stopped. Returns the filtered [lon, lat], or null if rejected.
// maxAcc overrides the accuracy gate (only used for the weak-signal start fix).
function navFilterFix(pos, now, maxAcc) {
    var c = pos.coords, f = _nav.filter;
    var raw = [c.longitude, c.latitude];

    if (typeof c.accuracy === 'number' && c.accuracy > (maxAcc || NAV_MAX_ACCURACY_M)) {
        f.rejAccuracy++; f.totalRejected++;
        return null; // keep the last good fix
    }
    if (f.lastRaw) {
        var dt = Math.max(0.5, (now - f.lastRaw.t) / 1000);
        if (navDist(f.lastRaw.p, raw) / dt > NAV_MAX_JUMP_MS) {
            f.jumpStreak++;
            if (f.jumpStreak < NAV_JUMP_ACCEPT_AFTER) {
                f.rejJump++; f.totalRejected++;
                return null;
            }
            f.smoothed = null; // several jumps in a row agree: restart from here
        }
    }
    f.jumpStreak = 0;
    f.lastRaw = { p: raw, t: now };

    // Smoothed position is always updated; while frozen the OUTPUT stays at the anchor
    if (!f.smoothed) {
        f.smoothed = raw.slice();
        f.anchor = raw.slice(); // first fix (navigation start or filter restart): freeze immediately
        f.stoppedSince = null;
    } else {
        f.smoothed = [f.smoothed[0] + NAV_SMOOTH_ALPHA * (raw[0] - f.smoothed[0]),
                      f.smoothed[1] + NAV_SMOOTH_ALPHA * (raw[1] - f.smoothed[1])];
    }

    // Device-reported speed (Doppler) only; null when the phone doesn't report it
    var kmh = (typeof c.speed === 'number' && isFinite(c.speed)) ? c.speed * 3.6 : null;
    var acc = (typeof c.accuracy === 'number' && isFinite(c.accuracy)) ? c.accuracy : 0;

    if (f.anchor) {
        // Unfreeze on real movement: far from the anchor, or GPS speed clearly above walking-the-bike pace
        var away = navDist(f.anchor, f.smoothed) > Math.max(NAV_UNFREEZE_MIN_M, NAV_UNFREEZE_ACC_MULT * acc);
        if (away || (kmh !== null && kmh > NAV_MOVING_KMH)) { f.anchor = null; f.stoppedSince = null; }
    } else if (kmh !== null && kmh < NAV_STOPPED_KMH) {
        // Speed unknown never freezes (only the anchor/distance rule applies)
        if (!f.stoppedSince) f.stoppedSince = now;
        if (now - f.stoppedSince >= NAV_STOPPED_MS) f.anchor = f.smoothed.slice();
    } else {
        f.stoppedSince = null;
    }
    f.frozen = !!f.anchor;
    return (f.anchor || f.smoothed).slice();
}

function navLogRejected(now, force) {
    var f = _nav.filter;
    if (!force && now - f.logAt < 60000) return;
    if (f.rejAccuracy || f.rejJump) {
        console.log('GPS: ' + (f.rejAccuracy + f.rejJump) + ' fixes ignored in the last '
            + Math.round((now - f.logAt) / 1000) + ' s (accuracy > ' + NAV_MAX_ACCURACY_M + ' m: ' + f.rejAccuracy
            + ', jump > ' + Math.round(NAV_MAX_JUMP_MS * 3.6) + ' km/h: ' + f.rejJump + ')');
    }
    f.rejAccuracy = 0; f.rejJump = 0; f.logAt = now;
}

function navOnPosition(pos) {
    if (!_nav || !_nav.active) return;
    var now = Date.now();
    if (pos && pos.coords) gpsAccuracyShow(pos.coords.accuracy); // raw, before filtering (rejected fixes too)
    var acc = (pos && pos.coords && typeof pos.coords.accuracy === 'number' && isFinite(pos.coords.accuracy))
        ? pos.coords.accuracy : null;

    if (!_nav.lastFix && acc !== null && acc > NAV_MAX_ACCURACY_M) {
        // No fix accepted yet and this one is too weak for the normal gate
        var f = _nav.filter;
        if (acc <= NAV_START_MAX_ACCURACY_M && (!f.startBest || acc < f.startBest.coords.accuracy)) {
            var c = pos.coords; // copy: the device may reuse the object
            f.startBest = { coords: { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy,
                                      speed: c.speed, heading: c.heading } };
        }
        if (f.startBest && now - _nav.startedAt >= NAV_START_WAIT_MS) { navStartWeak(now); return; }
        f.rejAccuracy++; f.totalRejected++; // still waiting (shown as "Señal GPS débil…")
        return;
    }

    if (_nav.weakStart && acc !== null) {
        if (acc <= NAV_MAX_ACCURACY_M) {
            // First good fix after a weak start: drop the weak position instead of smoothing
            // towards it or treating the correction as an impossible jump
            _nav.weakStart = false;
            var fl = _nav.filter;
            fl.lastRaw = null; fl.smoothed = null; fl.anchor = null; fl.stoppedSince = null; fl.jumpStreak = 0;
            console.log('GPS: first fix ≤ ' + NAV_MAX_ACCURACY_M + ' m after a weak start (accuracy '
                + Math.ceil(acc) + ' m, ' + ((now - _nav.startedAt) / 1000).toFixed(1) + ' s after start)');
        } else {
            _nav.weakAcc = acc; // shown in the status; the 30 m gate below still rejects it
        }
    }

    var p = navFilterFix(pos, now); // filtered position: progress, off-route, bearing
    if (!p) return;
    navUseFix(pos, p, now);
}

// Start navigation from the most accurate fix seen (≤ NAV_START_MAX_ACCURACY_M) when no fix within
// NAV_MAX_ACCURACY_M has arrived after NAV_START_WAIT_MS. Called from navOnPosition and navTick.
function navStartWeak(now) {
    var best = _nav.filter.startBest;
    var p = navFilterFix(best, now, NAV_START_MAX_ACCURACY_M);
    if (!p) return;
    _nav.filter.startBest = null;
    _nav.weakStart = true;
    _nav.weakAcc = (typeof _gpsLastAccuracy === 'number') ? _gpsLastAccuracy : best.coords.accuracy;
    console.log('▶ Navigation started on a weak GPS fix: accuracy ' + Math.ceil(best.coords.accuracy)
        + ' m, ' + ((now - _nav.startedAt) / 1000).toFixed(1) + ' s after pressing start');
    navUseFix(best, p, now);
}

function navUseFix(pos, p, now) {
    _nav.lastFix = { p: p, t: now };

    _nav.history.push({ p: p, t: now });
    while (_nav.history.length && now - _nav.history[0].t > 30000) _nav.history.shift();

    navUpdateHeading(pos, p, now);

    navEvaluate(now);
    if (!_nav.active) return; // arrived

    // Marker: on the route when close to it, else the filtered position
    var snap = _nav.snap;
    _nav.displayP = (snap && snap.dist <= NAV_DISPLAY_SNAP_M) ? snap.point : p;
    var latlng = [_nav.displayP[1], _nav.displayP[0]];

    if (!_nav.userMarker) {
        _nav.userMarker = L.marker(latlng, {
            icon: L.divIcon({ html: '<div class="nav-user-dot"></div>', className: '', iconSize: [26, 26], iconAnchor: [13, 13] }),
            zIndexOffset: 2000, interactive: false
        }).addTo(map);
    } else {
        _nav.userMarker.setLatLng(latlng);
    }

    if (now >= _nav.followPausedUntil) navFollow(!_nav.hasCentred);
}

// ---------- heading-up rotation (GPS heading only, no compass) ----------

function navHeadingUpActive() {
    return MAP_ROTATE_SUPPORTED && _nav && _nav.active && _nav.headingUp;
}

// Update the smoothed travel heading (degrees clockwise from north) from a GPS fix.
// Source 1: coords.heading when moving > 2 km/h. Source 2: bearing from the last
// heading anchor once we are >= 5 m from it. Otherwise keep the last heading.
// `p` is the FILTERED position (smoothed, frozen while stopped), not the raw fix.
function navUpdateHeading(pos, p, now) {
    var c = pos.coords, raw = null;
    var kmh = (typeof c.speed === 'number' && isFinite(c.speed)) ? c.speed * 3.6 : null;
    if (typeof c.heading === 'number' && isFinite(c.heading) && kmh !== null && kmh > 2) {
        raw = c.heading;
    } else if (_nav.headingAnchor) {
        // Slow GPS drift while stationary can add up to 5 m: only trust movement
        // that happened recently (walking pace covers 5 m in a few seconds).
        if (now - _nav.headingAnchor.t > 15000) _nav.headingAnchor = { p: p, t: now };
        else if (navDist(_nav.headingAnchor.p, p) >= 5) raw = navBearing(_nav.headingAnchor.p, p);
    }
    if (!_nav.headingAnchor || raw !== null) _nav.headingAnchor = { p: p, t: now };
    if (raw === null) return; // keep last valid heading

    if (_nav.heading === null) {
        _nav.heading = raw;
    } else {
        // Low-pass filter along the shortest arc (handles 359° → 0°)
        _nav.heading = (_nav.heading + 0.4 * navAngleDiff(raw - _nav.heading) + 360) % 360;
    }
}

// Rotate the map so the heading points up (or reset to north). Ignores changes < 3°.
function navApplyBearing(force) {
    if (!MAP_ROTATE_SUPPORTED) return;
    var target = 0;
    if (navHeadingUpActive() && _nav.heading !== null) target = (360 - _nav.heading) % 360;
    if (!force && Math.abs(navAngleDiff(target - map.getBearing())) < 3) return;
    map.setBearing(target);
}

// Follow the user. Heading-up: rotate, then place the user below the screen centre
// so the road ahead is visible. North-up: centre slightly ahead along the route.
function navFollow(instant) {
    if (!_nav || !_nav.lastFix) return;
    var p = _nav.displayP || _nav.lastFix.p, latlng = L.latLng(p[1], p[0]);
    if (instant) {
        _nav.selfZoom = true;
        map.setView(latlng, Math.max(map.getZoom(), 17), { animate: false });
        _nav.selfZoom = false;
        _nav.hasCentred = true;
    }
    var target;
    if (navHeadingUpActive()) {
        navApplyBearing(instant);
        var offsetPx = map.getSize().y * 0.2;
        target = map.containerPointToLatLng(map.latLngToContainerPoint(latlng).subtract(L.point(0, offsetPx)));
    } else {
        target = latlng;
        if (_nav.snap && _nav.snap.dist <= NAV_OFF_ROUTE_M) {
            var ahead = navPointAt(_nav.geo, _nav.snap.along + 60);
            target = L.latLng((p[1] + ahead[1]) / 2, (p[0] + ahead[0]) / 2);
        }
    }
    map.panTo(target, { animate: !instant, duration: 0.5 });
}

function navUpdateHeadingToggle() {
    var btn = document.getElementById('nav-heading-toggle');
    var show = MAP_ROTATE_SUPPORTED && _nav && _nav.active;
    btn.style.display = show ? 'block' : 'none';
    if (show) btn.textContent = _nav.headingUp ? '🧭 Norte arriba' : '🚴 Dirección de marcha';
}

function navToggleHeadingMode() {
    if (!_nav || !_nav.active) return;
    _nav.headingUp = !_nav.headingUp;
    navUpdateHeadingToggle();
    _nav.followPausedUntil = 0; // resume following straight away
    if (!_nav.headingUp) navApplyBearing(true); // reset to north
    navFollow(false);
}

function navEvaluate(now) {
    if (!_nav || !_nav.active || !_nav.lastFix) return;
    var p = _nav.lastFix.p;
    var geo = _nav.geo;
    var snap = navSnap(geo, p[1], p[0]);
    if (!snap) return;
    _nav.snap = snap;

    // Arrival: near the destination, or at the end of the route
    var dest = [_nav.destination[1], _nav.destination[0]];
    if (navDist(p, dest) <= NAV_ARRIVAL_M
        || (geo.total - snap.along <= NAV_ARRIVAL_M && navDist(p, geo.pts[geo.pts.length - 1]) <= NAV_ARRIVAL_M)) {
        navArrive();
        return;
    }

    // Progress
    var remainingM = Math.max(0, geo.total - snap.along);
    var speed = navMeasuredSpeed();
    var kmh = (speed && speed > 3) ? speed : NAV_DEFAULT_KMH;
    document.getElementById('nav-remaining').textContent = (remainingM / 1000).toFixed(1);
    document.getElementById('nav-eta').textContent = Math.max(remainingM > 0 ? 1 : 0, Math.round(remainingM / 1000 / kmh * 60));
    var next = navNextInstruction(geo, snap.along);
    navSetInstruction(next.text, next.dist);

    // Grey out the completed part of the route
    var done = geo.pts.slice(0, snap.idx + 1).concat([snap.point]).map(function (c) { return [c[1], c[0]]; });
    if (!_nav.doneLine) {
        _nav.doneLine = L.polyline(done, { color: '#9ca3af', weight: 6, opacity: 0.95, interactive: false }).addTo(map);
    } else {
        _nav.doneLine.setLatLngs(done);
    }

    // Off-route detection
    if (_nav.recalculating) return;
    if (snap.dist > NAV_OFF_ROUTE_M) {
        if (!_nav.offSince) _nav.offSince = now;
        if (now - _nav.offSince >= NAV_OFF_ROUTE_MS && now - _nav.lastRecalcAt >= NAV_RECALC_COOLDOWN_MS) {
            navRecalculate();
            return;
        }
    } else {
        _nav.offSince = null;
    }
    if (now >= _nav.statusHoldUntil) {
        if (_nav.offSince && now - _nav.offSince >= NAV_OFF_ROUTE_MS) navSetStatus('Fuera de ruta', true);
        else if (_nav.weakStart) navSetStatus('Señal GPS débil, precisión ' + Math.ceil(_nav.weakAcc) + ' m', true);
        else navSetStatus('Navegando', false);
    }
}

function navTick() {
    if (!_nav || !_nav.active) return;
    var now = Date.now();
    navLogRejected(now, false);
    if (!_nav.lastFix && _nav.filter.startBest && now - _nav.startedAt >= NAV_START_WAIT_MS) {
        navStartWeak(now); // weak fixes arrived earlier but none since the wait ended
    }
    if (!_nav.lastFix) {
        if (now - _nav.startedAt > NAV_GPS_WAIT_MS) {
            var weak = _nav.filter.totalRejected > 0;
            navSetStatus(weak ? 'Señal GPS débil…' : 'Buscando GPS…', true);
            navSetInstruction('Buscando GPS…', null);
        }
        return;
    }
    navEvaluate(now); // re-checks off-route timer even when no new fix arrives
    if (_nav.active && _nav.followPausedUntil && now >= _nav.followPausedUntil) {
        _nav.followPausedUntil = 0; // pause over: re-centre even if no new fix arrives
        navFollow(false);
    }
}

function navRecalculate() {
    var ns = _nav;
    ns.recalculating = true;
    ns.lastRecalcAt = Date.now();
    navSetStatus('Fuera de ruta — recalculando', true);

    var prevFrom = routeFromCoords;
    routeFromCoords = [ns.lastFix.p[1], ns.lastFix.p[0]];
    routeToCoords = [ns.destination[0], ns.destination[1]];

    var promise;
    if (ns.routeType === 'safe') {
        promise = new Promise(function (resolve) {
            setTimeout(function () { // let the status repaint before the synchronous search
                var r = null;
                try {
                    if (window.safeRoutingGraph) {
                        r = calculateSafeRoute(routeFromCoords[0], routeFromCoords[1], routeToCoords[0], routeToCoords[1]);
                    }
                } catch (e) { console.error('Nav recalculation error:', e); }
                resolve(r);
            }, 30);
        });
    } else {
        promise = routeFetchGraphHopper(ns.routeType === 'foot' ? 'foot' : 'bike');
    }

    promise.then(function (route) {
        if (_nav !== ns || !ns.active) return;
        ns.recalculating = false;
        if (!route || !route.coordinates || route.coordinates.length < 2) {
            routeFromCoords = prevFrom;
            navSetStatus('No se pudo recalcular', true);
            ns.statusHoldUntil = Date.now() + 5000;
            return;
        }
        ns.route = route;
        ns.geo = navPrepareRoute(route);
        ns.offSince = null;
        if (ns.routeType === 'safe') window.currentSafeRoute = route;
        else if (ns.routeType === 'fastest') window.currentFastestRoute = route;
        // Comparison tabs refer to the old routes — hide them
        document.getElementById('route-comparison').style.display = 'none';
        document.getElementById('route-from-input').value = 'Mi ubicación';
        if (routeStartMarker) routeStartMarker.setLatLng(routeFromCoords);
        navDrawRoute(route, ns.routeType);
        navSetStatus('Navegando', false);
        navEvaluate(Date.now());
    });
}

function navArrive() {
    navStop({ keepCard: true });
    navSetInstruction('🏁 Has llegado', null);
    document.getElementById('nav-remaining').textContent = '0.0';
    document.getElementById('nav-eta').textContent = '0';
    navSetStatus('Has llegado', false);
    if (typeof urShowToast === 'function') urShowToast('🏁 Has llegado a tu destino');
    _navRestoreTimer = setTimeout(function () { navShowCard(false); }, 4000);
}

// ---------- start / stop ----------

function navStart() {
    if ((_nav && _nav.active) || _navStarting) return;
    if (!_routeDisplayed || !_routeDisplayed.route || !_routeDisplayed.route.coordinates
        || _routeDisplayed.route.coordinates.length < 2 || !routeToCoords) {
        urShowToast('Calcula una ruta primero');
        return;
    }
    if (!navigator.geolocation) { urShowToast('Activa la ubicación para navegar'); return; }

    _navStarting = true;
    var go = function () { _navStarting = false; navBegin(); };
    var denied = function () { _navStarting = false; urShowToast('Activa la ubicación para navegar'); };

    if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' })
            .then(function (st) { if (st.state === 'denied') denied(); else go(); })
            .catch(go);
    } else {
        go();
    }
}

function navBegin() {
    clearTimeout(_navRestoreTimer);
    var route = _routeDisplayed.route;
    _nav = {
        active: true,
        route: route,
        routeType: _routeDisplayed.type,
        destination: [routeToCoords[0], routeToCoords[1]], // [lat, lon]
        geo: navPrepareRoute(route),
        startedAt: Date.now(),
        lastFix: null, snap: null, history: [],
        offSince: null, lastRecalcAt: 0, recalculating: false, statusHoldUntil: 0,
        followPausedUntil: 0,
        filter: { lastRaw: null, smoothed: null, anchor: null, stoppedSince: null, frozen: false, jumpStreak: 0,
                  rejAccuracy: 0, rejJump: 0, totalRejected: 0, logAt: Date.now(), startBest: null },
        weakStart: false, weakAcc: null,
        displayP: null,
        headingUp: true, heading: null, headingAnchor: null, hasCentred: false, selfZoom: false,
        userMarker: null, doneLine: null, wakeLock: null,
        watchId: null, tickId: null
    };
    window.navigationState = { active: true, routeType: _nav.routeType, destination: _nav.destination.slice() };

    routeTogglePanel(true);
    navShowCard(true);
    navSetInstruction('Iniciando GPS…', null);
    document.getElementById('nav-remaining').textContent = (_nav.geo.total / 1000).toFixed(1);
    document.getElementById('nav-eta').textContent = Math.round(_nav.geo.total / 1000 / NAV_DEFAULT_KMH * 60);
    navSetStatus('Iniciando GPS…', false);

    // Manual drag or pinch/zoom pauses follow for 10 s (our own setView zoom is ignored)
    _nav.dragHandler = function () {
        if (_nav && _nav.active && !_nav.selfZoom) _nav.followPausedUntil = Date.now() + 10000;
    };
    map.on('dragstart zoomstart', _nav.dragHandler);
    navUpdateHeadingToggle();

    _nav.watchId = navigator.geolocation.watchPosition(navOnPosition, function (err) {
        if (!_nav || !_nav.active) return;
        if (err.code === 1) { // PERMISSION_DENIED
            navStop();
            urShowToast('Activa la ubicación para navegar');
        }
        // Timeout / unavailable: keep waiting; navTick shows "Buscando GPS…"
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });

    _nav.tickId = setInterval(navTick, 1000);
    navRequestWakeLock();
    console.log('▶ Navigation started (' + _nav.routeType + ')');
}

function navStop(opts) {
    if (!_nav || !_nav.active) return;
    var ns = _nav;
    navLogRejected(Date.now(), true);
    ns.active = false;
    if (ns.watchId !== null) navigator.geolocation.clearWatch(ns.watchId);
    clearInterval(ns.tickId);
    if (ns.wakeLock) { ns.wakeLock.release().catch(function () {}); ns.wakeLock = null; }
    if (ns.userMarker) map.removeLayer(ns.userMarker);
    if (ns.doneLine) map.removeLayer(ns.doneLine);
    map.off('dragstart zoomstart', ns.dragHandler);
    if (MAP_ROTATE_SUPPORTED) map.setBearing(0); // back to normal north-up map
    navUpdateHeadingToggle();
    window.navigationState = { active: false, routeType: ns.routeType, destination: ns.destination.slice() };
    if (!(opts && opts.keepCard)) navShowCard(false);
    console.log('■ Navigation stopped');
}

(function () {
    document.getElementById('nav-start-btn').addEventListener('click', navStart);
    document.getElementById('nav-heading-toggle').addEventListener('click', navToggleHeadingMode);
    document.getElementById('nav-stop-btn').addEventListener('click', function () {
        clearTimeout(_navRestoreTimer);
        if (_nav && _nav.active) navStop();
        else navShowCard(false); // dismiss the "Has llegado" card
    });
})();

// ============================================================================
// SAFE ROUTING — Phase 1: Data Loading + Phase 2: Graph Building
// ============================================================================

var safeRoutingResidential = null;
var safeRoutingPedestrian = null;
var safeRoutingManifest = null;

// Street + footway network is exported once from OpenStreetMap to static files
// by scripts/export-network.py (no Overpass calls at page load).
function safeRoutingLoadManifest() {
    if (safeRoutingManifest) return Promise.resolve(safeRoutingManifest);
    return fetch('data/network/manifest.json')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (m) {
            safeRoutingManifest = m;
            var parts = Object.keys(m.files || {}).map(function (f) { return f + ' ' + m.files[f].features; });
            console.log('✓ Network manifest: exported ' + m.exported_at + ' — ' + parts.join(', '));
            return m;
        })
        .catch(function (err) {
            console.warn('⚠ Network manifest unavailable:', err.message);
            return null;
        });
}

function safeRoutingLoadNetworkFile(file, label) {
    return fetch('data/network/' + file)
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (fc) {
            var features = (fc && fc.features ? fc.features : []).filter(function (f) {
                return f.geometry && f.geometry.type === 'LineString' && f.geometry.coordinates.length >= 2;
            });
            console.log('✓ ' + label + ' loaded: ' + features.length + ' ways');
            return features;
        })
        .catch(function (err) {
            console.warn('⚠ ' + label + ' unavailable (data/network/' + file + '):', err.message);
            return [];
        });
}

function safeRoutingLoadResidential() {
    if (safeRoutingResidential) return Promise.resolve(safeRoutingResidential);
    return safeRoutingLoadNetworkFile('streets.geojson', 'Residential streets').then(function (f) {
        safeRoutingResidential = f;
        return f;
    });
}

// Main roads (trunk/primary/secondary). Passed to safeRoutingMatchCiclocarriles() to give
// ciclocarriles their direction and rating, and (v0.18) added to the graph as the last layer,
// type 'main', weight MAIN_ROAD_WEIGHT: a last resort, used only when no other route exists.
// If the file is missing, ciclocarriles are matched against streets only (one console warning)
// and the graph has no main-road layer. Ways closed to bikes (motorways, motorroad=yes, bicycle=no,
// access=no, SAFE_ROUTING_BANNED_NAMES) are dropped by safeRoutingBuildGraph() (v0.19).
function safeRoutingLoadMainRoads() {
    return fetch('data/network/main-roads.geojson')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (fc) {
            var features = (fc && fc.features ? fc.features : []).filter(function (f) {
                return f.geometry && f.geometry.type === 'LineString' && f.geometry.coordinates.length >= 2;
            });
            console.log('✓ Main roads loaded (ciclocarril matching + last-resort routing): ' + features.length + ' ways');
            return features;
        })
        .catch(function (err) {
            console.warn('⚠ Main roads unavailable (data/network/main-roads.geojson: ' + err.message
                + ') — ciclocarriles matched against streets only');
            return [];
        });
}

function safeRoutingLoadPedestrian() {
    if (safeRoutingPedestrian) return Promise.resolve(safeRoutingPedestrian);
    return safeRoutingLoadNetworkFile('footways.geojson', 'Footways').then(function (f) {
        safeRoutingPedestrian = f;
        return f;
    });
}

// ----------------------------------------------------------------------------
// Phase 2: Graph building — one unified network
// ----------------------------------------------------------------------------

// Shared snapping grid: 5 decimal places (~1 m). Every vertex of every layer
// goes through this key, so lines that meet at a junction share a node.
var SAFE_ROUTING_SNAP_DECIMALS = 5;

function safeRoutingNodeKey(lon, lat) {
    return lon.toFixed(SAFE_ROUTING_SNAP_DECIMALS) + ',' + lat.toFixed(SAFE_ROUTING_SNAP_DECIMALS);
}

// Legal riding directions of one feature, relative to its node order.
// Returns { forward, reverse, contraflow } where contraflow is 'forward' / 'reverse' when
// that direction is only legal for bikes (against the one-way arrow), else null.
// - Pedestrian edges (footways) are always two-way: walking against a one-way street is fine.
// - oneway=yes|true|1 → forward only; oneway=-1|reverse → reverse only; anything else → both.
// - junction=roundabout|circular with no oneway tag → oneway=yes (oneway=no keeps it two-way).
// - Bike contraflow (the against-arrow direction stays, flagged): oneway:bicycle=no,
//   cycleway / cycleway:left|right|both = opposite* (opposite, opposite_lane, opposite_track),
//   or cycleway:left|right|both:oneway = -1 (lane runs against a forward one-way) or no (two-way lane).
// Tag values are compared lowercase and trimmed.
function safeRoutingDirection(props, edgeType) {
    if (edgeType === 'pedestrian') return { forward: true, reverse: true, contraflow: null };
    var tag = function (k) { return String(props[k] == null ? '' : props[k]).toLowerCase().trim(); };
    var ow = tag('oneway');
    var junction = tag('junction');
    if (!ow && (junction === 'roundabout' || junction === 'circular')) ow = 'yes';
    var fwdOnly = (ow === 'yes' || ow === 'true' || ow === '1');
    var revOnly = (ow === '-1' || ow === 'reverse');
    if (!fwdOnly && !revOnly) return { forward: true, reverse: true, contraflow: null };

    var legal = tag('oneway:bicycle') === 'no';
    ['cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both'].forEach(function (k) {
        if (tag(k).indexOf('opposite') === 0) legal = true;
    });
    ['cycleway:left:oneway', 'cycleway:right:oneway', 'cycleway:both:oneway'].forEach(function (k) {
        var v = tag(k);
        if (v === 'no' || (v === '-1' && fwdOnly)) legal = true;
    });
    if (legal) return { forward: true, reverse: true, contraflow: fwdOnly ? 'reverse' : 'forward' };
    return { forward: fwdOnly, reverse: revOnly, contraflow: null };
}

// ----------------------------------------------------------------------------
// Ciclocarril direction (painted lanes on the road)
// ----------------------------------------------------------------------------
// red-de-ciclocarriles.geojson (tipo "CICLO CARRIL") has no direction field. Each of its
// segments (consecutive vertex pair) takes the direction of the OSM street it lies on:
// points every CICLOCARRIL_SAMPLE_M along the segment are matched to the nearest street
// segment within CICLOCARRIL_MATCH_M that runs roughly parallel (≤ CICLOCARRIL_MATCH_MAX_ANGLE°).
// The street's legal directions come from safeRoutingDirection() (oneway, roundabout, bike
// contraflow), turned round when the lane is drawn against the street's node order, and
// the majority over the samples wins (a tie between one-way and two-way goes to one-way).
// A segment where fewer than half the sample points match still takes the direction (a wrongly blocked
// direction only makes a route longer; a missed one-way sends riders against the flow) but is flagged weak:
// these are mostly lanes along main roads.
// Candidate roads: streets.geojson, the road ways inside the bike data, and main-roads.geojson
// (trunk/primary/secondary; since v0.18 also a last-resort graph layer, see initSafeRouting()).
// The result is written as plain tags on a per-segment copy of the lane (oneway,
// oneway:bicycle), so the graph build reads it with the same safeRoutingDirection() logic.
// Unmatched segments stay two-way. Segregated lanes and sendas are not touched.
var CICLOCARRIL_MATCH_M = 8;
var CICLOCARRIL_MATCH_MAX_ANGLE = 30;
var CICLOCARRIL_SAMPLE_M = 10;
var CICLOCARRIL_WEAK_SHARE = 0.5;    // segments with fewer matched sample points are flagged 'weak' (diagnostic only)
var CICLOCARRIL_ROAD_RE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian)(_link)?$/;

function safeRoutingIsCiclocarril(props) {
    return String((props && props.tipo) || '').toUpperCase().replace(/\s+/g, '') === 'CICLOCARRIL';
}

// infra: bike-infrastructure features; streets: streets.geojson features;
// mainRoads: main-roads.geojson features ([] if the file is missing); read here for matching only.
// Returns a new feature list for the graph: ciclocarriles replaced by direction-tagged
// segments, everything else unchanged. Details on window.safeRoutingCiclocarrilMatch.
function safeRoutingMatchCiclocarriles(infra, streets, mainRoads) {
    var KX = 111320 * Math.cos(43.53 * Math.PI / 180), KY = 111320;
    var P = function (c) { return [c[0] * KX, c[1] * KY]; };
    var linesOf = function (g) {
        if (!g) return [];
        return g.type === 'LineString' ? [g.coordinates] : (g.type === 'MultiLineString' ? g.coordinates : []);
    };
    var CELL = 50, grid = {};
    function addRoad(f, src) {
        var props = f.properties || {};
        linesOf(f.geometry).forEach(function (c) {
            for (var i = 0; i < c.length - 1; i++) {
                var s = { a: P(c[i]), b: P(c[i + 1]), props: props, src: src };
                var x0 = Math.floor(Math.min(s.a[0], s.b[0]) / CELL), x1 = Math.floor(Math.max(s.a[0], s.b[0]) / CELL);
                var y0 = Math.floor(Math.min(s.a[1], s.b[1]) / CELL), y1 = Math.floor(Math.max(s.a[1], s.b[1]) / CELL);
                for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) (grid[x + ',' + y] = grid[x + ',' + y] || []).push(s);
            }
        });
    }
    streets.forEach(function (f) { addRoad(f, 'street'); });
    // Road ways inside the bike data (e.g. secondary roads tagged cycleway=shared_lane)
    infra.forEach(function (f) {
        var p = f.properties || {};
        if (!safeRoutingIsCiclocarril(p) && CICLOCARRIL_ROAD_RE.test(String(p.highway || ''))) addRoad(f, 'bike-data');
    });
    // Main roads: geometry for matching only here (the graph gets them separately, as its last layer)
    (mainRoads || []).forEach(function (f) { addRoad(f, 'main-road'); });

    function distToSeg(p, s) {
        var dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], L = dx * dx + dy * dy;
        var t = L ? Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / L)) : 0;
        return Math.hypot(p[0] - s.a[0] - t * dx, p[1] - s.a[1] - t * dy);
    }

    var out = [], segInfo = [];
    var sum = { segments: 0, matched: 0, oneway: 0, contraflow: 0, twoway: 0, unmatched: 0,
                metres: 0, onewayM: 0, contraflowM: 0, twowayM: 0, unmatchedM: 0, weak: 0, weakM: 0,
                mainRoadWays: (mainRoads || []).length, viaMainRoad: 0, viaMainRoadM: 0, onMain: 0, onMainM: 0 };

    infra.forEach(function (f) {
        var props = f.properties || {};
        if (!safeRoutingIsCiclocarril(props)) { out.push(f); return; }
        linesOf(f.geometry).forEach(function (c) {
            for (var i = 0; i < c.length - 1; i++) {
                var a = P(c[i]), b = P(c[i + 1]);
                var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
                var lx = (b[0] - a[0]) / (len || 1), ly = (b[1] - a[1]) / (len || 1);
                var n = Math.max(1, Math.floor(len / CICLOCARRIL_SAMPLE_M));
                var votes = {}, classVotes = {}, samplesMatched = 0, best = null;
                for (var k = 0; k < n; k++) {
                    var t = (k + 0.5) / n, p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
                    var cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL), hit = null, hitD = CICLOCARRIL_MATCH_M;
                    for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gy = cy - 1; gy <= cy + 1; gy++) {
                        (grid[gx + ',' + gy] || []).forEach(function (s) {
                            var sl = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
                            if (!sl) return;
                            var dot = (lx * (s.b[0] - s.a[0]) + ly * (s.b[1] - s.a[1])) / sl;
                            if (Math.abs(dot) < Math.cos(CICLOCARRIL_MATCH_MAX_ANGLE * Math.PI / 180)) return; // not parallel
                            var d = distToSeg(p, s);
                            if (d <= hitD) { hitD = d; hit = { s: s, aligned: dot > 0, d: d }; }
                        });
                    }
                    if (!hit) continue;
                    samplesMatched++;
                    var dir = safeRoutingDirection(hit.s.props, 'residential');
                    var fwd = hit.aligned ? dir.forward : dir.reverse, rev = hit.aligned ? dir.reverse : dir.forward;
                    var cf = dir.contraflow ? ((dir.contraflow === 'forward') === hit.aligned ? 'forward' : 'reverse') : null;
                    var key = cf ? 'contra-' + cf : (fwd && rev ? 'both' : (fwd ? 'fwd' : 'rev'));
                    votes[key] = (votes[key] || 0) + 1;
                    var cls = MAIN_ROAD_HIGHWAY_RE.test(String(hit.s.props.highway || '')) ? 'main' : 'quiet';
                    classVotes[cls] = (classVotes[cls] || 0) + 1;
                    if (!best || hit.d < best.d) best = hit;
                }

                // Road class: a painted lane is rated as the road it lies on (majority of the
                // matched points; a tie goes to main). Unmatched segments are rated as a quiet street.
                var mainVotes = classVotes.main || 0, quietVotes = classVotes.quiet || 0;
                var roadClass = (mainVotes > 0 && mainVotes >= quietVotes) ? 'main' : 'quiet';

                var keys = Object.keys(votes), win = null;
                keys.forEach(function (key) {
                    if (!win || votes[key] > votes[win]
                        || (votes[key] === votes[win] && win === 'both' && key !== 'both')) win = key;
                });
                if (win && (win === 'fwd' || win === 'rev') && votes[win === 'fwd' ? 'rev' : 'fwd'] === votes[win]) win = 'both'; // opposite directions tie: unknown

                var segProps = { tipo: props.tipo, ciclocarril: true, oneway: null, 'oneway:bicycle': null,
                                 ciclocarril_match: win ? (win === 'both' ? 'twoway' : (win.indexOf('contra') === 0 ? 'contraflow' : 'oneway')) : 'none',
                                 matched_osm_id: best ? (best.s.props.osm_id || best.s.props['@id'] || null) : null,
                                 matched_name: best ? (best.s.props.name || null) : null,
                                 matched_source: best ? best.s.src : null,
                                 road_class: roadClass };
                if (win === 'fwd') segProps.oneway = 'yes';
                else if (win === 'rev') segProps.oneway = '-1';
                else if (win === 'contra-reverse') { segProps.oneway = 'yes'; segProps['oneway:bicycle'] = 'no'; }
                else if (win === 'contra-forward') { segProps.oneway = '-1'; segProps['oneway:bicycle'] = 'no'; }

                out.push({ type: 'Feature', properties: segProps, geometry: { type: 'LineString', coordinates: [c[i], c[i + 1]] } });
                segInfo.push({ from: [c[i][1], c[i][0]], to: [c[i + 1][1], c[i + 1][0]], length: Math.round(len),
                               samples: n, samplesMatched: samplesMatched, match: segProps.ciclocarril_match,
                               weak: !!win && samplesMatched < CICLOCARRIL_WEAK_SHARE * n,
                               oneway: segProps.oneway, street: segProps.matched_name, osm_id: segProps.matched_osm_id,
                               source: segProps.matched_source, highway: best ? (best.s.props.highway || null) : null,
                               roadClass: roadClass });
                sum.segments++; sum.metres += len;
                if (roadClass === 'main') { sum.onMain++; sum.onMainM += len; }
                if (segInfo[segInfo.length - 1].weak) { sum.weak++; sum.weakM += len; }
                if (segProps.matched_source === 'main-road') { sum.viaMainRoad++; sum.viaMainRoadM += len; }
                if (segProps.ciclocarril_match === 'none') { sum.unmatched++; sum.unmatchedM += len; }
                else {
                    sum.matched++;
                    if (segProps.ciclocarril_match === 'oneway') { sum.oneway++; sum.onewayM += len; }
                    else if (segProps.ciclocarril_match === 'contraflow') { sum.contraflow++; sum.contraflowM += len; }
                    else { sum.twoway++; sum.twowayM += len; }
                }
            }
        });
    });
    ['metres', 'onewayM', 'contraflowM', 'twowayM', 'unmatchedM', 'weakM', 'viaMainRoadM', 'onMainM'].forEach(function (k) { sum[k] = Math.round(sum[k]); });
    window.safeRoutingCiclocarrilMatch = { summary: sum, segments: segInfo };
    console.log('Ciclocarriles: ' + sum.segments + ' segments (' + sum.metres + ' m), matched ' + sum.matched
        + ' — one-way ' + sum.oneway + ' (' + sum.onewayM + ' m), contraflow ' + sum.contraflow
        + ', two-way ' + sum.twoway + ' (' + sum.twowayM + ' m); unmatched ' + sum.unmatched
        + ' (' + sum.unmatchedM + ' m, kept two-way); weak matches ' + sum.weak + ' (' + sum.weakM
        + ' m, < half the points matched); nearest road a main road for ' + sum.viaMainRoad + ' ('
        + sum.viaMainRoadM + ' m; ' + sum.mainRoadWays + ' main-road ways loaded); rated as a main road '
        + sum.onMain + ' (' + sum.onMainM + ' m), the rest as quiet streets — see window.safeRoutingCiclocarrilMatch');
    return out;
}

// ----------------------------------------------------------------------------
// Two-way overrides for segregated bike lanes (our decision, not an OSM edit)
// ----------------------------------------------------------------------------
// These ways in data/cycling-lanes.geojson are tagged one-way in OSM, but we route them both
// ways, like every other segregated lane. Keyed by the feature's '@id'. Delete an entry to go
// back to the OSM tags. Applies to the 'bike' layer only; the data file is not changed.
// (The two Avenida de José Manuel Palacio ways, way/4582928 and way/107137001, are ciclocarriles
// on a secondary road and deliberately NOT listed: they stay one-way.)
var SAFE_ROUTING_TWO_WAY_OVERRIDES = {
    'way/1320700403': 'Carril bici de Sanz Crespo (OSM oneway=yes)',
    'way/1445362821': 'unnamed cycleway 43.5378,-5.7092 → 43.5376,-5.7107 (OSM oneway=yes)',
    'way/293936756': 'unnamed cycleway roundabout, closed loop from 43.5373,-5.6877 (OSM junction=roundabout)'
};

// layers: [{ features, type, weight }, ...] — all merged into one graph.
function safeRoutingBuildGraph(layers) {
    console.log('Building safe routing graph...');

    var nodeMap = {};
    var nodeCount = 0;

    function addNode(lon, lat) {
        var key = safeRoutingNodeKey(lon, lat);
        if (!nodeMap[key]) {
            // Store the snapped coordinate so every feature uses the same point
            nodeMap[key] = {
                id: nodeCount++,
                lat: +lat.toFixed(SAFE_ROUTING_SNAP_DECIMALS),
                lon: +lon.toFixed(SAFE_ROUTING_SNAP_DECIMALS)
            };
        }
        return nodeMap[key];
    }

    // ngraph.graph UMD exposes as window.createGraph
    var graphFactory = window.createGraph || (window.ngraph && window.ngraph.graph) || null;

    if (!graphFactory) {
        console.warn('⚠ ngraph.graph not available, graph building skipped');
        return null;
    }

    var graph = graphFactory();
    var overridesApplied = [];

    // ngraph keeps one link per from→to and a second addLink() replaces its data, so a shared
    // segment used to take whichever layer was loaded last (footways overwrote 3,309 lane
    // segments). Instead, keep the cheaper link (weight × distance) with its whole data object:
    // type, name, ciclocarril and contraflow flags stay together, nothing is merged. Each
    // direction is a separate link, so a direction only exists if some layer made it legal.
    // On a tie the link already there stays.
    var merge = { shared: 0, cheaperKept: 0, lastType: {} };
    // main-roads.geojson layer: links added, links that met an existing link (and which one stayed)
    var mainLayer = { added: 0, shared: 0, existingKept: 0, mainKept: 0, onlyNodes: 0 };
    function addLinkKeepCheaper(fromId, toId, data) {
        var existing = graph.getLink(fromId, toId);
        if (!existing) { graph.addLink(fromId, toId, data); if (data.mainRoadFile) mainLayer.added++; return; }
        merge.shared++;
        merge.lastType[fromId + '>' + toId] = data.type; // what "last loaded wins" would have kept
        var oldCost = existing.data.weight * existing.data.distance;
        var newCost = data.weight * data.distance;
        if (newCost !== oldCost) merge.cheaperKept++;
        if (data.mainRoadFile) { mainLayer.shared++; if (newCost < oldCost) mainLayer.mainKept++; else mainLayer.existingKept++; }
        if (newCost < oldCost) graph.addLink(fromId, toId, data);
    }

    var roadClassMetres = { mainRoad: 0, mainCiclocarril: 0, quietCiclocarril: 0, mainRoadFile: 0 };
    // Ways closed to bikes, left out (v0.19). Segment keys use node ids from nodeMap when the
    // node exists (shared with a kept way), so safeRoutingBannedMetres() can spot reuse.
    var banned = { ways: 0, metres: 0, links: 0, byLayer: {}, segKeys: [] };
    function addBanned(f, layerType) {
        var props = f.properties || {};
        var dir = safeRoutingDirection(props, layerType === 'main' ? 'main' : layerType);
        var perSeg = (dir.forward ? 1 : 0) + (dir.reverse ? 1 : 0);
        var g = f.geometry || {};
        var lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        var m = 0, l = 0;
        lines.forEach(function (c) {
            for (var i = 0; i < c.length - 1; i++) {
                var ka = safeRoutingNodeKey(c[i][0], c[i][1]), kb = safeRoutingNodeKey(c[i + 1][0], c[i + 1][1]);
                if (ka === kb) continue;
                m += Math.hypot((c[i + 1][1] - c[i][1]) * 111320,
                    (c[i + 1][0] - c[i][0]) * 111320 * Math.cos(c[i][1] * Math.PI / 180));
                l += perSeg;
                banned.segKeys.push([ka, kb]);
            }
        });
        banned.ways++; banned.metres += m; banned.links += l;
        var b = banned.byLayer[layerType] || (banned.byLayer[layerType] = { ways: 0, metres: 0, links: 0 });
        b.ways++; b.metres += m; b.links += l;
    }

    function processFeatures(features, layerType, layerWeight) {
        features.forEach(function (f) {
            var geom = f.geometry;
            if (!geom) return;

            var props = f.properties || {};
            // Closed to bikes: no link at any weight in this layer (footways are walking, kept)
            if (layerType !== 'pedestrian' && safeRoutingIsBannedForBikes(props)) { addBanned(f, layerType); return; }
            // Effective rating. Pavements (footways) keep their own rating.
            //  - busy main road (trunk/primary/secondary, _link), with or without a painted lane, in any
            //    non-pedestrian layer → 'main', MAIN_ROAD_WEIGHT, 0% protected
            //  - painted ciclocarril → the road it lies on: 'main' as above, else the quiet street
            //    rating ('residential', weight 3); its ciclocarril flag and direction are kept
            //  - everything else in the bike layer (segregated lanes, sendas) stays 'bike', weight 1
            var edgeType = layerType, weight = layerWeight;
            var isMain = layerType !== 'pedestrian'
                && (MAIN_ROAD_HIGHWAY_RE.test(String(props.highway || '')) || props.road_class === 'main');
            if (isMain) { edgeType = 'main'; weight = MAIN_ROAD_WEIGHT; }
            else if (props.ciclocarril && layerType === 'bike') { edgeType = 'residential'; weight = 3; }
            var dir = safeRoutingDirection(props, edgeType);
            var twoWayOverride = edgeType === 'bike' && props['@id'] && SAFE_ROUTING_TWO_WAY_OVERRIDES[props['@id']];
            if (twoWayOverride) {
                dir = { forward: true, reverse: true, contraflow: null };
                overridesApplied.push(props['@id']);
            }
            var lanes = props.lanes ? parseInt(props.lanes) : null;
            var highway = props.highway || null;
            var name = props.name || null;

            var lineStrings = [];
            if (geom.type === 'LineString') {
                lineStrings.push(geom.coordinates);
            } else if (geom.type === 'MultiLineString') {
                lineStrings = geom.coordinates;
            }

            lineStrings.forEach(function (coords) {
                for (var i = 0; i < coords.length - 1; i++) {
                    var from = addNode(coords[i][0], coords[i][1]);
                    var to = addNode(coords[i + 1][0], coords[i + 1][1]);

                    if (from.id === to.id) continue;

                    var dx = to.lon - from.lon;
                    var dy = to.lat - from.lat;
                    var dist = Math.sqrt(dx * dx + dy * dy) * 111320;

                    var edgeData = { weight: weight, distance: dist, type: edgeType, lanes: lanes, highway: highway, name: name };
                    if (props.ciclocarril) edgeData.ciclocarril = true;
                    if (layerType === 'main') edgeData.mainRoadFile = true;
                    if (props.ciclocarril) roadClassMetres[isMain ? 'mainCiclocarril' : 'quietCiclocarril'] += dist;
                    else if (layerType === 'main') roadClassMetres.mainRoadFile += dist;
                    else if (isMain) roadClassMetres.mainRoad += dist;

                    // Nodes that only main-roads.geojson brings in are marked mainOnly: they are never
                    // a snap target or a dismount landing point (the main-road layer is loaded last)
                    [from, to].forEach(function (n) {
                        if (graph.getNode(n.id)) return;
                        var nd = { lat: n.lat, lon: n.lon };
                        if (layerType === 'main') { nd.mainOnly = true; mainLayer.onlyNodes++; }
                        graph.addNode(n.id, nd);
                    });

                    // A* runs oriented: a link only exists in the directions that are legal to ride.
                    // The against-arrow link of a legal bike contraflow carries contraflow: true.
                    if (dir.forward) addLinkKeepCheaper(from.id, to.id, dir.contraflow === 'forward' ? Object.assign({ contraflow: true }, edgeData) : edgeData);
                    if (dir.reverse) addLinkKeepCheaper(to.id, from.id, dir.contraflow === 'reverse' ? Object.assign({ contraflow: true }, edgeData) : edgeData);
                }
            });
        });
    }

    layers.forEach(function (layer) {
        processFeatures(layer.features || [], layer.type, layer.weight);
    });

    console.log('✓ Graph built: ' + graph.getNodesCount() + ' nodes, ' + graph.getLinksCount() + ' edges');

    var typeChanged = 0, changes = {};
    Object.keys(merge.lastType).forEach(function (key) {
        var ids = key.split('>');
        var kept = graph.getLink(+ids[0], +ids[1]).data.type;
        if (kept === merge.lastType[key]) return;
        typeChanged++;
        var k = merge.lastType[key] + '→' + kept;
        changes[k] = (changes[k] || 0) + 1;
    });
    console.log('Link merge: ' + merge.shared + ' links added by more than one layer, cheaper link kept on '
        + merge.cheaperKept + ', type changed on ' + typeChanged + ' (vs last-loaded: '
        + (Object.keys(changes).map(function (k) { return k + ' ' + changes[k]; }).join(', ') || 'none') + ')');
    window.safeRoutingLinkMerge = { shared: merge.shared, cheaperKept: merge.cheaperKept, typeChanged: typeChanged, changes: changes };
    var overrideIds = Object.keys(SAFE_ROUTING_TWO_WAY_OVERRIDES);
    var missing = overrideIds.filter(function (id) { return overridesApplied.indexOf(id) < 0; });
    console.log('Two-way overrides applied: ' + overridesApplied.length + ' of ' + overrideIds.length
        + (missing.length ? ' (not found in the bike data: ' + missing.join(', ') + ')' : ''));
    window.safeRoutingTwoWayOverridesApplied = overridesApplied.slice();
    console.log('Road ratings: ciclocarril rated main road ' + Math.round(roadClassMetres.mainCiclocarril)
        + ' m, ciclocarril rated quiet street ' + Math.round(roadClassMetres.quietCiclocarril)
        + ' m, other main-road ways in the bike data ' + Math.round(roadClassMetres.mainRoad)
        + ' m, main-roads.geojson ' + Math.round(roadClassMetres.mainRoadFile) + ' m (weight ' + MAIN_ROAD_WEIGHT + ')');
    window.safeRoutingRoadRatings = roadClassMetres;
    console.log('Main roads in graph: ' + mainLayer.added + ' links added from main-roads.geojson (weight '
        + MAIN_ROAD_WEIGHT + '), ' + mainLayer.onlyNodes + ' new nodes only on main roads; '
        + mainLayer.shared + ' main-road links met an existing link: existing (cheaper or equal) kept on '
        + mainLayer.existingKept + ', main road kept on ' + mainLayer.mainKept
        + ' (all layers: cheaper link kept on ' + merge.cheaperKept + ' of ' + merge.shared + ' shared links)');
    window.safeRoutingMainRoadLayer = mainLayer;
    var bannedSet = new Set();
    banned.segKeys.forEach(function (k) {
        var a = nodeMap[k[0]], b = nodeMap[k[1]];
        if (!a || !b) return; // a node only the banned way had: not in the graph at all
        bannedSet.add(a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id);
    });
    window.safeRoutingBannedSegments = bannedSet;
    console.log('Closed to bikes (not in graph): ' + banned.ways + ' ways, ' + Math.round(banned.metres)
        + ' m, ' + banned.links + ' links removed (' + Object.keys(banned.byLayer).map(function (k) {
            var b = banned.byLayer[k]; return k + ' ' + b.ways + ' ways / ' + Math.round(b.metres) + ' m / ' + b.links + ' links';
        }).join(', ') + ')');
    window.safeRoutingBanned = { ways: banned.ways, metres: Math.round(banned.metres), links: banned.links, byLayer: banned.byLayer };

    return { graph: graph, nodeMap: nodeMap, nodeCount: nodeCount };
}

// ----------------------------------------------------------------------------
// Connectivity diagnostic: connected components (BFS, ignoring edge direction)
// ----------------------------------------------------------------------------

function safeRoutingComputeComponents(graph, quiet) {
    var componentOf = {};
    var components = [];

    graph.forEachNode(function (start) {
        if (componentOf[start.id] !== undefined) return;
        var idx = components.length;
        var queue = [start.id];
        var size = 0;
        componentOf[start.id] = idx;
        while (queue.length) {
            var id = queue.pop();
            size++;
            graph.forEachLinkedNode(id, function (other) {
                if (componentOf[other.id] === undefined) {
                    componentOf[other.id] = idx;
                    queue.push(other.id);
                }
            });
        }
        var d = start.data || {};
        components.push({ index: idx, size: size, sample: [d.lat, d.lon] });
    });

    var total = graph.getNodesCount();
    var bySize = components.slice().sort(function (a, b) { return b.size - a.size; });
    var largest = bySize[0] || { size: 0 };

    var result = {
        count: components.length,
        totalNodes: total,
        largest: largest,
        largestPercent: total ? +(largest.size / total * 100).toFixed(1) : 0,
        smallest: bySize.slice(-5).reverse(),
        components: bySize,        // all components, largest first
        componentOf: componentOf   // nodeId → component index
    };

    if (quiet) return result;
    console.log('Graph components: ' + result.count);
    console.log('Largest component: ' + largest.size + ' nodes (' + result.largestPercent + '% of total)');
    console.log('Smallest 5 components: ' + result.smallest.map(function (c) {
        return c.size + ' nodes @ ' + c.sample[0] + ',' + c.sample[1];
    }).join(' | '));
    if (result.largestPercent < 95) {
        console.warn('⚠ Largest component below 95% — inspect window.safeRoutingComponents.components for gap locations');
    }
    return result;
}

// ----------------------------------------------------------------------------
// Phase C: "dismount" transfer edges between bike lanes and streets/footways
// ----------------------------------------------------------------------------
// The government bike-lane geometry almost never shares vertices with OSM, so
// each bike-lane node is linked to its nearest street/footway nodes within
// TRANSFER_MAX_DISTANCE_M. Constants are at the top of this file.

var TRANSFER_MAX_CANDIDATES = 2;   // nearest candidates kept per bike node
var TRANSFER_GRID_CELL_M = 50;     // spatial index cell size

function safeRoutingAddTransfers(graph) {
    var BIKE = 1, PEDESTRIAN = 2, RESIDENTIAL = 4;
    var bits = { bike: BIKE, pedestrian: PEDESTRIAN, residential: RESIDENTIAL };

    // Which edge types touch each node (snapshot before any transfer is added).
    // Ciclocarril and main-road links from the bike data are rated as streets / main roads for
    // routing, but here they keep their earlier class (lane nodes that get transfers), so the
    // network stays joined exactly as before: a ciclocarril's nodes rarely coincide with OSM nodes.
    // Links from main-roads.geojson (mainRoadFile) give no class at all: a node only on a main
    // road is neither a transfer source nor a landing point, so a dismount never lands on a main
    // road unless that node is also on a street or footway (then it lands on that street/footway
    // node at the same weight and penalty as any other).
    var flags = {};
    graph.forEachLink(function (link) {
        var d = link.data || {};
        if (d.mainRoadFile) return;
        var b = (d.ciclocarril || d.type === 'main') ? BIKE : (bits[d.type] || 0);
        flags[link.fromId] = (flags[link.fromId] || 0) | b;
        flags[link.toId] = (flags[link.toId] || 0) | b;
    });

    // Local planar projection (metres) around Gijón
    var LAT0 = 43.53;
    var M_PER_DEG_LAT = 111320;
    var M_PER_DEG_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);
    function distM(a, b) {
        var dx = (a.lon - b.lon) * M_PER_DEG_LON;
        var dy = (a.lat - b.lat) * M_PER_DEG_LAT;
        return Math.sqrt(dx * dx + dy * dy);
    }
    function cellOf(d) {
        return [Math.floor(d.lon * M_PER_DEG_LON / TRANSFER_GRID_CELL_M),
                Math.floor(d.lat * M_PER_DEG_LAT / TRANSFER_GRID_CELL_M)];
    }

    // Spatial grid of street/footway nodes
    var grid = {};
    var bikeNodes = [];
    graph.forEachNode(function (node) {
        var f = flags[node.id] || 0;
        if (!node.data) return;
        if (f & BIKE) bikeNodes.push(node);
        if (f & (PEDESTRIAN | RESIDENTIAL)) {
            var c = cellOf(node.data);
            var key = c[0] + ':' + c[1];
            (grid[key] || (grid[key] = [])).push(node);
        }
    });

    // True if a and b are already joined by a path of 2 edges or fewer. Links from
    // main-roads.geojson don't count: a 100,000-weight hop is no substitute for a dismount,
    // and ignoring them keeps the transfer set exactly as without the main roads.
    function withinTwoHops(aId, bId) {
        var near = false;
        graph.forEachLinkedNode(aId, function (n1, l1) {
            if (near) return true;
            if (l1.data && l1.data.mainRoadFile) return;
            if (n1.id === bId) { near = true; return true; }
            graph.forEachLinkedNode(n1.id, function (n2, l2) {
                if (l2.data && l2.data.mainRoadFile) return;
                if (n2.id === bId) { near = true; return true; }
            });
            if (near) return true;
        });
        return near;
    }

    var transfers = [];
    var toStreet = 0, toFootway = 0, bikeWithout = 0;

    bikeNodes.forEach(function (bn) {
        var c = cellOf(bn.data);
        var candidates = [];
        for (var dx = -1; dx <= 1; dx++) {
            for (var dy = -1; dy <= 1; dy++) {
                var cell = grid[(c[0] + dx) + ':' + (c[1] + dy)];
                if (!cell) continue;
                for (var k = 0; k < cell.length; k++) {
                    var sn = cell[k];
                    if (sn.id === bn.id) continue;
                    var d = distM(bn.data, sn.data);
                    if (d <= TRANSFER_MAX_DISTANCE_M) candidates.push({ node: sn, dist: d });
                }
            }
        }
        candidates.sort(function (a, b) { return a.dist - b.dist; });

        var added = 0;
        for (var i = 0; i < candidates.length && added < TRANSFER_MAX_CANDIDATES; i++) {
            var cand = candidates[i];
            // Skip if already connected (directly or via one intermediate node,
            // including transfers added earlier in this loop)
            if (withinTwoHops(bn.id, cand.node.id)) continue;

            var kind = (flags[cand.node.id] & RESIDENTIAL) ? 'street' : 'footway';
            var edgeData = {
                weight: TRANSFER_WEIGHT,
                distance: cand.dist,
                type: 'dismount',
                lanes: null,
                highway: null,
                name: null,
                transfer: kind
            };
            graph.addLink(bn.id, cand.node.id, edgeData);
            graph.addLink(cand.node.id, bn.id, edgeData);

            transfers.push({
                fromId: bn.id,
                toId: cand.node.id,
                from: [bn.data.lat, bn.data.lon],
                to: [cand.node.data.lat, cand.node.data.lon],
                distance: +cand.dist.toFixed(1),
                kind: kind
            });
            if (kind === 'street') toStreet++; else toFootway++;
            added++;
        }
        if (!added) bikeWithout++;
    });

    console.log('Transfer edges added: ' + transfers.length
        + ' (bike→street: ' + toStreet + ', bike→footway: ' + toFootway + ')');
    console.log('Bike nodes with no transfer: ' + bikeWithout + ' of ' + bikeNodes.length);

    return {
        transfers: transfers,
        toStreet: toStreet,
        toFootway: toFootway,
        bikeNodes: bikeNodes.length,
        bikeNodesWithoutTransfer: bikeWithout
    };
}

// ----------------------------------------------------------------------------
// Init
// ----------------------------------------------------------------------------

function initSafeRouting() {
    console.log('Loading safe routing data...');

    Promise.all([
        routeLoadBikeInfra(),
        safeRoutingLoadResidential(),
        safeRoutingLoadPedestrian(),
        safeRoutingLoadManifest(),
        safeRoutingLoadMainRoads()      // ciclocarril matching + last-resort graph layer
    ]).then(function (results) {
        var infra = results[0] || [];
        var streets = results[1] || [];
        var footways = results[2] || [];
        var mainRoads = results[4] || [];

        window.bikeInfrastructure = { type: 'FeatureCollection', features: infra };
        window.residentialStreets = { type: 'FeatureCollection', features: streets };
        window.pedestrianWays = { type: 'FeatureCollection', features: footways };

        console.log('✓ Safe routing data ready ('
            + infra.length + ' bike infra + '
            + streets.length + ' residential streets + '
            + footways.length + ' footways)');

        try {
            // Ciclocarriles take the direction of the street they lie on (graph copy only;
            // window.bikeInfrastructure and the map layers keep the original features)
            // Motorways (exported since v0.19 only so the graph can see and refuse them) are not
            // matching candidates, so ciclocarril direction and rating stay as before
            var infraForGraph = safeRoutingMatchCiclocarriles(infra, streets, mainRoads.filter(function (f) {
                return !/^motorway(_link)?$/.test(String((f.properties || {}).highway || ''));
            }));
            var result = safeRoutingBuildGraph([
                { features: infraForGraph, type: 'bike', weight: 1 },
                { features: footways, type: 'pedestrian', weight: 2 },
                { features: streets, type: 'residential', weight: 3 },
                // Busy main roads, last resort (v0.18): loaded last so the cheaper lane/street/footway
                // link always stays on a shared segment. Their nodes are marked mainOnly (not snapped to)
                { features: mainRoads, type: 'main', weight: MAIN_ROAD_WEIGHT }
            ]);
            if (result) {
                window.safeRoutingGraph = result.graph;
                window.safeRoutingNodeMap = result.nodeMap;
                window.safeRoutingNodeCount = result.nodeCount;
                console.log('✓ Safe routing graph stored on window — '
                    + result.graph.getNodesCount() + ' nodes, '
                    + result.graph.getLinksCount() + ' edges');
                var before = safeRoutingComputeComponents(result.graph, true);
                var tr = safeRoutingAddTransfers(result.graph);
                window.safeRoutingTransfers = tr.transfers;
                var after = safeRoutingComputeComponents(result.graph, true);
                console.log('Graph components: ' + after.count + ' (was ' + before.count + ')');
                console.log('Largest component: ' + after.largest.size + ' nodes ('
                    + after.largestPercent + '%) (was ' + before.largestPercent + '%)');
                if (after.largestPercent < 99) {
                    console.log('Remaining small components (largest first): ' + after.components.slice(1, 11).map(function (c) {
                        return c.size + ' nodes @ ' + c.sample[0] + ',' + c.sample[1];
                    }).join(' | ') + (after.count > 11 ? ' … see window.safeRoutingComponents.components' : ''));
                }
                if (after.largestPercent < 95) {
                    console.warn('⚠ Largest component below 95% — inspect window.safeRoutingComponents.components for gap locations');
                }
                window.safeRoutingComponents = after;
                window.safeRoutingComponentsBeforeTransfers = { count: before.count, largestPercent: before.largestPercent };
            }
        } catch (err) {
            console.error('✗ Graph building failed:', err);
        }
    }).catch(function (err) {
        console.error('✗ Safe routing data loading failed:', err);
    });
}

document.addEventListener('DOMContentLoaded', initSafeRouting);
