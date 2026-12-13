// ============================================================================
// MAP TAP SHEET — single tap on an empty map area opens a bottom sheet:
//   🧭 Cómo llegar hasta aquí · 📍 ¿Qué hay aquí? · ➕ Añadir dato aquí
// Long-press / right-click (report menu), marker popups, pan and pinch are untouched.
// Loaded after map.js, education-layers.js and user-reports.js.
// ============================================================================

var TAP_MOVE_TOLERANCE_PX = 10;   // a press that moves more than this is a drag, not a tap
var TAP_MAX_PRESS_MS = 500;       // longer presses are long-presses (report menu)
var TAP_OPEN_DELAY_MS = 300;      // wait so a double-tap zoom doesn't open the sheet
var TAP_NEARBY_M = 40;            // "¿Qué hay aquí?" radius for visible layer items
var TAP_GEOCODE_TIMEOUT_MS = 10000;

var _tapSheet = null;             // { latlng, marker, point }
var _tapGeoCache = null;          // last reverse-geocode result { key, address }
var _tapPopupOpen = 0;

// ---------- "¿Qué hay aquí?" ----------

// Visible layer groups to search, with a label used when an item has no name
function tapNearbySources() {
    var list = [];
    function add(group, label) { if (group) list.push({ group: group, label: label }); }
    if (typeof bikesParkingLayer !== 'undefined') add(bikesParkingLayer, '🅿️ Aparcamiento de bicis');
    if (typeof busLayer !== 'undefined') add(busLayer, '🚏 Parada de autobús');
    if (typeof schoolsLayer !== 'undefined') add(schoolsLayer, '🏫 Colegio');
    if (typeof educacionInfantilLayer !== 'undefined') add(educacionInfantilLayer, '🧸 Educación infantil');
    if (typeof institutosPublicosLayer !== 'undefined') add(institutosPublicosLayer, '🎓 Instituto');
    if (typeof urLayers !== 'undefined') {
        Object.keys(urLayers).forEach(function (k) { add(urLayers[k], '📌 Reporte'); });
    }
    if (typeof reimaginacionesLayer !== 'undefined') add(reimaginacionesLayer, '🎨 Reimagina Gijón');
    return list;
}

// Text for a map item: "<layer label>: <feature name>", else the title of its popup
// (read with a regex, so photos in report popups are not loaded), else the layer label
function tapItemText(layer, label) {
    var p = layer.feature && layer.feature.properties;
    if (p && (p.name || p.nombre)) return label + ': ' + (p.name || p.nombre);
    var popup = layer.getPopup && layer.getPopup();
    var html = popup && popup.getContent();
    if (typeof html === 'string') {
        var m = html.match(/class="(?:ur-popup-title|education-popup-title|popup-title)"[^>]*>([^<]+)</);
        if (m && m[1].trim()) return m[1].trim();
    }
    return label;
}

function tapFindNearby(latlng) {
    var found = [];
    tapNearbySources().forEach(function (src) {
        if (!map.hasLayer(src.group)) return; // visible layers only
        (function walk(layer) {
            if (layer.getLatLng) {
                var d = map.distance(latlng, layer.getLatLng());
                if (d <= TAP_NEARBY_M) found.push({ text: tapItemText(layer, src.label), d: d });
            } else if (layer.getLayers) {
                layer.getLayers().forEach(walk); // layer groups, GeoJSON, marker clusters
            }
        })(src.group);
    });
    found.sort(function (a, b) { return a.d - b.d; });
    return found;
}

function tapGeoKey(latlng) { return latlng.lat.toFixed(5) + ',' + latlng.lng.toFixed(5); }

function tapFormatAddress(data) {
    var a = data && data.address;
    if (!a) return data && data.display_name ? routeShortenName(data.display_name) : null;
    var street = a.road || a.pedestrian || a.footway || a.cycleway || a.path || a.square || null;
    var first = street ? street + (a.house_number ? ' ' + a.house_number : '') : (data.name || null);
    var area = a.neighbourhood || a.quarter || a.suburb || a.city_district || null;
    var parts = [first, area].filter(Boolean);
    return parts.length ? parts.join(', ') : (data.display_name ? routeShortenName(data.display_name) : null);
}

// One Nominatim request per tap at most; the last result is cached
function tapReverseGeocode(latlng) {
    var key = tapGeoKey(latlng);
    if (_tapGeoCache && _tapGeoCache.key === key) return Promise.resolve(_tapGeoCache.address);
    var url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=es'
        + '&lat=' + latlng.lat.toFixed(6) + '&lon=' + latlng.lng.toFixed(6);
    // Browsers don't allow setting User-Agent: the Referer (site origin) identifies the app
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TAP_GEOCODE_TIMEOUT_MS) : null;
    return fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (data) {
            var address = (data && !data.error) ? tapFormatAddress(data) : null;
            _tapGeoCache = { key: key, address: address };
            return address;
        })
        .catch(function (err) {
            clearTimeout(timer);
            console.warn('⚠ Reverse geocoding failed:', err.message);
            return null; // shown as "Sin dirección"
        });
}

function tapShowWhat() {
    if (!_tapSheet) return;
    var sheet = _tapSheet;
    var box = document.getElementById('tap-sheet-what');
    var btn = document.getElementById('tap-sheet-what-btn');
    btn.disabled = true; // one request per tap
    box.style.display = 'block';
    box.innerHTML = '<div class="tap-what-address">Buscando dirección…</div>';

    var nearby = tapFindNearby(sheet.latlng);
    tapReverseGeocode(sheet.latlng).then(function (address) {
        if (_tapSheet !== sheet) return; // sheet closed or reopened elsewhere
        sheet.address = address;
        box.innerHTML = '';
        var addr = document.createElement('div');
        addr.className = 'tap-what-address';
        addr.textContent = address || 'Sin dirección';
        box.appendChild(addr);
        if (nearby.length) {
            var ul = document.createElement('ul');
            nearby.slice(0, 12).forEach(function (it) {
                var li = document.createElement('li');
                li.textContent = it.text + ' (' + Math.round(it.d) + ' m)';
                ul.appendChild(li);
            });
            box.appendChild(ul);
        } else {
            var none = document.createElement('div');
            none.className = 'tap-what-none';
            none.textContent = 'Nada cerca en las capas visibles (' + TAP_NEARBY_M + ' m)';
            box.appendChild(none);
        }
    });
}

// ---------- "Cómo llegar hasta aquí" ----------

// Destination = tapped point; start = current location if available, else blank + focus.
// Opens the planner with the fields filled; does not calculate.
function tapPlanRouteTo(latlng, label) {
    routeClearFromMap(); // a route drawn to another destination no longer applies
    document.getElementById('route-comparison').style.display = 'none';
    routeToCoords = [latlng.lat, latlng.lng];
    document.getElementById('route-to-input').value = label;
    routeTogglePanel(true);

    var fromInput = document.getElementById('route-from-input');
    var noLocation = function () {
        routeFromCoords = null;
        fromInput.value = '';
        fromInput.focus();
    };
    if (!navigator.geolocation) { noLocation(); return; }
    fromInput.value = 'Localizando...';
    navigator.geolocation.getCurrentPosition(function (pos) {
        if (typeof gpsAccuracyShow === 'function') gpsAccuracyShow(pos.coords.accuracy);
        routeFromCoords = [pos.coords.latitude, pos.coords.longitude];
        fromInput.value = 'Mi ubicación';
    }, noLocation, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
}

// ---------- sheet ----------

function tapSheetClose() {
    if (!_tapSheet) return;
    if (_tapSheet.marker) map.removeLayer(_tapSheet.marker);
    _tapSheet = null;
    var sheet = document.getElementById('tap-sheet');
    var backdrop = document.getElementById('tap-sheet-backdrop');
    if (backdrop) backdrop.remove();
    if (sheet) sheet.remove();
}

function tapSheetOpen(latlng, containerPoint) {
    tapSheetClose();
    var navigating = !!(window.navigationState && window.navigationState.active);

    _tapSheet = {
        latlng: latlng,
        point: containerPoint,
        marker: L.circleMarker(latlng, { radius: 7, color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1, interactive: false }).addTo(map)
    };

    var backdrop = document.createElement('div');
    backdrop.id = 'tap-sheet-backdrop';
    backdrop.addEventListener('click', tapSheetClose);
    document.body.appendChild(backdrop);

    var sheet = document.createElement('div');
    sheet.id = 'tap-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.innerHTML =
        '<div class="tap-sheet-head"><span class="tap-sheet-coords">'
        + latlng.lat.toFixed(5) + ', ' + latlng.lng.toFixed(5) + '</span>'
        + '<button id="tap-sheet-close" title="Cerrar">×</button></div>'
        + (navigating ? '' :
            '<button class="tap-sheet-opt" id="tap-sheet-route-btn">🧭 Cómo llegar hasta aquí</button>'
            + '<button class="tap-sheet-opt" id="tap-sheet-what-btn">📍 ¿Qué hay aquí?</button>'
            + '<div id="tap-sheet-what" style="display:none"></div>')
        + '<button class="tap-sheet-opt" id="tap-sheet-add-btn">➕ Añadir dato aquí</button>';
    document.body.appendChild(sheet);
    requestAnimationFrame(function () { sheet.classList.add('open'); });

    document.getElementById('tap-sheet-close').addEventListener('click', tapSheetClose);
    if (!navigating) {
        document.getElementById('tap-sheet-route-btn').addEventListener('click', function () {
            var s = _tapSheet;
            var label = (s.address) || (_tapGeoCache && _tapGeoCache.key === tapGeoKey(s.latlng) && _tapGeoCache.address)
                || ('Punto del mapa (' + s.latlng.lat.toFixed(5) + ', ' + s.latlng.lng.toFixed(5) + ')');
            tapSheetClose();
            tapPlanRouteTo(s.latlng, label);
        });
        document.getElementById('tap-sheet-what-btn').addEventListener('click', tapShowWhat);
    }
    document.getElementById('tap-sheet-add-btn').addEventListener('click', function (e) {
        var s = _tapSheet;
        tapSheetClose();
        e.stopPropagation(); // the report menu closes on the next document click
        // Reuse the long-press report menu, positioned at the tapped point
        var rect = map.getContainer().getBoundingClientRect();
        urShowMenu(s.latlng, { originalEvent: { clientX: rect.left + s.point.x, clientY: rect.top + s.point.y } });
    });
}

// ---------- tap detection ----------

// True if the tapped DOM element belongs to a map layer that handles taps itself
// (a popup or click listener: bike lanes, bus routes, air-quality circles…).
// Plain layers such as the drawn route line don't block the sheet.
function tapLayerHandlesClick(target) {
    var layer = target && map._targets && map._targets[L.Util.stamp(target)];
    var seen = 0;
    while (layer && layer !== map && seen++ < 5) {
        if ((layer.getPopup && layer.getPopup()) || (layer.listens && layer.listens('click'))) return true;
        var parents = layer._eventParents ? Object.keys(layer._eventParents).map(function (k) { return layer._eventParents[k]; }) : [];
        layer = parents[0];
    }
    return false;
}

(function () {
    var el = map.getContainer();
    var press = null;          // current primary press
    var active = {};           // pointerId → true (detects pinch)
    var pending = null;        // delayed open (cancelled by double-tap)

    function blocked() {
        return _tapPopupOpen > 0 || !!_tapSheet || !!document.getElementById('ur-context-menu');
    }

    el.addEventListener('pointerdown', function (e) {
        active[e.pointerId] = true;
        var multi = Object.keys(active).length > 1;
        if (multi && press) press.multi = true;
        if (e.isPrimary) {
            press = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false, multi: multi, ctx: false, blocked: blocked() };
        }
    }, true);
    el.addEventListener('pointermove', function (e) {
        if (press && e.isPrimary && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_MOVE_TOLERANCE_PX) press.moved = true;
    }, true);
    window.addEventListener('pointerup', function (e) {
        delete active[e.pointerId];
        if (press && e.isPrimary) press.duration = Date.now() - press.t;
    }, true);
    window.addEventListener('pointercancel', function (e) { delete active[e.pointerId]; if (press) press.moved = true; }, true);

    map.on('popupopen', function () { _tapPopupOpen++; });
    map.on('popupclose', function () { _tapPopupOpen = Math.max(0, _tapPopupOpen - 1); });
    map.on('contextmenu', function () { if (press) press.ctx = true; clearTimeout(pending); });
    // Not movestart: navigation pans the map on every GPS fix
    map.on('dblclick zoomstart', function () { clearTimeout(pending); pending = null; });

    map.on('click', function (e) {
        var p = press;
        if (!p || p.moved || p.multi || p.ctx || p.blocked) return;
        if ((p.duration || 0) > TAP_MAX_PRESS_MS) return;
        var target = e.originalEvent && e.originalEvent.target;
        if (target && target.closest) {
            if (target.closest('.leaflet-marker-icon, .leaflet-popup, .leaflet-control, .marker-cluster')) return;
            if (target.closest('.leaflet-interactive') && tapLayerHandlesClick(target)) return;
        }
        var latlng = e.latlng, point = e.containerPoint;
        clearTimeout(pending);
        pending = setTimeout(function () {
            pending = null;
            if (!_tapSheet && !document.getElementById('ur-context-menu')) tapSheetOpen(latlng, point);
        }, TAP_OPEN_DELAY_MS);
    });

    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') tapSheetClose(); });
})();

console.log('✓ Map tap menu loaded');
