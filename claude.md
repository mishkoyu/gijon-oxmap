# Gijón Sustainable Transport Advocacy Map

## Project Overview

A web-based interactive mapping platform for sustainable transport advocacy in Gijón, Spain. Created by an NGO to visualize cycling infrastructure, public transport, air quality, and enable citizen reporting across 11 report types (illegal parking, scooter obstructions, potholes, accidents, speed measurements, infrastructure proposals, and more). Also features a crowdsourced urban design tool ("Reimagina Gijón") and public school layers.

**Live URLs:**
- Frontend: https://gijon-oxmap.onrender.com
- Backend API: https://oxmap-backend.onrender.com
- Django Admin: https://oxmap-backend.onrender.com/admin/

**Repositories:**
- Frontend: https://github.com/mishkoyu/gijon-oxmap
- Backend: https://github.com/mishkoyu/oxmap-backend

---

## Tech Stack

### Frontend
- **Leaflet.js** - Interactive mapping library
- **OpenStreetMap** - Base map tiles
- **Vanilla JavaScript** - No framework, pure JS
- **HTML/CSS** - Responsive design
- **Cloudinary** - Photo storage (cloud: `dqowkswsh`, preset: `ml_default`)
- **Deployed on:** Render (static site, auto-deploys from GitHub)

### Backend
- **Django 6.0.3** - Python web framework (requires Python 3.12+)
- **Django REST Framework** - API endpoints
- **PostgreSQL** - Production database (Render free tier, 90-day limit)
- **SQLite** - Local development database
- **Gunicorn** - WSGI server
- **WhiteNoise** - Static file serving
- **django-cors-headers** - CORS handling
- **Deployed on:** Render (web service, auto-deploys from GitHub)

### Data Sources
- **OpenStreetMap Overpass API** - Bus routes and stops; street/footway network for safe routing (exported offline to `data/network/` by `scripts/export-network.py`, never queried at page load)
- **Gijón Government APIs** - Air quality data, cycling infrastructure
- **IQAir API** - Comparative air quality data
- **Manual GeoJSON files** - Curated datasets for schools, parking

---

## Key Architecture Decisions

### Frontend Architecture

**No Build Process:**
- All vanilla JS, no bundler
- Files loaded directly in HTML
- Keeps deployment simple for non-technical maintainers

**Mobile-First Design:**
- Primary use case: citizens reporting issues from phones on the street
- Collapsible panels on mobile (bottom-left buttons)
- Desktop: left sidebar with OpenStreetMap-style controls

**Data Loading:**
- GeoJSON files fetched at page load
- Air quality API called live on each page load
- No caching to ensure fresh pollution data

**Map Structure:**
- Base Leaflet map with OSM tiles
- Multiple togglable layers (checkboxes in control panel)
- Custom icons and styling for each layer type

### Backend Architecture

**Database Models:**
```python
# reports/models.py - UserReport (primary model)
report_type: CharField  # parking, scooter_parking, pothole, accident, other,
                        # speed, suggestion, new_bike_parking, new_bike_lane,
                        # new_senda, new_urban_furniture
status: CharField       # pending, verified, in_progress, resolved, rejected
latitude: DecimalField(max_digits=9, decimal_places=6)
longitude: DecimalField(max_digits=9, decimal_places=6)
location_blurred: BooleanField  # True for accident reports (privacy)
photo_url: URLField(max_length=500, blank=True)
comment: TextField(max_length=500, blank=True)
type_specific_data: JSONField   # varies by report_type
email: EmailField(blank=True)
wants_updates: BooleanField
created_at: DateTimeField(auto_now_add=True)
status_updated_at: DateTimeField
resolved_at: DateTimeField(null=True)
ip_address: GenericIPAddressField(null=True, blank=True)
vote_count: IntegerField(default=0)  # suggestions only

# reports/models.py - Reimaginacion (crowdsourced urban design)
latitude, longitude, address, space_type
before_photo_url, title, description
creator_name, creator_email
created_at, updated_at

# reports/models.py - ReimaginacionVariant
reimaginacion: ForeignKey(Reimaginacion)
after_photo_url, description
creator_name, creator_email
likes_count, is_deleted, deleted_at
created_at

# reports/models.py - ReimaginacionVariantLike
variant: ForeignKey(ReimaginacionVariant)
ip_address (unique_together with variant)
created_at

# reports/models.py - ReimaginacionDeletionToken
variant: OneToOneField(ReimaginacionVariant)
token (64 char, unique)
expires_at (48h), used: BooleanField
created_at

# reports/models.py - UserFeedback
type, description, screenshot_url
browser_info, page_url, map_lat, map_lng, map_zoom
email (optional)
status: new → reviewing → planned → in_progress → completed → wont_fix → duplicate
priority: low/medium/high/critical
created_at

# reports/models.py - IrregularParking (legacy, kept for data)
latitude, longitude, photo_url, comment, created_at, ip_address
```

**API Design:**
- RESTful endpoints via Django REST Framework
- No authentication (prototype phase - planned for later)
- Rate limiting: 5 reports per hour per IP, 3/hour for feedback
- Geographic validation: coordinates must be within Gijón bounds
  - Latitude: 43.47 to 43.58
  - Longitude: -5.73 to -5.58

**CORS Configuration:**
- Allows requests from frontend domain only
- Configured in `settings.py` (NOT environment variables)
- CORS middleware positioned SECOND in middleware stack (critical!)

**Photo Storage:**
- Frontend uploads directly to Cloudinary
- Backend only stores the resulting URL
- No file handling on backend server
- Cloudinary provides CDN delivery

---

## Features Built

### 1. Cycling Infrastructure Layers

**Carriles Bici (Bike Lanes):**
- Solid blue lines (#2563eb)
- 35 route features
- Source: Gijón government GeoJSON

**Sendas Ciclables (Shared Cycling Paths):**
- Dashed green lines (#10b981)
- 16 features
- File: `red-de-sendas-ciclables.geojson`

**Ciclocarriles (Shared Lane Markings):**
- Dash-dot amber lines (#f59e0b)
- 13 features
- File: `red-de-ciclocarriles.geojson`

**Aparcamientos para Bicicletas (Bike Parking):**
- Purple 🅿️ markers
- 189 locations
- File: `aparcamientos-para-bicicletas.geojson`
- Unchecked by default (visual clutter reduction)

### 2. Public Transport Integration

**Bus Stops:**
- 529 stops with line information
- 🚌 emoji markers
- File: `bus-stops.geojson`
- Popups show all lines serving that stop
- Clickable line buttons to highlight routes

**Bus Routes:**
- 49 routes across 25 unique lines
- File: `gijon-bus-routes.geojson`
- Color-coded by line
- Offset rendering for parallel routes (prevents visual overlap)
- Lines: B1, L1, L2, L4, L6, L10, L12, L14, L15, L16, L20, L21, L24, L25, L34, L35, L36, L-2, L-6, L-18, AG1, GA1, GO2, OG2, VAC-160

**Line Selector Panel:**
- "Mostrar todas" button to reset highlighting
- Individual line buttons to highlight specific route

### 3. Air Quality Monitoring

**Gijón Municipal Stations:**
- Live data from government API
- Circle markers with color-coded quality levels
- Shows NO2, PM10, PM2.5 measurements

**IQAir Comparative Data:**
- Shows city-wide average for context
- Purple border on markers (#6366f1)

### 4. Places of Interest

**Public Schools - EDUCACIÓN PÚBLICA (sub-collapsible section):**
- Educación Infantil (0-6): 16 schools — File: `eei_data.json`
- Colegios Públicos (6-12): 12 schools
- Institutos Públicos (12-18): 12 schools — File: `institutos.json`
- Advocacy tool for "Safe Routes to School" campaigns

### 5. Citizen Reports (11 types)

**Submission Flow:**
1. Right-click (desktop) or long-press (mobile) on map
2. Context menu appears with sections: INCIDENCIAS / MEDICIONES / INFRAESTRUCTURA / PROPUESTAS / REIMAGINA GIJÓN
3. Select report type → type-specific modal form opens
4. Photo uploads to Cloudinary (required for incidencias, optional for others)
5. Data submits to `/api/user-reports/` backend API
6. Success toast + marker appears on map in the correct layer

**Report Types:**
| Type | Icon | Section | Notes |
|------|------|---------|-------|
| `parking` | 🚗 | INCIDENCIAS | Blocking type, duration, plate |
| `scooter_parking` | 🛴 | INCIDENCIAS | Company, count, frequency |
| `pothole` | 🕳️ | INCIDENCIAS | Surface, severity, width |
| `accident` | ⚠️ | INCIDENCIAS | Date/time, severity, vehicles — location blurred |
| `other` | ➕ | INCIDENCIAS | Free-form |
| `speed` | 📊 | MEDICIONES | Speed, time of day (auto-detected), road type |
| `suggestion` | 💡 | PROPUESTAS | Votable (cookie-based dedup, 365-day) |
| `new_bike_parking` | 🅿️ | INFRAESTRUCTURA | Capacity, type, urgency |
| `new_bike_lane` | 🛣️ | INFRAESTRUCTURA | Lane type, length, condition |
| `new_senda` | 🌳 | INFRAESTRUCTURA | Path type, length, condition |
| `new_urban_furniture` | 🚧 | INFRAESTRUCTURA | Furniture type, quantity, urgency |

**Map Display:**
- 11 separate Leaflet layer groups (`urLayers` object)
- Status-based marker color: red (<24h pending), orange (<3d), yellow (older), green (verified), amber (in_progress), gray (resolved)
- Layer panel: collapsible sections + collapsible status legend
- Count badges per type, section totals in collapsed headers

### 6. Reimagina Gijón (Crowdsourced Urban Design)

**Concept:** Users upload before/after images showing how a public space could be transformed. Other users can add alternative visions to the same location. Community votes on individual visions.

**Submission Flow:**
1. Right-click map → "Reimagina este espacio" in REIMAGINA GIJÓN section
2. Form: space type (dropdown), before photo, after photo, title, description, name/email (optional)
3. Submitted entry appears on map as 🎨 marker
4. Other users click marker → view gallery → "Añadir mi visión" button
5. Variant form: can download original before photo, upload new vision
6. Gallery: large before/after slider (drag to compare) + variants sidebar

**Gallery UI:**
- Large slider occupying most of screen (~70% width)
- Original photo always in background; selected variant overlaid
- Drag handle to reveal before/after
- Right sidebar: scrollable variant thumbnails with creator name + description
- Click thumbnail → slider updates to show that variant
- Like button per variant (IP-based, no login required)
- Description + creator name below slider updates with selection

**Space Types (for filtering):**
`parking_lot`, `street`, `plaza`, `park`, `building`, `other`

**Anonymous Deletion:**
- Token stored in browser localStorage on upload
- Can delete own variant from same device/browser
- Token expires 48 hours after creation

**Layer Panel:** PROPUESTAS CIUDADANAS > Reimagina Gijón (🎨)

**Files:**
- Frontend: `reimagina-form.js`, `reimaginaciones-layer.js`
- Backend models: `Reimaginacion`, `ReimaginacionVariant`, `ReimaginacionVariantLike`, `ReimaginacionDeletionToken`

**API Endpoints:**
```
GET    /api/reimaginaciones/                          List all (filter ?space_type=)
POST   /api/reimaginaciones/                          Create with before + first variant
GET    /api/reimaginaciones/{id}/                     Detail with variants
GET    /api/reimaginaciones/{id}/variants/            Active variants only
POST   /api/reimaginaciones/{id}/add-variant/         Add new variant
POST   /api/reimaginacion-variants/{id}/like/         Like a variant
POST   /api/reimaginacion-variants/{id}/unlike/       Unlike a variant
DELETE /api/reimaginacion-variants/{id}/delete-with-token/  Soft delete (anonymous)
```

### 7. Feedback System

**Concept:** 💬 button on map allows users to report bugs, suggest features, or give general feedback about the app itself.

**Form Fields:**
- Type (dropdown): bug, feature request, data issue, general
- Description (2000 chars)
- Screenshot (optional, Cloudinary upload)
- Email (optional)
- Auto-captures: browser info, page URL, map lat/lng/zoom

**Backend:** `UserFeedback` model with status/priority tracking
- Status: new → reviewing → planned → in_progress → completed → wont_fix → duplicate
- Priority: low/medium/high/critical
- Admin with bulk actions and filters
- Rate limit: 3/hour per IP

**Files:** `feedback.js`

### 8. Responsive UI Controls

**Mobile (< 768px):**
- Panels hidden by default
- Bottom-left circular buttons (50px): [≡] Layers, [i] Legend, [📍] Location, [💬] Feedback
- Panels slide up from bottom (max-height 60vh)

**Desktop (≥ 768px):**
- Left sidebar with square buttons (40px)
- Panels slide in from left
- Toggle behavior

**Geolocation Feature:**
- Blue dot marker at user's position
- High accuracy mode (GPS on mobile)
- Pans to user location at zoom 17

### 9. Live Navigation (Track 1)

**Concept:** After a route is calculated in the 🧭 "Cómo llegar" panel (safe, fastest or walk), "▶ Iniciar navegación" gives live guidance with the phone mounted on the bike. It only reads `route.coordinates` (`[lon, lat]`), so it does not depend on whether the route came from the safe-routing graph or GraphHopper. Routing, graph building and scoring are untouched.

**How it works (all in `map.js`, section "LIVE NAVIGATION"):**
- `navigator.geolocation.watchPosition` (high accuracy) moves a purple "you are here" marker. The map follows the user, centred slightly ahead along the route. Following pauses for 10 s after the user drags the map.
- `navSnap()` snaps the position to the nearest point on the route *segments*. Remaining distance is summed along the route. ETA uses 15 km/h, or the measured speed over the last 30 s if it is above 3 km/h. The completed part is drawn grey.
- `navDetectTurns()` runs once per route. A turn is a net bearing change above 30°, with vertices within ~20 m grouped into one turn. Right is 30–150°, left is -30 to -150°, and beyond ±150° is "Da la vuelta". Distances are rounded to 10 m under 100 m and to 50 m otherwise. Turns are approximate, with no street names.
- Off-route means more than 40 m from the route for 5 s in a row. It then recalculates from the current position with the same route type (`calculateSafeRoute` / `routeFetchGraphHopper`), at most once every 20 s. On failure it keeps the old route and shows "No se pudo recalcular".
- Arrival is within 25 m of the destination or of the route end. It shows "Has llegado" and stops automatically.
- Screen Wake Lock is requested on start and again when the page becomes visible. It is silently skipped if unsupported.
- "■ Detener" clears the watcher, wake lock, marker and grey overlay. The drawn route stays on the map.

**State:** `window.navigationState = {active, routeType, destination}`. The drawn route layer is `window.currentRoutePolyline`, and the displayed route is `_routeDisplayed = {route, type}`, set in `routeSwitchDisplay()` and the walk branch of `routeCalculate()`.

**Markup:** `#nav-card` is a top-level element, no longer inside `#route-panel`. It holds `#nav-top` (`#nav-step-dist` + `#nav-instruction`) and `#nav-bottom` (`#nav-stats` with `#nav-remaining`/`#nav-eta`, `#nav-status`, `#nav-stop-btn`). The `#nav-start-btn` button lives inside `#route-result`, so it is only visible when a route is shown.

**Layout during navigation (v0.10):**
- `navShowCard(true)` adds `body.navigating`, which hides `#route-panel`, `#search-bar` and `.map-header`. `routeTogglePanel(true)` is ignored while that class is set, so the planner can't reopen. `navShowCard(false)` (on Detener, or 4 s after "Has llegado") removes the class and reopens the planner with the route.
- **Mobile (≤ 768 px):**
  - `#nav-top` is a fixed strip at the top, max 110 px. The instruction is 19 px bold, clamped to 2 lines, with the "En 250 m" distance on the right.
  - The strip has a 6 px left border: yellow when `#nav-card.turn` (the text mentions izquierda/derecha/vuelta/rotonda/Empuja/Gira, set in `navSetInstruction()`), otherwise grey.
  - `#nav-bottom` is a fixed 56 px bar: km · min · status · Detener.
  - `#map-controls` (the round buttons) are hidden during navigation, and the "Norte arriba" toggle moves to 68 px from the bottom.
  - Both use `env(safe-area-inset-*)`.
  - Measured at 390×844: the strip is 64 px and the bar 56 px, 14.2% of the screen.
- **Desktop:** the same card as before, placed top-left where the search bar was. The planner, search and header are hidden.

**Requires HTTPS** for geolocation on phones (works on the Render site and on `localhost`).

**Heading-up rotation (v0.5):**
- Uses **Leaflet.Rotate**, pinned to `leaflet-rotate@0.6.2` (unpkg), loaded right after Leaflet. `map.js` detects it with `MAP_ROTATE_SUPPORTED`. If it is detected, the map is created with `rotate: true`. Every user rotation gesture and control is off (`rotateControl`, `touchRotate`, `touchPitch`, `shiftKeyRotate`, `pitchDrag`, `compassBearing`). `pitchDrag` would otherwise take over right-drag and clash with the right-click report menu. So the map only rotates during navigation.
- **Fallback:** if the plugin fails to load, it logs a warning, the toggle is hidden and navigation runs north-up.
- **Heading source** (`navUpdateHeading`): GPS `coords.heading` when speed is above 2 km/h. Otherwise it uses the bearing from the last "anchor" fix once the user is at least 5 m away from it. Anchors older than 15 s are reset, so slow GPS drift while stopped never rotates the map. If neither applies, the last heading is kept. A low-pass filter (α 0.4) moves along the shortest arc to handle 359°→0°. Bearing changes under 3° are ignored. Map bearing = `360 − heading`. There is no compass/DeviceOrientation, by design.
- **Follow** (`navFollow`): heading-up rotates the map, then places the user 20% of the screen height below the centre. North-up keeps the "midpoint 60 m ahead along the route" centring. A drag or pinch/zoom pauses follow for 10 s, and `navTick` re-centres when the pause ends.
- **Toggle:** `#nav-heading-toggle` sits at the bottom centre, outside `#map`, so it never rotates. It reads "🧭 Norte arriba" or "🚴 Dirección de marcha". Heading-up is the default on start. Stopping navigation resets the bearing to 0.
- UI panels (search, layers, legend, nav card) live outside `#map`, and Leaflet controls and markers stay upright, so only the tiles and vectors rotate. The user marker is not rotated.

**Street-name instructions (v0.8):**
- Every route object can carry `steps: [{text, distance, startIdx, endIdx, sign, streetName}]`, where the indices point into `route.coordinates`.
- **Fast/walk route:** `routeFetchGraphHopper()` sends `instructions=true&locale=es` and maps `paths[0].instructions` as-is: `interval` becomes `startIdx`/`endIdx`, and `street_name` becomes `streetName`. GraphHopper's Spanish text is never translated or rewritten. If a response has no instructions, a warning is logged.
- **Safe route:** graph edges now carry `name` (the source feature's `name`, or `null`) next to `type`. Dismount edges have `name: null`. `safeRoutingBuildSteps(nodePath, coords)` is called from `calculateSafeRoute()`.
  - It groups consecutive edges with the same name, or the same type when unnamed. A dismount is always its own step.
  - Text forms:
    - "Sigue por Calle X, 200 m"
    - "Gira a la izquierda/derecha en Calle X, sigue 200 m" (bearing change > 30°, measured over the last/first ~10 m of the two steps)
    - "Da la vuelta y sigue por …" (beyond ±150°)
    - "Empuja la bici unos 16 m hasta el carril / la calle / la senda"
  - Unnamed fallbacks: "el carril bici" (bike edges, and OSM `highway=cycleway` footways), "el camino peatonal" (footway/path) and "la calle".
  - **Pavement names (v0.9):** an unnamed `footway`/`path` edge takes the name of the nearest named street within 15 m (`STEP_PAVEMENT_NAME_M`), measured from the edge midpoint. This uses a lazy 50 m grid over the named `streets.geojson` segments plus the named road features in the bike data (`safeRoutingNameIndex()` / `safeRoutingNearestStreetName()`). Borrowed names group with the street's own edges. Main roads (primary/secondary) aren't in the export, so pavements beside them can pick up a side-street name or none. At corners a pavement may briefly take the cross street's name.
  - **Clean-up (v0.9), applied after grouping and turn detection:**
    - Dismounts under 5 m (`STEP_MIN_DISMOUNT_M`) are dropped, and their distance is added to the step before.
    - Non-dismount steps under 15 m (`STEP_MIN_M`) are merged into the following step, which keeps the short step's turn if it had one. If the next step is a dismount or there is none, they merge into the previous step.
    - Neighbouring steps that end up with the same name are joined.
    - Dismounts of 5 m or more stay as their own step, so "no step under 15 m" applies to non-dismount steps.
    - GraphHopper steps are never reworded or merged.
  - A final "Llegada a tu destino" step (sign 4) is appended. Step distances are rounded to 10 m (min 10 m) under 100 m, to 50 m up to 1 km, then shown as "1,9 km".
- **Navigation:** `navPrepareRoute()` places each step by its distance along the route. `navNextInstruction()` picks the first step not yet passed (3 m tolerance). The card shows the distance on top (`#nav-step-dist`: "En 150 m" / "Ahora") and the step text below. Distances use the existing rounding. Routes without `steps` fall back to the bearing-based `navInstruction()`.
- **Data note:** sidewalks are separate unnamed OSM footways, and footways (weight 2) beat streets (weight 3), so safe routes mostly run on pavements. That is why pavements borrow street names. Emilio Tuya→Carlos III: "Sigue por Calle Doctor Aquilino Hurlé, 300 m" → "Gira a la izquierda en Calle Vicente Innerarity, sigue 60 m".

**GPS filter (v0.8, `navFilterFix()`):** only the position used for the marker, follow, progress, off-route and bearing is filtered. Routing is unaffected.
1. Fixes with `accuracy > 30 m` are ignored, and the last good fix is kept.
2. A fix implying more than 25 m/s (90 km/h) from the last accepted fix is ignored. After 3 such jumps in a row, the new location is accepted and smoothing restarts, so one bad accepted fix can't lock the filter.
3. Exponential smoothing with α 0.4 on lat/lon, plus an **anchor freeze (v0.9)**. The smoothed position always updates internally, but while an anchor is set the output stays at the anchor.
   - The first accepted fix (navigation start, or a filter restart after a jump) becomes the anchor immediately.
   - Unfreeze when the smoothed position is more than max(15 m, 3 × reported accuracy) from the anchor, or GPS `coords.speed` is above 2 km/h.
   - Re-freeze (new anchor = smoothed position) when GPS speed stays under 1 km/h for 2 s.
   - If the phone reports no speed, freezing never happens on speed. Only the distance rule applies, so riding then starts moving the marker after ~15 m (~5 s at 15 km/h).
   - Constants: `NAV_STOPPED_KMH`, `NAV_STOPPED_MS` (2000), `NAV_MOVING_KMH`, `NAV_UNFREEZE_MIN_M`, `NAV_UNFREEZE_ACC_MULT`.
4. The marker (`_nav.displayP`) is drawn on the nearest route point when the smoothed position is within 15 m of the route. Otherwise it uses the smoothed position. `_nav.lastFix.p` stays the smoothed, unsnapped position, which drives the off-route check and recalculation origin.
5. The heading anchor bearing uses the filtered position, keeping the 5 m minimum and 3° threshold. GPS `coords.heading` above 2 km/h is still source 1.
- **Weak-signal start (v0.13)**, which only applies until the first fix is accepted (`navOnPosition()` / `navStartWeak()`):
  - Fixes of 30 m or better start navigation at once, as before.
  - Fixes of 30–100 m (`NAV_START_MAX_ACCURACY_M`) are not used straight away, but the most accurate one is kept (`_nav.filter.startBest`). If no fix of 30 m or better has arrived after 8 s (`NAV_START_WAIT_MS`), navigation starts from that best fix. `navTick()` also does this, in case no new fix arrives after 8 s. Fixes worse than 100 m never start navigation, so the old "Buscando GPS…" / "Señal GPS débil…" wait remains.
  - After the start, the 30 m gate applies to every fix, as before. The weak-start fix is passed through `navFilterFix(pos, now, maxAcc)` with `maxAcc` 100, which is the only use of that argument.
  - While `_nav.weakStart` is set, the status (`navEvaluate()`) reads "Señal GPS débil, precisión X m", where X is the raw accuracy of the latest fix (`_nav.weakAcc`). "Fuera de ruta" takes priority.
  - The first fix of 30 m or better clears `weakStart` and resets the filter (smoothing, anchor, jump check). The marker then goes straight to the good fix. It does not smooth toward the weak position, and the jump check does not reject the correction.
  - The start point of the route is never moved. If the accepted fix is more than 40 m from the route, the normal off-route rule recalculates.
  - Console messages:
    - "▶ Navigation started on a weak GPS fix: accuracy X m, Y s after pressing start"
    - "GPS: first fix ≤ 30 m after a weak start …"
  - **Limitation:** after a weak start, later fixes over 30 m are still rejected. If the phone never reports 30 m or better, the position stays at the start fix until it does.
- Rejected counts are logged at most once a minute ("GPS: N fixes ignored in the last 60 s (accuracy > 30 m: a, jump > 90 km/h: b)") and once more on stop. If no fix has been accepted yet and some were rejected, the status reads "Señal GPS débil…".
- Constants `NAV_MAX_ACCURACY_M`, `NAV_MAX_JUMP_MS`, `NAV_JUMP_ACCEPT_AFTER`, `NAV_SMOOTH_ALPHA`, the freeze constants above and `NAV_DISPLAY_SNAP_M` are at the top of the LIVE NAVIGATION section.
- Measured in headless Chrome (v0.9):
  - Stationary with ±8 m noise for 60 s, with or without reported speed: marker movement 0 m, and the map never rotated.
  - Riding from stationary: the marker moves 1 s after movement starts when speed is reported, and after 5 s (21 m) without speed.
  - Riding a 300 m line with ±8 m noise: mean deviation went from 4.05 m (raw) to 2.14 m (smoothed), and to 0 m for the snapped marker.

**GPS accuracy readout (v0.11, display only):** `gpsAccuracyShow(acc)` (`map.js`, "LIVE NAVIGATION → UI") writes "Precisión N m" into every `.gps-acc` element.
- **Where:** `#nav-gps-acc` is a second line under `#nav-status` (both inside `#nav-status-wrap`) in the navigation bar, and `#route-gps-acc` sits under the "Desde" field in the planner. Both stay hidden until the first value arrives. The planner one keeps the last value after navigation stops, so it stays visible when the nav card is hidden.
- **Source:** the raw `coords.accuracy` of the most recent position, before any filtering. In navigation it's called at the top of `navOnPosition()`, before `navFilterFix()`, so fixes the 30 m gate rejects update it too. During planning, it's fed by `routeGetUserLocation()` (📍 next to "Desde" / "Mi ubicación"), the map 📍 button and "Cómo llegar hasta aquí" (`tap-menu.js`).
- **Colour (on the raw value):** ≤ 30 m green (`acc-good`), ≤ 50 m orange (`acc-mid`), above red (`acc-bad`). The number is rounded **up**, so a 30.4 m fix that the gate rejects reads "31 m", orange.
- Spanish `title` tooltip on both labels.
- It never feeds the filter, start logic, snapping or routing. `NAV_MAX_ACCURACY_M`, `navFilterFix()` and `safeRoutingSnapToNode()` are unchanged.
- **Measured in headless Chrome:**
  - Mobile 390×844: the strip is 64 px and the bar 56 px, still 14.2%. The label is 102×13 px under the status. It doesn't overlap the strip, the stats, "Norte arriba" (which ends 12 px above the bar) or "Detener".
  - Desktop: it is a line between the status and "Detener" in the card. No overlap.
  - Sequence 45 → 60 → 31 → 30.4 → 25 m: orange "45 m", red "60 m", orange "31 m", orange "31 m", then green "25 m" and navigation starts. The rejected count rose 17 → 26 while the label kept updating.
- **Pre-existing:** at 390 px the status column is ~100 px wide, so "Señal GPS débil…" is cut to "Señal GPS déb…". This is unchanged by v0.11.

### 9b. Map Tap Menu (v0.10)

**Concept:** a single tap on an empty map area opens a bottom sheet (`tap-menu.js`, loaded after `user-reports.js`). It offers, in order:
1. **🧭 Cómo llegar hasta aquí** (`tapPlanRouteTo`): clears any drawn route and sets `routeToCoords` and the "Hasta" field. The label is the cached address, or "Punto del mapa (lat, lon)". It opens the planner and fills "Desde" with the current location (`getCurrentPosition`, 8 s timeout). Without a location it leaves "Desde" blank and focuses it. It does not calculate.
2. **📍 ¿Qué hay aquí?** (`tapShowWhat`): one Nominatim `reverse` request per tap (zoom 18, `accept-language=es`, 10 s timeout). The last result is cached in `_tapGeoCache`. Browsers can't set User-Agent, so the Referer (site origin) identifies the app. It shows "street + number, neighbourhood", or "Sin dirección". It also lists items within 40 m from **visible** layers: bike parking, bus stops, schools/education, reports and Reimagina. Each item shows the feature name, else its popup title, else the layer label.
3. **➕ Añadir dato aquí**: closes the sheet and calls the existing `urShowMenu(latlng, …)` at the tapped point. The same menu and forms as long-press; no duplication.

**Sheet rules:**
- A blue dot marks the tapped point.
- It closes with × or a tap on the backdrop.
- During navigation it only offers "Añadir dato aquí".
- `navShowCard(true)` closes any open sheet.

**Tap detection (pointer events on the map container + Leaflet `click`):** the sheet does not open when:
- the press moved more than 10 px (a drag)
- more than one pointer was down (a pinch)
- the press lasted over 500 ms
- a `contextmenu` (long-press/right-click) fired
- a popup, the report menu or the sheet was open at pointer-down, so a tap that closes a popup only closes it
- the target is a marker, popup, control or cluster
- the target is a vector layer that has its own popup or click handler

Vector layers are looked up via `map._targets`. So bike lanes and bus routes open their own popup, while the plain route line still lets the sheet open. Opening waits 300 ms and is cancelled by `dblclick`/`zoomstart`, so double-tap zoom doesn't open it.

**Note:** before this there was no empty-map tap popup. The only one-button "Cómo llegar" popup is the search-result marker's, which is unchanged.

### 10. Safe Routing Network (Track 2 / Phase B)

**Concept:** The safe bike route ("🚴 Segura") runs A* (ngraph.path) over one connected graph. The graph merges the government bike infrastructure, OSM streets and OSM footways. The GraphHopper "⚡ Rápida" route does not use this graph.

**Static network data (no Overpass at page load):**
- `scripts/export-network.py` queries Overpass once for the Gijón bbox (43.47–43.58, -5.73 to -5.58). It retries 3× with backoff, and falls back to 4 tiles merged by way id. It writes:
  - `data/network/streets.geojson`: highway=residential, tertiary, unclassified, living_street, pedestrian, service
  - `data/network/footways.geojson`: highway=footway, path, cycleway
  - `data/network/manifest.json`: export date, feature counts, bbox
- Properties kept: `osm_id, highway, name, oneway, lanes, maxspeed, access, bicycle` (null when missing). **Since v0.19** streets also keep `motorroad` and `motorcar` (`KEEP_TAGS`); footways keep the old list (`FOOTWAY_TAGS`). `ACCESS_TAGS` (`motorroad, bicycle, access, motorcar, highway`) are the tags the banned-for-bikes rule reads.
- **Direction tags (v0.12), written only when present:** `oneway:bicycle`, `junction`, `cycleway`, `cycleway:left`, `cycleway:right`, `cycleway:both`, `cycleway:left:oneway`, `cycleway:right:oneway`, `cycleway:both:oneway`. The `opposite` / `opposite_lane` / `opposite_track` variants are values of these keys. The list is `DIRECTION_TAGS` in the script, and the manifest records every tag kept under `tags`.
- **Re-exported 2026-12-14** with these tags. `streets.geojson` is 3.3 MB (198 ways with `junction`) and `footways.geojson` 2.9 MB; the feature counts (8,093 / 8,030) are unchanged. `data/cycling-lanes.geojson` carries its own OSM `cycleway` / `junction` tags.
- On failure it exits with an error and leaves the existing files untouched. It uses the standard library only.
- **Run by hand** from the repo root (`python scripts/export-network.py`) and commit the output. There is no scheduled job. The first export (Dec 2026) has 8,093 street ways and 8,030 footway ways, about 6 MB uncompressed.
- **Main roads (v0.15, in the graph since v0.18):** `data/network/main-roads.geojson` holds highway=trunk, primary and secondary, with their `_link` variants, and **since v0.19 (re-exported 2026-12-15T13:27:49Z: 1,122 ways, 240 of them motorway/motorway_link)** also motorway and motorway_link, so map.js can see and refuse them. It keeps only `osm_id`, `highway`, `name` and `oneway`, plus `motorroad`, `bicycle`, `access` and `motorcar` since v0.19 (`MAIN_ROAD_TAGS`), plus the direction tags.
  - **To re-export with the v0.19 tags (by hand, from the repo root):** `python scripts/export-network.py --only streets,main-roads`. Footways are left untouched. Commit `data/network/streets.geojson`, `main-roads.geojson` and `manifest.json`.
  - `map.js` uses it to match ciclocarriles: their direction (v0.15) and, since v0.17, their road rating (main road or quiet street). Since v0.18 it is also the last layer of the safe-routing graph, as a last resort (see "Main roads in the graph (v0.18)" below).
  - `python scripts/export-network.py --only main-roads` fetches and writes just this file, leaving `streets.geojson` and `footways.geojson` alone. The manifest keeps the other files' entries and its `exported_at`, and records the new file with its own `exported_at`, `tags` and `use`. A plain run writes all three files.
  - **Exported 2026-12-14** (`exported_at` 2026-12-14T11:35:03Z): 882 ways (trunk 219, trunk_link 58, primary 292, primary_link 8, secondary 303, secondary_link 2), 254 KB. If the file is missing, the page logs one warning and matches ciclocarriles against streets only.

**Loading (`map.js`, section "SAFE ROUTING — Phase 1/2"):** `safeRoutingLoadResidential()` loads streets, `safeRoutingLoadPedestrian()` loads footways, and `safeRoutingLoadManifest()` logs the export date and counts. Bike infrastructure still comes from `routeLoadBikeInfra()` (`data/cycling-lanes.geojson`, `red-de-sendas-ciclables`, `red-de-ciclocarriles`).

**Graph (`safeRoutingBuildGraph(layers)`):**
- One call, with layers `[{features, type, weight}]`: bike 1, pedestrian 2 (footways), residential 3 (streets).
- Every vertex is snapped to a shared 5-decimal grid (~1 m) via `safeRoutingNodeKey()`, so lines meeting at a junction share a node. Node coordinates are the snapped values.
- **Path order (v0.9 fix):** ngraph.path's `find(start, end)` returns nodes destination-first. `safeRoutingFindPath()` reverses the result so `nodePath`, `route.coordinates` and `steps` run origin → destination. Before this fix, safe-route navigation said "Has llegado" right after starting, and turn directions were mirrored.
- **One-way (v0.12):** `safeRoutingDirection(props, edgeType)` decides which links a feature gets, and A* runs with `oriented: true`, so it only follows from→to links. Tag values are compared lowercase and trimmed.
  - **Pedestrian (footways) and dismount edges:** always two-way, since walking against a one-way street is fine. Footway `oneway` tags are ignored.
  - **Bike and residential edges:**
    - `oneway=yes|true|1` gives forward only.
    - `-1|reverse` gives reverse only.
    - Anything else, including `no`, gives both.
    - `junction=roundabout|circular` with no `oneway` tag counts as `oneway=yes`; `oneway=no` keeps it two-way.
  - **Legal bike contraflow:** the against-arrow link is still added, with `contraflow: true` in its data. It applies when any of these hold:
    - `oneway:bicycle=no`
    - `cycleway` / `cycleway:left|right|both` value starting with `opposite`
    - `cycleway:left|right|both:oneway=no`, or `=-1` on a forward one-way
  - **Not handled:** `oneway:bicycle=yes|-1` on a two-way street, which makes a street one-way for bikes only. There are none in Gijón's data.
  - `safeRoutingLinkBetween(graph, from, to)` returns the from→to link first and the reverse link only as a fallback. `safeRoutingScorePath()` uses it too, because the two directions of a segment can carry different data (a one-way street one way, a footway or contraflow link the other).
  - `safeRoutingComputeComponents()` still ignores direction. It reports weak connectivity, not whether every node can be reached by riding legally.
- **Two-way overrides for segregated lanes (v0.15):** `SAFE_ROUTING_TWO_WAY_OVERRIDES` in `map.js`, just above `safeRoutingBuildGraph()`, is keyed by the `@id` of a feature in `cycling-lanes.geojson`. It forces these ways two-way on the bike layer, without changing the data file:

  | Way | Name | OSM tag | Endpoints |
  |---|---|---|---|
  | way/1320700403 | Carril bici de Sanz Crespo | `oneway=yes` | 43.54057,-5.66612 → 43.54027,-5.66690 |
  | way/1445362821 | unnamed cycleway | `oneway=yes` | 43.53776,-5.70919 → 43.53758,-5.71072 |
  | way/293936756 | unnamed cycleway roundabout | `junction=roundabout` | closed loop at 43.53727,-5.68775 |

  - Delete an entry to go back to the OSM tag.
  - The two Avenida de José Manuel Palacio ways (way/4582928 and way/107137001, secondary roads with `cycleway=shared_lane`) are deliberately not listed, so they stay one-way.
  - The console logs "Two-way overrides applied: N of 3", and `window.safeRoutingTwoWayOverridesApplied` lists them.
  - Before the override, the roundabout and the unnamed way already had both links, and Sanz Crespo had 6 of 9 reverse links. These OSM cycleways are also in `footways.geojson`, whose links are always two-way. The override added 3 links.
- **Ciclocarril direction (v0.14), `safeRoutingMatchCiclocarriles(infra, streets, mainRoads)`:**
  - **Data:**
    - `red-de-ciclocarriles.geojson` has only `geo_point`, `tipo` (always "CICLO CARRIL") and `longitud_m`, so it has no direction field.
    - `data/cycling-lanes.geojson` is OSM data with no `tipo`. It is mostly `highway=cycleway|path`, plus 2 `secondary` road ways tagged `cycleway=shared_lane` on Avenida de José Manuel Palacio. `red-de-sendas-ciclables.geojson` has `layer` "SENDA CICLABLE".
    - Ciclocarriles are recognised by `tipo` (`safeRoutingIsCiclocarril()`). About 1.6 km of ciclocarril lies within 8 m of a `cycling-lanes` way.
  - **How it runs:** it is called in `initSafeRouting()` before the graph build, and only on a copy for the graph. `window.bikeInfrastructure` and the map layers keep the original features. The data files are unchanged.
  - **Matching:**
    - Each ciclocarril segment (consecutive vertex pair) is sampled every 10 m (`CICLOCARRIL_SAMPLE_M`).
    - Each point is matched to the nearest street segment within 8 m (`CICLOCARRIL_MATCH_M`) that runs within 30° of parallel (`CICLOCARRIL_MATCH_MAX_ANGLE`). Candidates come from `streets.geojson` plus the road ways inside the bike data.
    - That street's legal directions come from `safeRoutingDirection(props, 'residential')`, turned round when the lane is drawn against the street. The majority over the points wins.
    - Ties: one-way beats two-way. Opposite one-way directions tied count as two-way.
  - **Result on the lane:** the segment becomes a 2-point feature with `oneway` (`yes`/`-1`/null) and `oneway:bicycle=no` for contraflow streets. The graph build reads it with the same `safeRoutingDirection()`, and the links carry `ciclocarril: true`.
  - **Unmatched** segments stay two-way. Segregated lanes and sendas are untouched: they keep their own OSM tags, so they are two-way unless OSM tags them `oneway`.
  - **Diagnostics:** `window.safeRoutingCiclocarrilMatch` holds `{summary, segments}`, with each segment's `from`, `to`, `length`, `samplesMatched`/`samples`, `match`, `weak`, `oneway`, `street` and `osm_id`. The console prints one summary line.
  - **Result (Dec 2026 data):** 159 segments, 13,118 m.

    | Match | Segments | Metres |
    |---|---|---|
    | One-way | 69 | 7,070 |
    | Contraflow (Calle Los Andes) | 3 | 306 |
    | Two-way | 34 | 2,738 |
    | Unmatched, kept two-way | 53 | 3,004 |

  - **Weak matches:** 18 segments (3,831 m) took a direction even though fewer than half their points matched (`weak`). They are mostly lanes along main roads (primary/secondary), which are not in `streets.geojson`. Some took the direction of a side street or a service road, such as Parking Begoña (223 m from 1 of 22 points) or Calle Pintor Marola (516 m from 3 of 51).
  - **Why weak matches still get a direction:** requiring half the points to match left 705 m of riding against parallel one-way streets in the 55-route test, and 6.8 km of lane with no direction. Without that rule it is 0 m. A wrongly imposed direction only blocks a legal direction, so routes get longer but are never illegal.
  - **v0.15, main roads:**
    - Candidate roads now also include `main-roads.geojson`. Each segment records `source` (`street` / `bike-data` / `main-road`) and the matched `highway`.
    - Tested with an in-memory copy of the main roads around the ciclocarriles: 340 ways, from the OSM API because Overpass was down.

      | Match | v0.14 | With main roads |
      |---|---|---|
      | One-way | 69 segments, 7.07 km | 143 segments, 11.87 km |
      | Contraflow | 3, 0.31 km | 3, 0.31 km |
      | Two-way | 34, 2.74 km | 11, 0.94 km |
      | Unmatched | 53, 3.00 km | 2, 9 m (6 m near 43.53807,-5.67508; 3 m near 43.53721,-5.70030) |
      | Weak | 18, 3.83 km | 0 |

    - 101 segments (8.2 km) are matched to a main road.
    - Avenida de la Costa and Avenida de José Manuel Palacio are dual carriageways with a ciclocarril on each side. Each lane now follows its own carriageway. v0.14 had set the westbound José Manuel Palacio lane against its traffic, from a nearby residential part of the same street, and set the Avenida de la Costa lanes from side streets (Plaza de Europa, La Acerona, Parking Begoña).
- **Shared segments keep the cheaper link (v0.16).** ngraph keeps one link per `from→to`, and a second `addLink()` replaces its data. Before v0.16, a shared segment therefore took the data of whichever layer was loaded last (order: bike → footways → streets).
  - `addLinkKeepCheaper()` inside `safeRoutingBuildGraph()` now compares the costs (weight × distance) of the existing and the new link, and keeps the cheaper link's whole data object: type, name, `ciclocarril` and `contraflow` stay together, and nothing is merged. On a tie, the link already there stays.
  - Each direction is its own link, so a direction exists only if some layer made it legal. Examples:
    - A one-way bike link that coincides with a two-way footway keeps the footway's reverse link, which is legal on foot.
    - A one-way lane with no footway gets no reverse link.
  - The result no longer depends on the order the layers are loaded in, except for ties within one weight.
  - Console: "Link merge: N links added by more than one layer, cheaper link kept on M, type changed on K (vs last-loaded: …)". The stats are in `window.safeRoutingLinkMerge`.
  - **Dec 2026 data:** 7,359 shared links, the cheaper link kept on 6,864, and a type change on 6,742 (pedestrian→bike 6,514, residential→bike 108, residential→pedestrian 120). All 3,441 segments of `cycling-lanes.geojson` are now `bike`; before, only 132 were.
- OSM `highway=cycleway` ways are also in `footways.geojson`, as `pedestrian`. Where the same way is in `cycling-lanes.geojson` (254 of its 268 ways), the bike link wins. Cycleways that exist only in footways stay `pedestrian` and don't count as protected.
- **Road ratings (v0.17).** Only segregated lanes are protected. The rating is set per feature in `processFeatures()` inside `safeRoutingBuildGraph()`:

  | What | Edge type | Weight | Counts as protected |
  |---|---|---|---|
  | Segregated lanes (`cycling-lanes.geojson`) and sendas | `bike` | 1 | yes |
  | Ciclocarril on a quiet street (residential, tertiary, unclassified, living_street, service), on a two-way street, or unmatched | `residential` | 3 | no |
  | Busy main road (trunk/primary/secondary and `_link`), with or without a painted ciclocarril | `main` | `MAIN_ROAD_WEIGHT` (100,000) | no |
  | Footways (pavements) | `pedestrian` | 2 | no (unchanged) |

  - **Ciclocarril class:** `safeRoutingMatchCiclocarriles()` adds `road_class` (`main` / `quiet`) to each segment. It is the majority over the matched sample points, by whether the matched road's `highway` matches `MAIN_ROAD_HIGHWAY_RE`. A tie goes to `main`, and unmatched segments are `quiet`. The direction logic and its output are unchanged. Ciclocarril links keep `ciclocarril: true` and their one-way/contraflow links.
  - **Main roads in the graph:** these are the ciclocarril segments rated `main` and any non-pedestrian feature whose `highway` is a main road. Today that is the two Avenida de José Manuel Palacio ways in `cycling-lanes.geojson` (secondary, `cycleway=shared_lane`): 4 segments that used to be `bike`. Since v0.18 `main-roads.geojson` is in the graph too (next bullet).
  - **Why 100,000:** 1 m of main road costs more than the longest main-road-free route across Gijón (about 25 km of streets at weight 3 = 75,000). So A* only uses a main road when there is no other way, and then takes the fewest main-road metres. Floating-point totals stay far below precision limits (about 10⁹ for a long route).
  - **Transfers:** `safeRoutingAddTransfers()` still treats ciclocarril and `main` links from the bike data as lane nodes (transfer sources), so the transfer set is exactly as in v0.16 (8,130 transfers). Links from `main-roads.geojson` are handled separately (next bullet).
  - **Console:** the ciclocarril line ends with "rated as a main road N (M m), the rest as quiet streets". A new line reads "Road ratings: ciclocarril rated main road … m, ciclocarril rated quiet street … m, other main-road ways … m (weight 100000)". These metres use the graph's raw-degree edge distance. `window.safeRoutingRoadRatings` holds the same figures.
  - **Dec 2026 data:** 102 ciclocarril segments (8,445 m) rated main, 57 (4,673 m) rated quiet. In the graph that is 103 `main` + 71 `residential` ciclocarril links.
- **No safe route flag (v0.17).**
  - `safeRoutingScorePath()` returns `mainRoadDist` (ground metres, with cos(lat)), `noSafeRoute` (`mainRoadDist > 0`) and `mainRoadSegments`. `calculateSafeRoute()` copies `noSafeRoute` and `mainRoadDist` onto the route.
  - `safePercent` = `bike` metres / total metres (graph distance, as before), so a ciclocarril on a quiet street scores exactly like the street.
  - **Map:** green = segregated lane, orange = everything else, red (`#dc2626`) = main road. Consecutive runs now share their joining point, so there is no gap between colours.
  - **Planner:** `routeSetNoSafeFlag(route)` shows `#route-no-safe` above the result: "⚠️ No hay ruta segura para este trayecto", plus the main-road metres. The safe tab's label (`#safe-tab-label`) becomes "⚠️ Ruta menos segura" with its % and a 🔴 icon, and the result title reads the same. The ⚡ fast tab is unchanged. The flag is set by `routeSwitchDisplay()` for the safe route, stays while the fast tab is viewed, and is cleared by `routeClearFromMap()`.
  - The "?" route info text now says painted ciclocarriles count as the street and explains the flag.
  - Navigation code is unchanged. It still starts from the route type `'safe'`.
- **Main roads in the graph (v0.18).** `initSafeRouting()` passes `main-roads.geojson` to `safeRoutingBuildGraph()` as a fourth, last layer: `{type: 'main', weight: MAIN_ROAD_WEIGHT}`. The links carry `mainRoadFile: true`.
  - **Direction:** the same `safeRoutingDirection(props, 'main')` as streets. One-way is respected, `oneway=no` is two-way, roundabouts are one-way unless tagged otherwise, and bike contraflow tags apply. Contraflow links: 27 → 34.
  - **Shared segments:** `addLinkKeepCheaper()` as before. The layer is loaded last, and at 100,000 it can never win: 14 main-road links met an existing link (the two Palacio ways from the bike data, plus 10 shared with footways or streets), and the existing link stayed on all 14.
  - **Snapping:** the 1,897 nodes that only the main-road layer brings in are marked `node.data.mainOnly`, and `safeRoutingSnapToNode()` skips them. So start and end points snap exactly as in v0.17. Without this, 13 of the 300 scan trips would snap to a main-road node and 19 would be flagged instead of 9.
  - **Transfers:** `mainRoadFile` links give a node no class, so a main-road-only node is never a transfer source or landing point. `withinTwoHops()` ignores them, so the transfer set is identical to v0.17 (8,130, same pairs). 554 transfers touch a node that has a `main` link (230 before, all main-rated ciclocarril nodes); 396 of them touch a `main-roads.geojson` link, always at a node that is also on a street, footway or lane; 0 land on a main-road-only node. A dismount has the same weight (4) and 100 m penalty wherever it lands, so a transfer onto a main road is never cheaper than one onto a street.
  - **Transfers over a main-road segment:** 33 transfers join two nodes that a main-road link already joined. `graph.addLink()` replaced those 33 main-road links with the dismount (which is far cheaper), so walking the bike along those ≤25 m no longer counts as main road.
  - **Console:** "Main roads in graph: 3666 links added from main-roads.geojson (weight 100000), 1897 new nodes only on main roads; 14 main-road links met an existing link: existing (cheaper or equal) kept on 14, main road kept on 0 (all layers: cheaper link kept on 6874 of 7373 shared links)". `window.safeRoutingMainRoadLayer` holds the counts. The "Road ratings" line adds "main-roads.geojson 93592 m".
  - **Fast route:** `routeFetchGraphHopper()` never reads the safe-routing graph, so it cannot use these links.
- **Ways closed to bikes (v0.19).** `safeRoutingIsBannedForBikes(props)` (top of `map.js`). A way is banned when any of these holds:
  - `highway=motorway|motorway_link`
  - `motorroad=yes`
  - `bicycle=no`
  - `access=no` and `bicycle` is not `yes|designated|permissive|destination` (`BIKE_ALLOWED_RE`). `access=private`, `permit` and `destination` are **not** banned (decision 2026-12-15: banning `private` cut off the El Musel port and other areas).
  - its `name` is in `SAFE_ROUTING_BANNED_NAMES`. Today that is only "Autovía Oviedo - Gijón/Xixón (Autovía Industrial)" (AS-II): its trunk sections inside Gijón have **no** `motorroad`, `bicycle` or `access` tag in OSM (checked on Overpass, Dec 2026; some carry only `foot=no`), so the tag rule alone would leave them routable. Delete the entry to go back to tags only.
  - **Where it applies:** in `processFeatures()`, for the bike, street and main-road layers. A banned feature adds no node and no link, at any weight, in either direction. Footways are never banned (walking the bike is allowed even on a `bicycle=no` pavement), and other ways that share the banned way's nodes keep their links. Because banned ways add no nodes, they can't be snap targets or transfer landing points.
  - **Ciclocarril matching** gets the main roads without motorways, so ciclocarril direction and rating are unchanged (159 segments, one-way 143, two-way 11, unmatched 2, 102 rated main).
  - **Console:** "Closed to bikes (not in graph): N ways, M m, L links removed (residential … / main …)". L counts the per-direction links the ways would have added. `window.safeRoutingBanned` holds the counts.
  - **Route check:** `safeRoutingBannedMetres(nodePath)` sums the ground metres of a path ridden (not walked: pedestrian and dismount links don't count) on a segment of a banned way, using `window.safeRoutingBannedSegments` (node-id pairs). `calculateSafeRoute()` puts it on `route.bannedDist` and logs a console error if it is above 0. In every test it was 0.
  - **Effect (Dec 2026 data with the new tags):** 309 ways, 100 km, 2,125 links left out: 37 street ways (3.5 km: 23 `access=no`, 14 `bicycle=no`; mostly service roads and pedestrian streets, such as an `access=no` service road of Avenida de la Costa, Calle Claudio Alvargonzález and the `bicycle=no` stretches of Paseo del Muelle and Tránsito de las Ballenas) and 272 main-road ways (96.6 km: 240 motorway/motorway_link, 32 AS-II trunk sections). The street ways already carry `access`/`bicycle` in the committed data, so they are left out before any re-export.

**Connectivity diagnostic:** `safeRoutingComputeComponents()` runs after the build (BFS, ignoring direction). It logs the component count, the largest component's share, and the 5 smallest components with a sample lat/lon. The result is on `window.safeRoutingComponents` (`components` sorted largest first with `sample: [lat, lon]`, and `componentOf[nodeId]`).

**Status before Phase C (Dec 2026 export):** 86,629 nodes, 185,949 edges, 131 components, largest 97.1%. The government bike-lane geometry rarely shares vertices with OSM. Only 157 of 3,600 bike-edge nodes touched a street/footway node, and about 23% of bike nodes sat outside the main component.

### 11. Dismount Transfer Edges (Track 2 / Phase C)

**Concept:** Short "dismount" edges link bike-lane nodes to nearby street/footway nodes, so a safe route can walk the bike across a road to reach a lane instead of cycling a long detour. Built in `safeRoutingAddTransfers(graph)` (`map.js`, section "Phase C"), called in `initSafeRouting()` right after `safeRoutingBuildGraph()`.

**Constants (top of `map.js`, all tunable):**
- `TRANSFER_MAX_DISTANCE_M = 25`: search radius, and the max length of a transfer
- `TRANSFER_WEIGHT = 4`: cost per metre walked with the bike
- `TRANSFER_PENALTY_M = 100`: fixed cost per dismount, added in the A* `distance` function (`safeRoutingFindPath`), so the router doesn't cross roads just to save a few metres
- Next to the function: `TRANSFER_MAX_CANDIDATES = 2` (nearest candidates per bike node) and `TRANSFER_GRID_CELL_M = 50` (spatial grid cell)

**How it works:**
- Each node is classed by the edge types touching it, as a snapshot before any transfer is added. Street/footway nodes go into a 50 m grid. Each bike node checks the 3×3 cells around it, so no all-pairs comparison is needed.
- Candidates within 25 m are sorted by distance, and up to 2 are kept. A candidate is skipped if it is already within 2 edges of the bike node, transfers added earlier in the loop included.
- Each transfer is a bidirectional link `{type: 'dismount', weight: 4, distance: <real metres>, transfer: 'street'|'footway'}`. The `street` kind means the candidate touches a residential-layer edge.
- Bike, pedestrian and residential weights are unchanged.

**Route result:** `safeRoutingScorePath()` records `dismountSegments` (`[{index, from, to, distance}]`) and `transferCount`, and `calculateSafeRoute()` copies both onto the route object. Dismount segments count as **not protected** in the safe %, using the same formula as before. There is no UI for them yet. A "Empuja la bici" label is a later step.

**Diagnostics (console):** "Transfer edges added: N (bike→street: X, bike→footway: Y)", "Bike nodes with no transfer: Z of W", and components/largest % with the "was" values. If the largest is below 99%, the 10 biggest leftover components are listed with locations. Globals:
- `window.safeRoutingTransfers`: `[{fromId, toId, from: [lat, lon], to: [lat, lon], distance, kind}]`
- `window.safeRoutingComponents`: after transfers
- `window.safeRoutingComponentsBeforeTransfers`: `{count, largestPercent}`

**Status since v0.16:** the OSM lane nodes are now bike nodes (6,879, was 3,600), so the transfer step gives them transfers too.
- 8,130 transfers (bike→street 2,430, bike→footway 5,700), with 2,172 bike nodes getting none.
- 102 components, largest 98.5%. **Since v0.18** (main roads in the graph): 88,526 nodes, 204,406 links, still 8,130 transfers, **70 components, largest 99.1%**. **Since v0.19** (ways closed to bikes left out): 88,357 nodes, 204,026 links, 8,130 transfers, **83 components, largest 98.7%**.

**Status before v0.16 (Dec 2026 export):**
- 4,007 transfers (bike→street 741, bike→footway 3,266), all 25 m or shorter
- 1,095 of 3,600 bike nodes got no transfer, mostly because they were already within 2 edges of a candidate or had nothing within 25 m
- 112 components (was 131); largest **98.4%** (was 97.1%), so the 99% target is not reached yet
- The biggest leftovers are 93 nodes @ 43.48712,-5.72678 · 82 @ 43.47368,-5.60084 · 75 @ 43.53396,-5.68457 · 60 @ 43.51532,-5.68733 · 57 @ 43.57242,-5.73093 · 52 @ 43.471,-5.7101 · 50 @ 43.50734,-5.59281 · 37 @ 43.53381,-5.6806

**Effect on routes:**
- Example: from Camín de La Fombica onto the Carril bici de La Calzada, the route was 7.7 km at 52% safe. It is now 0.35 km at 96% safe, with one 16 m dismount.
- Across 141 tests from a street to a point 300–700 m along a lane, the median went from 0.65 km to 0.35 km. 18 more lanes became reachable that had no route at all before.
- Short urban routes such as Emilio Tuya→Carlos III and Ventura Álvarez Sala→Melquíades Álvarez are unchanged.
- Longer routes often change: in 34 of 40 random pairs the safe % rose, by 30 points on average. Some got up to ~2 km longer, because bike weight 1 against residential 3 now reaches the lanes.

---

## Layer Panel Organization

```
INFRAESTRUCTURA CICLISTA (collapsed)
  ☐ Carriles Bici Oficiales (35)
  ☐ Sendas Ciclables (16)
  ☐ Ciclocarriles (13)
  ☐ Aparcamientos de Bicis (189)

TRANSPORTE PÚBLICO (collapsed)
  ☐ Rutas de Autobús (49)
  ☐ Paradas de Autobús (529)

CALIDAD DEL AIRE (collapsed)
  ☐ Calidad del Aire Gijón
  ☐ IQAir Comparación

LUGARES DE INTERÉS (collapsed)
  ▶ EDUCACIÓN PÚBLICA (sub-collapsible)
    ☐ Educación Infantil (0-6) — 16
    ☐ Colegios Públicos (6-12) — 12
    ☐ Institutos Públicos (12-18) — 12

INCIDENCIAS (collapsed)
  ☐ Estacionamiento Irregular
  ☐ Aparcamiento Ocupado
  ☐ Baches
  ☐ Siniestros
  ☐ Otras Incidencias

MEDICIONES (collapsed)
  ☐ Velocidad de Vehículos

INFRAESTRUCTURA NUEVA (collapsed)
  ☐ Aparcamientos de Bicis
  ☐ Carriles Bici
  ☐ Sendas Ciclables
  ☐ Mobiliario Urbano

PROPUESTAS CIUDADANAS (collapsed)
  ☐ Sugerencias de Mejora
  ☐ Reimagina Gijón 🎨

ESTADO DE REPORTES (legend, collapsible)
  🔴 Reciente (<24h)
  🟠 Reciente (<3 días)
  🟡 Antiguo
  🟢 Verificado
  🟠 En progreso
  ⚫ Resuelto
```

---

## File Structure

### Frontend (`gijon-oxmap`)
```
gijon-oxmap/
├── index.html                  # Main page, all CSS/JS
├── map.js                      # Core map logic, routing + live navigation
├── user-reports.js             # Citizen reporting system (~2300 lines)
├── education-layers.js         # Public schools layers
├── reimagina-form.js           # Reimagina Gijón form + gallery UI
├── reimaginaciones-layer.js    # Reimagina Gijón map layer
├── feedback.js                 # App feedback form
├── tap-menu.js                 # Map tap bottom sheet (Cómo llegar / ¿Qué hay aquí? / Añadir dato)
├── scripts/export-network.py   # One-off OSM network export → data/network/ (run by hand)
├── [GeoJSON data files]
│   ├── gijon-bus-routes.geojson (49 routes)
│   ├── bus-stops.geojson (529 stops)
│   ├── red-de-sendas-ciclables.geojson (16 paths)
│   ├── red-de-ciclocarriles.geojson (13 lanes)
│   ├── aparcamientos-para-bicicletas.geojson (189 spots)
│   ├── eei_data.json (16 preschools)
│   ├── institutos.json (12 high schools)
│   └── data/network/ (streets.geojson, footways.geojson, manifest.json — generated)
└── README.md
```

### Backend (`oxmap-backend`)
```
oxmap-backend/
├── config/
│   ├── settings.py
│   ├── urls.py
│   └── wsgi.py
├── reports/
│   ├── models.py       # UserReport, Reimaginacion, ReimaginacionVariant,
│   │                   # ReimaginacionVariantLike, ReimaginacionDeletionToken,
│   │                   # UserFeedback, IrregularParking (legacy)
│   ├── serializers.py
│   ├── views.py
│   ├── urls.py
│   ├── admin.py
│   └── migrations/
├── manage.py
├── requirements.txt
├── build.sh
└── .gitignore
```

---

## API Endpoints

### Backend API

**Base URL:** `https://oxmap-backend.onrender.com`

**User Reports:**
```
GET  /api/user-reports/                     List all reports (?report_type=&status=)
POST /api/user-reports/                     Create report
POST /api/user-reports/{id}/vote/           Vote on suggestion
```

**Reimagina Gijón:**
```
GET    /api/reimaginaciones/                         List all (?space_type=)
POST   /api/reimaginaciones/                         Create with before + first variant
GET    /api/reimaginaciones/{id}/                    Detail with variants
GET    /api/reimaginaciones/{id}/variants/           Active variants
POST   /api/reimaginaciones/{id}/add-variant/        Add variant
POST   /api/reimaginacion-variants/{id}/like/        Like
POST   /api/reimaginacion-variants/{id}/unlike/      Unlike
DELETE /api/reimaginacion-variants/{id}/delete-with-token/  Soft delete
```

**Feedback:**
```
POST /api/feedback/     Submit feedback
```

**Admin:**
```
GET /admin/     Django admin panel
```

### External APIs Used

**Cloudinary Image Upload:**
```
POST https://api.cloudinary.com/v1_1/dqowkswsh/image/upload
Form data: file + upload_preset: ml_default
Response: { secure_url: "https://res.cloudinary.com/..." }
```

---

## Environment Variables

### Backend (`oxmap-backend`)

**Local Development (.env file):**
```
SECRET_KEY=django-insecure-dev-key-change-in-production
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
DATABASE_URL=sqlite:///db.sqlite3
```

**Render Production:** All config hardcoded in settings.py for simplicity. No env vars needed.

### Frontend
No environment variables. Cloudinary credentials are public (upload preset allows anonymous uploads).

---

## Design Decisions & Rationale

### Why No Authentication?
Prototype phase - lower barrier to reporting, IP-based rate limiting sufficient for now.

### Why Leaflet Instead of Google Maps?
Free, open-source, aligns with NGO values, full control over styling.

### Why Render Free Tier?
$0/month for prototype. Upgrade path: $7/month PostgreSQL + $7/month web service = $14/month.

### Why Direct Cloudinary Upload?
Avoids file handling on backend, faster uploads, free tier: 25GB storage.

### CORS Middleware Position (CRITICAL)
```python
MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'corsheaders.middleware.CorsMiddleware',  # MUST BE SECOND
    'whitenoise.middleware.WhiteNoiseMiddleware',
    # ...
]
```

### Why Soft Delete on Reimaginacion Variants?
Data isn't permanently lost, audit trail preserved, admin can restore if needed.

---

## Known Issues & Limitations

### 1. PostgreSQL Free Tier Resets
Render free tier PostgreSQL has 90-day limit. Upgrade to paid ($7/month) before expiry.

### 2. Data Persistence
Reports have disappeared after redeployments. Root cause unresolved. Check build.sh superuser creation.

### 3. Geolocation Accuracy
Desktop browsers use IP/WiFi triangulation (inaccurate). Feature works best on mobile with GPS.

### 4. Rate Limiting by IP
Multiple users behind same NAT share one IP limit. Will improve with user accounts.

### 5. GraphHopper API Key Placeholder
`routeFetchGraphHopper()` sends `key=[YOUR_API_KEY]`, a placeholder committed in "api for grasshopper". Until a real key is configured, the ⚡ fast route and walk mode fail, and only the safe route works.

### 6. Anonymous Deletion Scope
Reimaginacion variant deletion via localStorage token only works from same browser/device. No cross-device deletion for anonymous users.

### 7. Navigation start investigation (Dec 2026)
**Status (v0.13):** H1 is fixed by the weak-signal start (section 9, GPS filter). "Mi ubicación" now waits up to 8 s for a fix of 50 m or better (`routeGetUserLocation()`, `ROUTE_LOC_GOOD_M` / `ROUTE_LOC_WAIT_MS`). If none arrives, it uses the most accurate fix seen and shows "El punto de partida puede ser aproximado (precisión X m)" in `#route-from-note` under "Desde". The note is cleared by a new locate, a "Desde" search result or "Borrar ruta". "Cómo llegar hasta aquí" (`tap-menu.js`) still uses its own single `getCurrentPosition` and was not changed. The diagnosis below is kept as written.
**Symptom (Android Chrome, Cimavilla):** after pressing start, the strip says "Buscando GPS…" and the bar "Señal GPS débil…", and navigation never starts. The blue 📍 dot looks right, but the route's green start is 150–250 m away, down toward Calle del Rosario.

**Ranked findings:**
1. **H1, the accuracy gate. Confirmed by code and reproduced; this is the cause.**
   - `navFilterFix()` (`map.js` L2650) drops every fix with `coords.accuracy > NAV_MAX_ACCURACY_M` (30). `navOnPosition()` returns on `null`, so `_nav.lastFix` stays unset.
   - `navTick()` (L2879) shows "Señal GPS débil…" only when there is no accepted fix and `totalRejected > 0`. The jump check needs a previous accepted fix, so before the first fix the only possible rejection is accuracy. That label therefore means every fix had accuracy above 30 m.
   - There is no fallback (no relaxation, timeout or best-fix), so navigation waits forever.
   - The blue 📍 dot (`index.html` `location-btn`, `getCurrentPosition`) has no accuracy gate and draws no accuracy circle. A fix reported at, say, 45 m can look spot-on.
   - Reproduced at Casa les Pieces (43.54896, -5.66543): accuracy 45 m or 31 m → 18/18 rejected, "Señal GPS débil…", no marker. Accuracy 25 m → starts within 1 s.
2. **H2, origin from a coarse fix. Explains the green dot but does not block the start.**
   - "Mi ubicación" uses `routeGetUserLocation()` (`map.js` L1458–1468): one `getCurrentPosition` with no accuracy check, so a coarse first fix becomes `routeFromCoords`. The green marker (`routeAddEndpointMarkers`) sits exactly there.
   - `safeRoutingSnapToNode()` (L1851–1875) has no maximum snap distance (it only warns beyond ~1.1 km). It measures raw degrees, without cos(lat), and can pick a node in a small component. Here the user, origin and destination all snapped (4–7 m) into the main component.
   - There is no "near the route start" check at start. Once a fix is accepted, the normal off-route rule (> 40 m for 5 s) recalculates from the live position. In the reproduction the first point moved from 195 m to 4 m away within 12 s at 25 m accuracy.
3. **H3, other blockers. Ruled out for this symptom.**
   - The permission query only blocks on `denied`.
   - The wake lock is asynchronous and non-blocking.
   - Off-route, arrival and follow need `_nav.lastFix`.
   - watchPosition TIMEOUT or UNAVAILABLE errors are ignored, but would show "Buscando GPS…" without "débil".

**To confirm on the phone (no cable needed since v0.11):** the "Precisión N m" label in the planner and the navigation bar shows the raw accuracy. Orange or red while "Señal GPS débil…" is showing confirms H1.

**To confirm on the phone (chrome://inspect):**
- The 📍 button logs `Location found: … (accuracy: X m)`.
- After 60 s of navigation the console logs `GPS: N fixes ignored … (accuracy > 30 m: N …)`.
- H1 holds if X > 30 at start. The distance from the live position to the route's first point (~200 m) does not matter to the start.

**Proposed fix (not applied):**
- Make the gate adaptive. Until the first fix is accepted, accept fixes up to ~100 m after a few seconds (or the best fix seen), then tighten back to 30 m for smoothing. Show the reported accuracy in the status ("Precisión 45 m").
- Optional: get the origin from a short watch that waits for accuracy ≤ 50 m, or recalculate right after the first accepted fix when it is more than 40 m from the route start.

### 8. One-way investigation (Dec 2026)
**Status (v0.12):**
- **Causes 1 and 4 are fixed:** oriented A*, roundabout default, bike contraflow flag and the export of the direction tags. **Cause 2 is fixed in v0.14:** ciclocarriles take the direction of the street they lie on (section 10). Cause 3 (pavement names) is **still open**.
- Cause 4's street data was re-exported on 2026-12-14 (`exported_at` 2026-12-14T09:15:43Z). The live graph has 192,666 links and 24 contraflow links, the same as the simulated run below.
- **Test results (headless Chrome, the same 60 random centre pairs as below, 55 with a route both before and after; the other 5 failed before as well):**
  - wrong-way metres on one-way bike/residential edges: 3,270 m in 28 routes → **0 m**
  - routes newly without a path: **0**
  - average length change: **+0.6%** (median 0%, range −8% to +10%)
  - average safe %: 36.5 → 35.4
  - ciclocarril-against-flow metres (cause 2): 15,604 → 14,321
- **Re-export simulated:** with the Overpass direction tags merged into the served street data in memory, the graph had 24 contraflow links and 1,320 fewer links (roundabouts become one-way). All 55 routes and 14 named cases were identical to the run without the merged tags.
- **The investigation's "+22% longer" was an artefact.** It summed edge `distance`, which overstates east–west edges (no cos(lat)); route `distKm` uses the coordinates.
- **Fixed cases, all found** (before → after):

  | Case | Before | After |
  |---|---|---|
  | Fombica → Calzada lane | 0.35 km, 96% | unchanged |
  | Emilio Tuya → Carlos III | 0.61 km, 13 m wrong-way | 0.63 km, 1 m |
  | Ventura Álvarez Sala → Melquíades Álvarez (westbound, against the one-way) | 0.23 km, 0%, 11 m wrong-way | 0.24 km, 70%, 0 m |

  - The remaining 1 m on Emilio Tuya → Carlos III is a segment shared with a two-way `highway=pedestrian` way (OSM 471108409). It is legal in the graph, but the test oracle flagged it.
  - The new westbound route uses the Muro bike lane with 2 dismounts. Its steps include "Gira a la izquierda en Calle Ventura Alvarez Sala, sigue 30 m" → "Da la vuelta y sigue por el carril bici, 250 m", which reads oddly.
  - 10 random city trips all found a route; their wrong-way metres went to 0.

**Also seen, not fixed:**
- Edge `distance` in `safeRoutingBuildGraph()` is `√(dx² + dy²) × 111,320` on raw degrees, with no cos(lat). So A* weights east–west edges about 1.38× heavier than north–south ones.
- `safeRoutingComponents` measures weak connectivity, not whether nodes can be reached when riding only in legal directions.

The diagnosis below is kept as it was written.

**Original diagnosis (before v0.12):**
**Symptom:** safe-route instructions send cyclists the wrong way on one-way streets, e.g. westbound along Calle Melquíades Álvarez / Calle Ventura Álvarez Sala.

**How one-way is read now:**
- **Export:** `scripts/export-network.py` `KEEP_TAGS` (L43) keeps only `oneway`. `oneway:bicycle`, `cycleway*` and `junction` are dropped in `to_feature()` (L114–127).
- **Graph build:** `safeRoutingBuildGraph()` (`map.js` L3182–3184) is case-insensitive (lowercase + trim). `yes`/`true`/`1` adds only from→to, and `-1`/`reverse` adds only to→from (L3212–3213). Every other value, or none, adds both directions. The export only contains `yes` (2,779 street ways, 3 footways), `no` and none.
- **Edge types:**
  - **Residential and pedestrian:** links are built correctly.
  - **Bike:** `data/cycling-lanes.geojson` keeps its OSM `oneway` (4 ways are `yes`). `red-de-sendas-ciclables` and `red-de-ciclocarriles` have no direction field at all, so they are always two-way.
  - **Dismount:** always bidirectional (`safeRoutingAddTransfers()` L3383–3384).
- **Step text:** `safeRoutingBuildSteps()` (L2164) uses the path's node order (origin → destination since v0.9) and bearings from the coordinates. `safeRoutingLinkBetween()` (L2065–2071) finds a link in either direction, so a reversed edge still gives its name and type. The text never states a direction, so the step builder itself is not a cause. It faithfully describes whatever path A* returns.

**Ranked causes:**
1. **A\* ignores direction. Our code.** `safeRoutingFindPath()` passes `oriented: false` (`map.js` L1891). In ngraph.path 1.5.0 that makes A* walk every link both ways, so the correctly built one-way links have no effect.
   - In 60 random centre routes (145 km), 31 used a one-way carriageway against the flow, 3.5 km in total.
   - A scratch copy of the same A* with `oriented: true` found all 60 routes, with 0 m against the flow. Total length rose 22%, to 177 km.
2. **Ciclocarriles have no direction and are two-way, at weight 1. Our code's assumption, plus a source-data gap.**
   - `red-de-ciclocarriles.geojson` only has `geo_point`, `tipo` and `longitud_m`.
   - 8.2 of its 13.1 km lie on one-way streets.
   - In the same 60 routes, 16.0 km were ridden on ciclocarriles against the street's direction, in 42 routes. These steps read "el carril bici", so they don't appear in the street-name counts below.
   - Cause 1's fix alone does not remove this.
3. **Pavements borrow the one-way street's name. Our code (v0.9 pavement names).** `safeRoutingBuildSteps()` L2174–2176 → `safeRoutingNearestStreetName()`.
   - The route runs on two-way OSM footways beside the street, but the step says "Sigue por Calle X", which reads as riding the street the wrong way.
   - This is most of the named wrong-way steps: 213 of 257, 13.3 km.
   - The Ventura / Melquíades case is exactly this.
4. **Tags dropped at export. Our code (export script).**
   - 182 `junction=roundabout` ways without `oneway`, plus 2 `junction=circular`, become two-way. Roundabout implies one-way.
   - 3 `oneway=yes` + `oneway:bicycle=no` ways, 4 `cycleway:left=opposite` and 1 `cycleway:left:oneway=-1` lose their legal contraflow. This matters once cause 1 is fixed, because they would then be blocked for bikes.
   - Counts are from an Overpass query on the export bbox and highway types, Dec 2026.
5. **Dismounts are bidirectional.** This is fine for walking the bike. In 8 cases a dismount landed on a street node and the next edge was ridden against the flow, which is a symptom of cause 1, not a separate cause.

**Ventura Álvarez Sala / Melquíades Álvarez: the graph and the source data both match the OSM tags.**
- **The ways:**

  | Way | OSM id | Type | Tags | Nodes | Bearing | Ends |
  |---|---|---|---|---|---|---|
  | Calle Melquiades Álvarez | 4536539 | tertiary | `oneway=yes` | 5 | 74–77° | -5.66351,43.54441 → -5.66258,43.54457 |
  | Calle Ventura Alvarez Sala | 4523285 | tertiary | `oneway=yes` | 5 | 105° | -5.66258,43.54457 → -5.66178,43.54441 |

  The two ways are consecutive, and the legal direction is eastbound.
- **The graph:** every segment has only the from→to (east) link, type residential, with no reverse link.
- **OSM arrows:** these are drawn from the way's node order, so they can't disagree with the digitised coordinates. The earlier "arrows vs coordinates" explanation is not supported. If the street signs on site point west, OSM itself is wrong; that can't be checked from here.
- **The route:**
  - East → west: 228 m, built from pavement edges (20 pedestrian edges, no residential edge on these two streets). The text says "Gira a la izquierda en Calle Ventura Alvarez Sala, sigue 100 m" → "Sigue por Calle Melquiades Álvarez, 100 m", so it reads as wrong-way (cause 3).
  - It also rides 8 m of Calle Trinidad against the flow (cause 1).
  - West → east: same path, legal.

**Route test (headless Chrome, 60 random safe routes ≥ 700 m in the centre, 145 km):**
- 160 distinct one-way streets were used.
- 472 steps were mostly on a named one-way street, matched by name within 20 m and compared by direction:
  - 215 match the legal direction.
  - 257 don't: 213 on pavement (13.3 km), 39 on the carriageway (3.5 km) and 5 on bike edges (80 m).

| Street | Steps against / one-way steps | Metres against | Where |
|---|---|---|---|
| Avenida Hermanos Felgueroso | 13 / 34 | 734 | pavement |
| Camín de La Fontica – La Salle | 7 / 7 | 1,253 | carriageway |
| Campo Valdés | 7 / 7 | 700 | carriageway |
| Calle María Cristina | 7 / 8 | 265 | pavement |
| Plaza del Arcipreste Piquero | 7 / 7 | 126 | carriageway |
| Calle Marqués de Urquijo | 6 / 10 | 1,041 | pavement |
| Calle Feijoo | 6 / 14 | 104 | pavement |
| Calle Alonso de Ojeda | 5 / 5 | 571 | pavement |
| Calle Eleuterio Quintanilla | 5 / 5 | 303 | pavement |
| Avenida de la Costa | 5 / 6 | 194 | mostly pavement |

**Proposed fixes (1 and 4 applied in v0.12; 2 and 3 not applied):**
1. Set `oriented: true` in `safeRoutingFindPath()`. Two-way edges already have both links, so nothing else is needed. Check that the v0.9 path reverse still holds, and re-run the connectivity and route tests. Expect longer routes (+22% in the test).
2. Give ciclocarril (and senda) segments the direction of the one-way OSM street they lie on, within ~8 m, and add only the legal link. Alternatively, take shared lanes from OSM `cycleway*=shared_lane`.
3. Don't borrow a one-way street's name for a pavement step travelled against it. Say "por la acera de Calle X" or fall back to "el camino peatonal", or treat long pavement stretches as walking (Spanish rules generally don't allow cycling on pavements).
4. Export `oneway:bicycle`, `cycleway`, `cycleway:left/right/both` (+ `:oneway`) and `junction`. In the build, treat `junction=roundabout|circular` as `oneway=yes` unless `oneway=no`, and treat `oneway:bicycle=no` or a `cycleway*=opposite*` tag as two-way for bikes.
5. No change needed for dismounts once fix 1 is in place.

**Source data vs our code:** for this case, no source-data error was found. Causes 1, 3 and 4 are in our code. Cause 2 is our two-way assumption on a dataset with no direction field.

### 9. Dedicated-lane routing investigation (Dec 2026) — diagnosis only, nothing changed
**Status (v0.16):** cause A is fixed: shared segments now keep the cheaper link (section 10). Causes B (pavement weight 2), C (cos(lat)) and D (lane-file gaps) are unchanged. With fix A alone, the stand-in trip takes the El Llano lane (2.34 km, 34% safe), not the seafront lanes, as predicted below. The diagnosis below is kept as written.
**Symptom:** a safe route from L'Arena to El Llano / Parque de los Pericones used streets and pavements (orange) with only a short green stretch. The blue "Carriles Bici Oficiales" layer shows a lane path almost the whole way.

**Test points:** no coordinates were given, so these stand in:
- Start: 43.5405,-5.6555, L'Arena by Calle Ezcurdia, ~50 m from the Muro lane.
- Destination: 43.5255,-5.6625, where the Avenida de El Llano lane meets the Parque de los Pericones lane.

All figures are from headless Chrome on the current data (v0.15 code, with main roads).

**Route chosen today:** 2.27 km, 0% safe, no dismounts. It runs 2,232 m on pavements (`pedestrian`) and 35 m on a street, through Calle Uría, Celestino Junquera, Cabrales, Hermanos Felgueroso and Calle Morón.

**Lane path on the map:** Muro → Rotonda del Piles → Av. de Castilla → General Suárez Valdés → El Coto–Viesques → Juan Botas → Parque de los Pericones. It is 3.83 km, of which 3.72 km is on `cycling-lanes.geojson` ways.

**1. Snapping: not a cause here.**

| Point | Snapped node | Distance | Edge types at node | Component |
|---|---|---|---|---|
| Start | 81679 @ 43.54062,-5.65530 | 21 m | residential | main (85,204 nodes) |
| Destination | 10655 @ 43.52547,-5.66259 | 8 m | pedestrian | main |

- In both cases the nearest node by true metres is the same node.
- `safeRoutingSnapToNode()` (`map.js` L1896–1919) compares raw degrees (`dlat² + dlon²`, L1908), with no cos(lat), so east–west offsets count 1.38× too little.
- There is no cap: beyond ~1.1 km it only logs a warning (L1915).
- It picks from every node, small components included.

**2. Connectivity: not a cause.**
- Every node on the lane path is in the main component.
- Of its 231 lane nodes, 227 have no dismount (transfer) edge. They don't need one: they are OSM nodes already shared with the footway network. 155 of them are mid-lane vertices whose only links are the lane itself, which is normal.
- `safeRoutingAddTransfers()` (L3640) classes nodes from the link data it reads. Overwritten lane nodes (cause A) therefore count as footway nodes and never get transfers. This doesn't matter here.

**3. Cost comparison.** Weights: bike 1, pedestrian 2, residential 3, dismount 4 plus a 100 m penalty. Cost is weight × the edge's graph distance.

| Path | Length | Cost as the graph charges now | Cost if lanes were weight 1 |
|---|---|---|---|
| Chosen route | 2.27 km | **5,011** (pedestrian 4,875 + residential 136) | 4,955 |
| All-lane path | 3.83 km | **9,352** (lanes charged as pedestrian w2: 9,076; street 244; bike w1 only 32) | **4,848** |

- Today the all-lane path costs 1.9× the chosen route, so A* is right to reject it.
- With lanes at weight 1 it would be cheaper than today's route. But A* would then pick a third route, 2.34 km at cost 4,322, using 851 m of the El Llano lane (34% safe), not the seafront path (see cause B).

**Ranked causes:**
- **A. Footways overwrite the lanes in the graph (the main cause).**
  - **Where:** `safeRoutingBuildGraph()` (`map.js` L3475; `addLink` at L3547), with the layer order in `initSafeRouting()` (L3786–3788: bike, then footways, then streets).
  - **Why it happens:** ngraph.graph 20.0.1 `createSingleLink()` reuses an existing from→to link and **replaces its `data`**. OSM cycleways are in both `cycling-lanes.geojson` and `footways.geojson`, with identical vertices.
  - **Scale:** 254 of 268 lane ways are in both files. 3,309 of 3,441 lane segments (58.7 km) are now `pedestrian`, weight 2. Only 132 segments keep `bike`, weight 1.
  - **Effects:**
    - A* sees the lanes as pavements.
    - `safeRoutingScorePath()` (L1989, L2007), via `safeRoutingLinkBetween()` (L2114), draws them orange and counts them as unprotected.
    - The steps call unnamed lanes "el camino peatonal".
  - The note "one link per from→to, layer added last wins" (section 10) was true, but its effect on the lane file had not been checked.
- **B. Pavements are only 2× the lane weight.**
  - Pavements (weight 2) are the cheap alternative everywhere, so a lane detour has to be less than ~2× the pavement length to win.
  - **Experiment** (lanes forced to weight 1, data not changed):

    | Pavement weight | This trip | Seafront lane path? |
    |---|---|---|
    | 2 | 2.34 km, 34% safe | no |
    | 2.5 | 3.66 km, 96% safe | yes (Muro → Suárez Valdés → El Coto–Viesques → Juan Botas → Pericones, 0 dismounts) |
    | 3 | 3.66 km, 96% safe | yes |

- **C. Edge distance ignores cos(lat)** (L3537). East–west edges cost 1.38× too much, and the Muro and Pericones lanes run mostly east–west. This contributes, but it does not decide this trip.
- **D. Gaps in the lane file.**
  - The lane file splits into 24 separate pieces, and 33 lane ends stop within 15 m of another lane without sharing a node. They are mostly road crossings mapped only as footways.
  - On this path there is one gap, 22 m at Rotonda del Piles (43.53993,-5.64461 → 43.53973,-5.64462). The graph bridges it with a `highway=pedestrian` street edge.
  - The build drops nothing: all 268 lane features are loaded, all LineString. The map layer draws the same file.
  - Not a cause of this symptom.

**Ruled out:**
- **One-way:** the lane path is found with `oriented: true`, and its ways are two-way or `oneway=no`.
- **Contraflow:** not involved.
- **GPS:** the planner passes `routeFromCoords` straight to `calculateSafeRoute()` (L1570); navigation is not involved.
- **Caps:** there is no step, iteration or distance cap, in either `calculateSafeRoute()` or ngraph.path A*.

**Proposed fixes (not applied):**
- **A.** When a from→to link already exists, keep the cheaper data, so that bike data wins over footway or street data, instead of whichever layer was added last. Reordering the layers to bike-last would also work, but the explicit rule is clearer. Also count these nodes as bike nodes for transfers.
- **B.** Raise the pavement weight to about 2.5–3, since cycling on pavements is generally not allowed. Alternatively, treat long pavement stretches as walking. This is a policy decision.
- **C.** Multiply the east–west component by cos(lat) in the edge distance, and in the snap.
- **D.** Optionally, add the crossing ways that join lane ends to the bike layer.

**Effect on the 55-route random test** (same 60 centre pairs, routes found before and after):

| Fix | Routes changed | Average safe % | Average length |
|---|---|---|---|
| A alone | **46 of 55** | 24.6 → 59.3 | +5.3% |
| A + B (pavement weight 2.5) | 52 | 63.6 | +8.7% |
| A + B (pavement weight 3) | 54 | 67.9 | +11.9% |
| C alone | 32 | 21.5 | −0.8% |
| A + C | 50 | 59.1 | +6.0% |

**Fix A changes the most routes on its own** and is a bug fix, not a policy change. B is what makes this particular trip take the seafront lanes.

---

## Investigated & Abandoned

### Gijón Bici Public Bike Share
KML has 827 stations but no live availability. fifteen.eu operator API CORS blocked. Skipped — bad UX without live data.

### EMTUSA Real-Time Bus Arrivals
API endpoint found (emtusari.pub.gijon.es) but IP-restricted — DNS fails from Render, CORS blocked in browser. Cannot proxy. No public access.

### api.gijon.es
Domain exists, returns 405 "La solicitud no está permitida desde este origen." API is locked to whitelisted IPs/origins only. Contact: Servicio de Comunicación y Nuevos Proyectos del Ayuntamiento de Gijón.

### observa.gijon.es (Socrata data portal)
Domain is parked/dead as of June 2026.

---

## Development Workflow

### Local Frontend Development
```bash
python -m http.server 8080
# Visit: http://localhost:8080
# API calls go to live backend automatically
```

### Local Backend Development
```bash
cd oxmap-backend
py -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
py manage.py migrate
py manage.py createsuperuser
py manage.py runserver
```

**Important:** Django is not installed globally. Always use a venv. Migrations must be generated locally and committed — Render runs `migrate` but not `makemigrations`.

### Deployment
Both repos auto-deploy on push to `main`. Frontend: ~1-2 min. Backend: ~2-3 min (runs build.sh).

### Adding New Models
```bash
# Always do this locally before pushing
python manage.py makemigrations reports
git add reports/migrations/
git commit -m "Add: migration for [model name]"
git push
# Render will run migrate automatically
```

---

## Troubleshooting Guide

### "Your models have changes not reflected in a migration"
Render log warning means migration files not committed. Run `makemigrations` locally, commit, push.

### 500 on New API Endpoints
Usually missing migration (tables don't exist). Check Render logs for migration warnings.

### "CORS Missing Allow Origin" Error
1. CORS middleware must be 2nd in MIDDLEWARE list
2. Verify CORS_ALLOWED_ORIGINS includes frontend URL
3. Check backend logs on Render

### Backend Won't Start (Port Timeout)
Check Gunicorn command: `gunicorn config.wsgi:application`. Check logs for Python errors.

### Reports Not Appearing on Map
1. Check browser console for JS errors
2. Visit `/api/user-reports/` directly
3. Verify layer toggle is checked
4. Check `urLoadReports()` in user-reports.js

### Photo Upload Fails
File >5MB, Cloudinary quota exceeded, or network error. Check browser Network tab.

---

## Useful Commands

### Backend
```bash
python manage.py makemigrations    # Generate migrations (run locally!)
python manage.py migrate           # Apply migrations
python manage.py createsuperuser
python manage.py runserver
python manage.py dumpdata reports > backup.json
python manage.py loaddata backup.json
```

### Frontend
```bash
python -m http.server 8080
npx serve
```

### Git
```bash
# Frontend
git clone https://github.com/mishkoyu/gijon-oxmap

# Backend
git clone https://github.com/mishkoyu/oxmap-backend
```

---

## Version History

**v0.1 - Initial Prototype (March 2026)**
- Basic map with cycling infrastructure
- Bus routes and stops
- Air quality monitoring
- Illegal parking reporting (single type)
- Mobile-responsive UI

**v0.2 - Citizen Reporting Expansion (May 2026)**
- 11 report types across 4 categories
- Type-specific forms with validation
- Suggestion voting (cookie-based)
- Speed measurement form
- Accident location blurring
- Status-based marker colors
- Collapsible layer sections with count badges
- Backend: UserReport model, vote endpoint, admin CSV export

**v0.3 - Education, Feedback & Reimagina Gijón (June 2026)**
- Education layers (3 school types, 40+ schools total)
- App feedback system (💬 button, UserFeedback model)
- Reimagina Gijón: crowdsourced urban design feature
  - Before/after image submissions
  - Variant system (multiple visions per location)
  - Before/after slider gallery UI
  - IP-based voting per variant
  - Anonymous deletion via localStorage token
  - Space type filtering (6 categories)
- Layer panel: PROPUESTAS CIUDADANAS now has 2 sub-types
- Security: removed .vscode/settings.local.json from git history

---

**v0.4 - Live Navigation (December 2026)**
- "Iniciar navegación" for calculated routes (safe / fastest / walk)
- Live GPS marker, map follow, turn instructions, remaining km + ETA
- Off-route detection with automatic recalculation
- Arrival detection, screen wake lock

**v0.5 - Heading-Up Navigation (December 2026)**
- Map rotates to the direction of travel during navigation (Leaflet.Rotate 0.6.2)
- GPS-heading based, smoothed, wraparound-safe, no spinning when stopped
- "🧭 Norte arriba" / "🚴 Dirección de marcha" toggle, north-up fallback if the plugin is blocked

**v0.6 - Static Network + Unified Routing Graph (December 2026)**
- `scripts/export-network.py`: OSM streets/footways exported to `data/network/` (no Overpass at page load)
- One graph for bike lanes + streets + footways, snapped to a 5-decimal grid
- Connectivity diagnostic (`window.safeRoutingComponents`): largest component 97.1%

**v0.7 - Dismount Transfer Edges (December 2026)**
- Bike lanes linked to streets/footways with ≤25 m "dismount" edges (weight 4 + 100 m-equivalent penalty)
- Route objects carry `transferCount` / `dismountSegments` (dismounts count as not protected)
- Largest component 98.4% (was 97.1%), 112 components (was 131)

**v0.8 - Street Names in Navigation + Smoother GPS (December 2026)**
- Route `steps` from GraphHopper instructions (fast/walk) and from edge names (safe route)
- Navigation card: "En 150 m" + step text; bearing-based turns kept as fallback
- GPS filter: accuracy > 30 m and > 90 km/h jumps ignored, α 0.4 smoothing, freeze when stopped, marker snapped to the route within 15 m

**v0.9 - Navigation Fixes (December 2026)**
- Fix: safe-route path was ordered destination-first (navigation arrived immediately, mirrored turns)
- Anchor freeze at navigation start, 2 s stopped rule, unfreeze at max(15 m, 3× accuracy) or > 2 km/h
- Safe-route steps: pavements borrow the nearest street name, "el camino peatonal" fallback, short steps merged, < 5 m dismounts dropped

**v0.10 - Mobile Navigation Layout + Map Tap Menu (December 2026)**
- Navigation on mobile: compact top instruction strip + one-row bottom bar (14% of a 390×844 screen); route planner, search and header hidden while navigating
- Tap on the map: bottom sheet with "Cómo llegar hasta aquí", "¿Qué hay aquí?" (Nominatim reverse + nearby visible items) and "Añadir dato aquí" (reuses the report menu)

**v0.11 - GPS Accuracy Readout (December 2026)**
- "Precisión N m" label (green ≤ 30 / orange ≤ 50 / red above) in the navigation bar and the route planner, from the raw device accuracy, rejected fixes included. Display only, with no change to the GPS filter or start logic.

**v0.12 - One-Way Streets in Safe Routing (December 2026)**
- A* now runs oriented: safe routes no longer ride one-way streets against the flow. In 55 test routes, wrong-way riding went from 3,270 m to 0, with no route lost and +0.6% average length.
- Footways and dismounts stay two-way. Bike contraflow is allowed when tagged (`contraflow: true` on the link). Roundabouts are one-way by default.
- The export now writes `oneway:bicycle`, `junction` and `cycleway*` tags. The street data was re-exported with them on 2026-12-14.
- **Pushed to `main` on 2026-12-14** (965b7b8..50707ab), and Render deployed it:
  - f529e04 Ignore Python cache folder
  - a6c8e40 Re-export street data with one-way and roundabout tags
  - 89c0b34 Export one-way, roundabout and cycleway tags
  - 50707ab Respect one-way streets in safe routing
- **Live check:** the page, `map.js` and the network files return 200, and the live graph builds with no script errors.
- **Repo note:** `.claude/settings.local.json` matches the `.claude/` ignore rule, but it has been tracked since commit c716c9f. It contains no keys or tokens. Untracking it (`git rm --cached`) would be a separate decision. No `.env` or credentials files exist, and no ignore pattern covers them.
- Still open: ciclocarriles have no direction, and pavements borrow one-way street names (one-way investigation causes 2 and 3).

**v0.13 - Navigation Starts on Weak GPS (December 2026)**
- If no fix of 30 m or better arrives within 8 s, navigation starts from the best fix of 100 m or better. While it runs on that fix, the status reads "Señal GPS débil, precisión X m", and the first fix of 30 m or better clears it. After the start, the 30 m gate is unchanged.
- "Mi ubicación" waits up to 8 s for a fix of 50 m or better. If none arrives, it uses the best fix and says the start point may be approximate.
- **Tested in headless Chrome** (Casa les Pieces, simulated GPS):

  | Accuracy fed | Result |
  |---|---|
  | 25 m | starts at 0.3 s, as before |
  | 45 m | starts at 8.2 s with "Señal GPS débil, precisión 45 m" |
  | 100 m | starts at 8.2 s |
  | 120 m | never starts; "Señal GPS débil…" from 15 s |
  | 45 m, then 20 m | the text clears on the 20 m fix; later 45 m fixes are rejected |
  | 60 / 40 / 80 m | starts from the 40 m fix |
  | 45 m, then 20 m shifted 60 m | the marker jumps straight to the 20 m fix |
  | Mi ubicación, 70 m | fills after 8.2 s and shows the approximate-start note |
  | Mi ubicación, 45 m or 25 m | fills at once |

  No new console errors on load or on start; the only ones are the localhost CORS and favicon errors seen before.

**v0.19 - Roads Closed to Bikes Left Out of the Safe-Routing Graph (December 2026)**
- Ways closed to bikes are never in the graph, at any weight (section 10, "Ways closed to bikes (v0.19)"). Trunk and primary roads without a ban stay main roads at 100,000. Other weights, the fast route, the GraphHopper request, the snapping rule, the GPS and navigation are unchanged.
- **Export:** `scripts/export-network.py` now keeps `motorroad`, `bicycle`, `access`, `motorcar` and `highway` for streets and main roads, and adds motorway/motorway_link to main roads. Retry, tiling and leave-untouched-on-failure are unchanged. **Re-exported on 2026-12-15** (`python scripts/export-network.py --only streets,main-roads`): streets 8,093 ways, main roads 1,122; footways untouched. The data matches the tagged copy used in the tests below.
- **The AS-II is banned by name, not by tag:** OSM gives its trunk sections no bike-related tag. Note: Spanish rules generally allow adult cyclists on an autovía's hard shoulder unless a sign forbids it (motorways/autopistas are always closed); the name entry follows the project decision to keep it out.
- **`access=private` stays routable (decision, 2026-12-15).** A first version also banned `access=private` ways without a bike allowance. That left out 572 more street ways (mostly service roads) and cost 30 of the 290 scan routes: the El Musel port (entry road `access=permit` and one-way, exit way 379749754 `access=private`) became a pocket you could ride into but not out of, and several port and industrial pieces were cut off, city trip 1 included. Only `access=no` is banned now.
- **Tests:** headless Chrome, using an in-memory copy of the data: the committed geometry plus the new tags fetched from Overpass, with the 240 motorway ways added. The page's own data files were not changed. "Before" is v0.18 (its runs on the committed data). A v0.18 run on the tagged copy gave identical routes, so motorways were never used.

  | Measure | v0.18 | v0.19 |
  |---|---|---|
  | Nodes | 88,526 | 88,357 |
  | Links incl. transfers | 204,406 | 204,026 |
  | `main` links | 3,740 | 3,628 |
  | Transfers | 8,130 | 8,130 (count unchanged; 555 touch a `main` node, was 554) |
  | Components / largest | 70 / 99.1% | 83 / 98.7% |
  | Build time (3 runs) | 1,133 / 995 / 884 ms | 525 / 485 / 543 ms (v0.18 times were measured with two runs in parallel) |
  | Slowest of the 300 scan trips | 314 ms | 155 ms |

  - Safe-route times: Palacio 10 ms; city trips 1–5: 62, 57, 43, 62, 31 ms. Nothing near 2 s.
- **Banned and autovía metres:** 0 m in every route (scan, 55-route test, named cases, city trips, Palacio, stand-in), by an independent test oracle and by `route.bannedDist`. Under the v0.18 code, 13 of the 290 scan routes rode a now-banned road (2,735 m in total).
- **City-wide scan (300 pairs, seed 99):** 290 → **287 with a route**. 3 lost (110, 222, 269), 10 changed (0, 20, 98, 129, 136, 218, 223, 230, 242, 251; length −0.02 to +0.13 km, safe % within 3 points), 0 newly routed. **Every lost or changed route had used a now-banned road** under v0.18 (mostly 62–471 m of `access=no` / `bicycle=no` ways, such as the `access=no` service road of Avenida de la Costa or the `bicycle=no` pedestrian streets).
- **Previously flagged trips:** 9, 122, 144, 175, 228 and 280 are identical to v0.18 and still flagged (83, 351, 25, 571, 181 and 351 m of main road, none on the AS-II). 110, 222 and 269 have **no route**:
  - Both ends snap into the main network (12–40 m), but the start is in a pocket around the HC substation (Acceso a subestación HC, ~43.5154,-5.6879) whose only legal way out was the one-way AS-II and its slip roads (316 m of AS-II in each v0.18 route). Only 85–128 nodes are reachable from it. The reverse trips work, flagged (224 m, 224 m and 181 m of main road). If the AS-II name entry is removed, these three come back, flagged.
- **55-route test:** 58 routes found, as in v0.18 (the same 2 without a route). 6 changed (24, 43, 44, 47, 53, 56; +0.01 to +0.06 km), each had ridden 62–471 m of a now-banned road. Average safe % 54.3 → 54.0, average length +0.12%. 2 flagged (20 and 46, as in v0.18). Wrong-way on streets, segregated lanes and main roads: 0 / 0 / 0 m. Overrides used against the OSM arrow: 94 m (by design).
- **Ciclocarril against-the-flow measure, corrected:** segregated lanes are now judged only by their own tags (`oneway`, `oneway:bicycle`, as in the segregated-lane wrong-way check); the parallel-street comparison applies only to painted ciclocarril links. The Calle Toledo lane (way/1226254556, `bicycle=yes`, `oneway=no`) is legal both ways. Whole test: **0 m** (the old measure reads 75 m).
- **Named cases and all 10 city trips** identical to v0.18, none flagged.
- **Palacio trip:** unchanged, 1.21 km, 99%, on the park lane. **Stand-in trip:** unchanged, 2.34 km, 34%.
- **Console:** no new errors on load or on route calculation; no "Route uses … closed to bikes" error.

**v0.18 - Main Roads in the Safe-Routing Graph as a Last Resort (December 2026)**
- `main-roads.geojson` is now the last layer of the safe-routing graph, at weight 100,000 (section 10, "Main roads in the graph (v0.18)"). A trip that can only be done over a main road now gets a route, flagged "No hay ruta segura" (v0.17 UI), instead of "no route found". Trips that were already routed are unchanged.
- Other weights, the fast route, the GraphHopper request, the snapping results, the GPS and navigation are unchanged. The only snapping change is that main-road-only nodes are skipped, which keeps every snap as before.
- **Graph (headless Chrome, v0.17 → v0.18):**

  | Measure | v0.17 | v0.18 |
  |---|---|---|
  | Nodes | 86,629 | 88,526 (+1,897 nodes only on main roads) |
  | Links incl. transfers | 200,773 | 204,406 (+3,666 main-road links, minus 33 replaced by dismounts) |
  | `main` links | 107 | 3,740 |
  | Transfers | 8,130 | 8,130 (identical set) |
  | Components / largest | 102 / 98.5% | 70 / 99.1% |
  | Contraflow links | 27 | 34 |
  | Build time (match + build + transfers, 3 runs) | 1,092 / 953 / 863 ms | 1,133 / 995 / 884 ms |

  - The node count rises because main roads have their own OSM vertices; where a main road meets a street the node is shared, so only nodes along the carriageways themselves are new.
- **Safe-route calculation time (median of 3):** Palacio 20 → 19 ms; city trips 1–5: 168 → 173, 155 → 140, 105 → 87, 126 → 136, 61 → 77 ms. The slowest of the 300 scan trips took 314 ms (227 ms before). None is near 2 s. Both versions ran at the same time, so the times include some contention.
- **Palacio trip:** unchanged, 1.21 km at 99%, 1,204 m on the Carril bici Parque Moreda, not flagged.
- **City-wide scan (300 random pairs, seed 99):** 281 → **290 with a route**. **9 flagged**, all 9 newly routed (they had no route before); the other 281 routes are identical; 0 lost. Of the 10 left without a route, 9 start or end in a small island that no main road reaches either; the 10th (trip 73) has both ends in the main component but no path in the legal riding directions.

  | Trip | From → to | Route | Main-road metres |
  |---|---|---|---|
  | 9 | 43.54025,-5.62923 → 43.51951,-5.68652 | 7.08 km, 87% | 83 (Rotonda de Roces, primary) |
  | 110 | 43.51664,-5.68745 → 43.52516,-5.69277 | 2.66 km, 70% | 501 (Avenida de Oviedo trunk 132, Autovía Industrial trunk 315, trunk_link 54) |
  | 122 | 43.53924,-5.68862 → 43.53482,-5.68593 | 2.09 km, 12% | 351 (trunk_link 209, Avenida Príncipe de Asturias trunk 143) |
  | 144 | 43.51715,-5.64081 → 43.54072,-5.67443 | 7.45 km, 76% | 25 (Avenida de José Manuel Palacio, secondary) |
  | 175 | 43.53352,-5.68971 → 43.5157,-5.65307 | 7.49 km, 51% | 571 (Príncipe de Asturias 233, trunk_link 337) |
  | 222 | 43.51814,-5.68934 → 43.53679,-5.69594 | 4.80 km, 53% | 501 (same as 110) |
  | 228 | 43.54754,-5.68907 → 43.51904,-5.68806 | 5.50 km, 86% | 181 (Rotonda de Roces 97, Avenida de Oviedo 85) |
  | 269 | 43.51909,-5.68724 → 43.55182,-5.69833 | 7.04 km, 55% | 543 (Avenida de Oviedo 174, Autovía Industrial 315, trunk_link 54) |
  | 280 | 43.54391,-5.66118 → 43.5348,-5.68579 | 4.97 km, 65% | 351 (same as 122) |

  - **Looks wrong:** trips 110, 222 and 269 ride 315 m of the Autovía Oviedo–Gijón (Autovía Industrial, trunk). Cycling is normally banned on an autovía, but the export does not keep `bicycle`/`motorroad`/`access` tags, so the graph can't tell. Trip 228 starts 303 m from the nearest network node.
- **55-route test:** 58 routes found (was 56). The 56 common routes are identical: average safe % **54.6** (unchanged), 0 changed, length change 0%. The 2 new routes (20 and 46, no route before) are both flagged: 5.74 km at 56% with 351 m of main road, and 1.70 km at 34% with 417 m. Wrong-way on streets, segregated lanes and main roads: 0 / 0 / 0 m. The ciclocarril-against parallel measure rose 9 → 75 m, all on new route 20: a segregated lane beside one-way Calle Toledo, legal by the lane's own tags (a test artefact).
- **Named cases** (Fombica → Calzada, Emilio Tuya → Carlos III, Ventura ↔ Melquíades) and the **10 city trips**: identical routes, none flagged.
- **Mobile 390×844, scan trip 9 (natural, no links removed):** red flag box "La única ruta pasa 80 m por vías principales" (83 m true distance, drawn red 83 m), "⚠️ Ruta menos segura 7.1 km · 28 min 🔴 87% protegida" next to the unchanged ⚡ Rápida tab, no horizontal overflow. The fast tab draws no red and carries no main-road data; the flag box stays visible while it is shown, as in v0.17. A normal trip shows no flag; "Borrar ruta" hides it.
- **Console:** no new errors on load or on route calculation (localhost CORS for reports/reimaginaciones, favicon 404, "No safe route found" for the 10 unroutable scan pairs, one snap-distance warning).

**v0.17 - Painted Lanes Unprotected, Main Roads Last Resort, "No Safe Route" Flag (December 2026)**
- **Safe percentages are not comparable with v0.16 or earlier.** Painted ciclocarriles no longer count as protected, so the same route can now score lower. Use the v0.17 figures below as the new baseline.
- **What changed (section 10, "Road ratings" and "No safe route flag"):**
  - Painted ciclocarriles take the rating of the street they lie on.
  - Busy main roads get weight 100,000.
  - A route that still needs a main road is flagged, and the planner shows it as "Ruta menos segura".
  - Segregated lanes, sendas, footway and street weights, the snapping, the one-way rules, transfers, GraphHopper and navigation are unchanged.
- **Tests (headless Chrome, same data, v0.16 code → v0.17):**

  | Measure | v0.16 | v0.17 |
  |---|---|---|
  | Graph nodes / links / transfers | 86,629 / 200,773 / 8,130 | unchanged |
  | Components / largest | 102 / 98.5% | unchanged |
  | Contraflow links / ciclocarril links / ciclocarril one-direction links | 27 / 174 / 142 | unchanged |
  | 55-route test: routes found | 56 (the 55, plus route 2 since v0.16) | 56 |
  | Average safe % (56 routes) | 62.5 | **54.6** |
  | Routes changed | | 29 of 56 |
  | Average length change | | +1.7% (−10.6% to +25.8%); +3.3% over the 29 changed |
  | Routes flagged "no safe route" | | **0** |
  | Wrong-way on streets / segregated lanes | 0 / 0 m | 0 / 0 m |
  | Ciclocarril against the flow (parallel measure) | 80 m | 9 m |

  - **Segregated-lane check:** all 29 changed routes had used a painted ciclocarril, and none of the 27 routes that hadn't changed. No route uses a ciclocarril link now: a painted lane rated as a quiet street costs the same as the street, and getting onto it from the OSM network needs a dismount, so A* takes the street or pavement beside it.
  - **Safe % went up** on 5 of the changed routes (11, 29, 43, 44, 58), because they now reach a segregated lane instead. On the other changed routes it went down, by up to 48 points (route 38: 48 → 0%).
- **Palacio trip.**
  - **Points:** from the Avenida de José Manuel Palacio ciclocarril at the Parque de Moreda entrance (43.53637,-5.68897, 5 m from the lane's west end) to the far end of the Carril bici Parque Moreda (43.53916,-5.67758).
  - **v0.16:** 1.01 km at 99% "safe", 987 m of it on the Palacio ciclocarril.
  - **v0.17:** 1.21 km at 99%, with 1,204 m on the park lane and a 4 m dismount (not shown, since it is under 5 m). Steps: "Sigue por Carril bici Parque Moreda, 1,5 km" → "Llegada a tu destino". Not flagged.
  - The park lane is connected at both ends, and both end nodes are in the main component: the west end joins the Carril bici de La Calzada, the east end the Carril bici de Poniente - Fomento.
- **Named cases:** Fombica → Calzada, Emilio Tuya → Carlos III and Ventura ↔ Melquíades are identical; none is flagged.
- **City trips:**

  | Trip | v0.16 | v0.17 |
  |---|---|---|
  | 1 | 11.44 km, 80% (3.2 km of ciclocarril) | 11.80 km, 79% |
  | 4 | 7.72 km, 88% | 7.71 km, 85% |
  | Other 8 | | identical |

  None is flagged.
- **Stand-in trip** (43.5405,-5.6555 → 43.5255,-5.6625): unchanged, 2.34 km at 34%.
- **The flag in practice:**
  - In a city-wide scan of 300 random pairs (281 with a route), no route was flagged.
  - Every node on a main-road ciclocarril also has a dismount or footway link, and main roads are only in the graph where a ciclocarril or the Palacio ways lie. So a trip that could only be ridden on a main road without one gets no route at all, not a flagged one.
  - The flag and the unsafe-only view were checked at 390×844 by cutting the dismounts of one Palacio node in the test page only. The result: a red flag box, the "⚠️ Ruta menos segura · 3.7 km · 15 min · 🔴 88% protegida" tab beside the unchanged ⚡ Rápida tab, 98 m drawn red ("100 m" in the text), and no horizontal overflow. With GraphHopper failing (placeholder key), the single-route view shows the same flag and title.
- **Console:** no new errors on load or on route calculation. The only messages are the localhost CORS and favicon errors, the GraphHopper 401, "No safe route found" for unreachable random pairs, and one snap-distance warning for a random point far from the network.

**v0.16 - Shared Segments Keep the Cheaper Link (December 2026)**
- **The bug:** when two layers added a link between the same two nodes, the layer loaded last won. Footways overwrote 3,309 of the 3,441 lane segments, which were routed as pavements (weight 2) and drawn orange.
- **The fix:** `safeRoutingBuildGraph()` now keeps the cheaper link with its own type, name, direction and flags (section 10). Weights, one-way rules, snapping, distances and navigation are unchanged.
- **Tests (headless Chrome, same data, v0.15 code → v0.16):**

  | Measure | v0.15 | v0.16 |
  |---|---|---|
  | Graph nodes | 86,629 | 86,629 |
  | Links from the layers | 184,513 | 184,513 |
  | Links including transfers | 192,527 | 200,773 |
  | Transfers | 4,007 | 8,130 |
  | Components / largest | 112 / 98.4% | 102 / 98.5% |
  | Contraflow links | 27 | 27 |
  | Ciclocarril links | 174 | 174 |
  | Routes found (of the 55 found in v0.15) | 55 | 55, plus 1 more (route 2) |
  | Routes changed | | **49** |
  | Average safe % | 24.6 | **62.3** |
  | Average length | | **+3.1%** (−33.7% to +37.8%) |
  | Wrong-way on streets / segregated lanes | 0 / 0 m | 0 / 0 m |
  | Ciclocarril against the flow | 99 m | 80 m |
  | Overrides used against the OSM arrow (by design) | 20 m | 94 m |

  - The link count including transfers **rises** because of the transfers. The layers' own link count is unchanged.
- **Why routes changed:**
  - **The lane relabelling alone** (tested with the new transfers removed): 46 routes changed, average safe % 59.2, length +5.4%. This matches the investigation's prediction exactly.
  - **The extra transfers:** they change 3 more routes (5, 8 and 53, each adding one new dismount: safe 0→77%, 62→72% and 0→50%) and shift 19 routes slightly. They also shorten routes on average, which is why the overall length change is +3.1% rather than +5.4%.
  - **The 120 residential→pedestrian merges** (street segments shared with a footway) change no route.
  - No route's safe % went down.
- **Stand-in trip** (43.5405,-5.6555 → 43.5255,-5.6625):
  - It went from 2.27 km at 0% safe to **2.34 km at 34% safe**, on the El Llano lane: "Sigue por Carril bici Avenida de El Llano, 750 m" → Gaspar García Laviana → Parque de Los Pericones. The first five steps are unchanged (Calle Caridad, Marqués de Casa Valdés, Ruíz Gómez, Uría).
  - **Map colours:** before, one orange line of 2,265 m. Now 825 m green plus 1,480 m orange.
  - The seafront lane path still loses at pavement weight 2 (cause B).
- **Named cases:**
  - Fombica, Emilio Tuya, and Ventura ↔ Melquíades in both directions are unchanged. Emilio Tuya still has the 1 m oracle artefact.
  - All 10 city trips changed, and every one found a route:

    | Trip | v0.15 | v0.16 |
    |---|---|---|
    | 1 | 10.86 km, 55% | 11.44 km, 80% |
    | 2 | 7.09 km, 35% | 8.03 km, 78% |
    | 3 | 6.10 km, 24% | 6.68 km, 79% |
    | 4 | 7.16 km, 62% | 7.72 km, 88% |
    | 5 | 6.36 km, 32% | 6.09 km, 88% |
    | 6 | 4.12 km, 54% | 4.10 km, 56% |
    | 7 | 6.09 km, 41% | 7.46 km, 91% |
    | 8 | 6.90 km, 19% | 6.93 km, 91% |
    | 9 | 4.28 km, 34% | 4.90 km, 95% |
    | 10 | 5.13 km, 34% | 4.36 km, 93% |

- **One-way checks:**
  - The José Manuel Palacio ways stay forward-only, with no reverse link.
  - Sanz Crespo, the unnamed cycleway and the cycleway roundabout (the overrides) are now bike in both directions; before, they were mostly pedestrian.
- **Console:** no new errors. On load the only error is the localhost favicon 404. Later come the GraphHopper 401 (placeholder key) and "No safe route found" for the random pairs that have no route.

**v0.15 - Main Roads for Ciclocarril Matching + Segregated-Lane Overrides (December 2026)**
- Three OSM one-way segregated ways are routed two-way through `SAFE_ROUTING_TWO_WAY_OVERRIDES` (section 10).
- `scripts/export-network.py` can write `data/network/main-roads.geojson` (`--only main-roads`). `map.js` uses it only to match ciclocarriles, and if it is missing it warns once and falls back to streets.
- **55-route test (headless Chrome).** "v0.14" is the current code with the override list emptied and no main-roads file.

  | Measure | v0.14 | After |
  |---|---|---|
  | Wrong-way on streets | 0 m | 0 m |
  | Wrong-way on segregated lanes (incl. José Manuel Palacio) | 0 m | 0 m |
  | Ciclocarril against, new measure (streets + main roads) | 8,136 m | 99 m |
  | Ciclocarril against, old measure (streets + main roads) | 11,044 m | 722 m |
  | Ciclocarril against, new measure (streets only, as reported in v0.14) | 0 m | 554 m |
  | Routes found | 55 | 55 |
  | Length change | | average −0.8% (−14.9% to +6.9%) |
  | Average safe % | 26.2 | 24.6 |
  | Graph nodes | 86,629 | 86,629 |
  | Graph links | 192,597 | 192,527 |

  - The streets-only rise is the Plaza de Europa / Alfredo Truán / José Manuel Palacio side streets, which run the other way to the main carriageway the lane is painted on.
  - The remaining 99 m is mostly 10 m per route on a 101 m segment beside Calle Alfredo Truán. 8 of its 10 points follow Avenida de la Costa, and the segment-level majority wins.
  - 10–20 m per route uses Sanz Crespo against its OSM tag, which is by design.
  - Graph nodes are unchanged, so no main-road geometry is in the graph.
- **What changed:**
  - **The override alone:** only route 13 changed. It now uses 10 m of Sanz Crespo against the OSM arrow, with the same length and safe %.
  - **Main roads:** 17 routes changed. 12 had ridden a ciclocarril against the flow; the other 5 gained a lane direction v0.14 had wrongly blocked.
  - **Segregated lanes:** of the 23 routes that use one, 11 changed. All 11 changed because of ciclocarril directions, not the segregated lanes.
  - **Main roads:** no route rides one. Routes run more metres beside main roads only on pavements (+475 m in total) and on one segregated lane (route 41, +230 m).
  - **Named cases:** Fombica, Emilio Tuya, Ventura and Melquíades, and city trips 1, 2, 4, 6, 7 and 10 are unchanged. Trips 3, 5, 8 and 9 changed: trip 3 went from 6.05 km at 32% to 6.10 km at 24%, trip 5 from 6.52 km at 26% to 6.36 km at 32%, trip 8 from 6.87 km at 16% to 6.90 km at 19%, and trip 9 from 4.07 km at 36% to 4.28 km at 34%.
- **Console:** no new errors with the file present. Without it, there is one warning plus the browser's own 404 line.

**v0.14 - Ciclocarriles Follow the Street's One-Way (December 2026)**
- Each ciclocarril segment is matched (within 8 m, roughly parallel) to the OSM street it lies on and takes that street's direction, using `safeRoutingDirection()`: one-way, roundabout or bike contraflow. Segregated lanes and sendas are unchanged. Unmatched segments stay two-way.
- **55-route test (headless Chrome, same 60 random centre pairs):**

  | Measure | Before (v0.13) | After |
  |---|---|---|
  | Wrong-way on streets / one-way bike ways | 0 m | 0 m |
  | Ciclocarril against the flow, new measure | 6,911 m | **0 m** |
  | Ciclocarril against the flow, old measure | 14,321 m | 7,709 m |
  | Routes found | 55 | 55, none lost |
  | Length change | | average +0.1% (−15.5% to +14.6%) |
  | Average safe % | 35.4 | 26.2 |
  | Graph links | 192,666 | 192,597 |
  | Contraflow links | 24 | 27 |
  | Components / largest | 112 / 98.4% | 112 / 98.4% |

  - The new measure samples every 10 m of a ciclocarril edge and compares it with the nearest parallel street.
  - The old measure checks only an edge's midpoint against any one-way segment within 8 m. All of its remaining 7,709 m is on 10 edges where that nearest one-way segment is a cross street at 40–90°, so it is a test artefact.
  - Average safe % falls because ciclocarriles ridden against the flow had counted as protected.
- **Changed routes:** 27 of the 55 routes changed, all of which had ridden a ciclocarril against a parallel one-way street. The other 28 are identical. Of the 15 routes that use a segregated lane, the 8 without such a ciclocarril stretch are identical.
- **Named cases:**
  - Fombica → Calzada, Emilio Tuya → Carlos III, Melquíades → Ventura and city trips 1, 2, 4, 6, 7 and 10 are unchanged.
  - Ventura → Melquíades (westbound): 0.24 km at 70% → 0.31 km at 0%. The 70% came from riding the ciclocarril against the flow. The route is now on pavements, and its steps still borrow the one-way street names (cause 3).
  - City trips 3, 5, 8 and 9 changed. Their safe % fell, for example trip 5 went from 42% to 26%.
- No new console errors.

---

## Planned Features

### Short Term
- Fix data persistence issue (reports disappearing after redeploy)
- Report clustering (Leaflet.markercluster for dense areas)
- Admin moderation / pre-approval workflow

### Medium Term
- User authentication (email/password)
- Email notifications (admin alerts, status updates)
- Heat map view for problem areas
- Comments on Reimagina Gijón visions

### Long Term
- Safe-route routing (cycling infrastructure only)
- Multi-language (Spanish, Asturian, English)
- Public API for other orgs
- Mobile app (iOS/Android)

---

*Last updated: December 2026 (v0.19)*