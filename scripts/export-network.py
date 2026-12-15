#!/usr/bin/env python3
"""
Export Gijón's street and footway network from OpenStreetMap (Overpass API)
to static GeoJSON files used by the safe-routing graph in map.js.

Run by hand from the repo root, then commit the output:

    python scripts/export-network.py                     # all files
    python scripts/export-network.py --only main-roads   # just one file (others untouched)

Writes:
    data/network/streets.geojson     highway=residential|tertiary|unclassified|living_street|pedestrian|service
    data/network/footways.geojson    highway=footway|path|cycleway
    data/network/main-roads.geojson  highway=motorway|trunk|primary|secondary (+ _link). map.js uses
                                     it to give ciclocarriles the direction (and rating) of the road
                                     they are painted on, and as the last-resort layer of the routing
                                     graph. Ways closed to bikes (motorway, motorroad=yes, bicycle=no,
                                     access=no|private without a bicycle allowance) are kept in the
                                     file so map.js can see them, and map.js leaves them out of the graph.
    data/network/manifest.json       export date, feature counts, bbox, tags kept

Properties: osm_id + KEEP_TAGS (null when missing) + DIRECTION_TAGS (only when
present: oneway:bicycle, junction, cycleway[:left|:right|:both][:oneway]).
main-roads keeps only MAIN_ROAD_TAGS (highway, name, oneway + ACCESS_TAGS) + DIRECTION_TAGS.
ACCESS_TAGS (motorroad, bicycle, access, motorcar, highway) are kept for main-roads and streets,
so map.js can tell which ways are closed to bikes.

With --only, the other files are not fetched or rewritten; the manifest keeps their
entries and records the new file with its own exported_at.

If a request fails it is retried up to 3 times with backoff. If the whole
bbox still fails, it is split into 4 tiles and the results are merged
(deduplicated by OSM way id). If anything still fails, the script exits with
an error and leaves the existing files untouched.

Standard library only: no pip install needed.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "gijon-oxmap-network-export/1.0"

# Gijón bounding box (same as backend geographic validation)
BBOX = {"south": 43.47, "west": -5.73, "north": 43.58, "east": -5.58}

CATEGORIES = {
    "streets": ["residential", "tertiary", "unclassified", "living_street", "pedestrian", "service"],
    "footways": ["footway", "path", "cycleway"],
    # Ciclocarril matching + last-resort routing. motorway/motorway_link are included so map.js
    # can see them, and are always treated as closed to bikes there.
    "main-roads": ["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
                   "secondary", "secondary_link"],
}

# Tags that say whether a way is closed to bikes (read by safeRoutingIsBannedForBikes in map.js)
ACCESS_TAGS = ["motorroad", "bicycle", "access", "motorcar", "highway"]

KEEP_TAGS = ["highway", "name", "oneway", "lanes", "maxspeed", "access", "bicycle", "motorroad", "motorcar"]

# main-roads.geojson only needs what the direction matching reads (safeRoutingDirection
# in map.js): oneway, plus the DIRECTION_TAGS below (oneway:bicycle, junction, cycleway*),
# and the ACCESS_TAGS for the banned-for-bikes rule.
MAIN_ROAD_TAGS = ["highway", "name", "oneway", "motorroad", "bicycle", "access", "motorcar"]
# Footways are walking links in map.js (never banned), so they don't need motorroad/motorcar
FOOTWAY_TAGS = ["highway", "name", "oneway", "lanes", "maxspeed", "access", "bicycle"]
CATEGORY_TAGS = {"main-roads": MAIN_ROAD_TAGS, "footways": FOOTWAY_TAGS}

# Direction tags for bikes: legal contraflow (oneway:bicycle=no, cycleway*=opposite /
# opposite_lane / opposite_track, cycleway:*:oneway=-1) and roundabouts (one-way by
# default). Written only when present, so the files don't grow by a null per tag.
DIRECTION_TAGS = [
    "oneway:bicycle", "junction",
    "cycleway", "cycleway:left", "cycleway:right", "cycleway:both",
    "cycleway:left:oneway", "cycleway:right:oneway", "cycleway:both:oneway",
]

MAX_RETRIES = 3
REQUEST_TIMEOUT_S = 200  # client-side; the Overpass [timeout] is 180

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "data", "network")


class ExportError(Exception):
    pass


def build_query(highways, bbox):
    # Bbox as a filter on the way (not a global [bbox:] setting) so that
    # `out geom` returns each way's full geometry, even past the tile edge.
    b = "{south},{west},{north},{east}".format(**bbox)
    regex = "^(" + "|".join(highways) + ")$"
    return '[out:json][timeout:180];way["highway"~"{}"]({});out geom;'.format(regex, b)


def fetch_overpass(query, label):
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            req = urllib.request.Request(OVERPASS_URL, data=data, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_S) as resp:
                body = resp.read().decode("utf-8")
            result = json.loads(body)  # Overpass error pages are HTML/text, not JSON
            remark = result.get("remark", "")
            if "runtime error" in remark or "timed out" in remark:
                raise ExportError("Overpass remark: " + remark)
            return result.get("elements", [])
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ExportError, OSError) as err:
            last_err = err
            print("  ! {} attempt {}/{} failed: {}".format(label, attempt, MAX_RETRIES, err))
            if attempt < MAX_RETRIES:
                wait = 10 * 2 ** (attempt - 1)  # 10 s, 20 s
                print("    retrying in {} s...".format(wait))
                time.sleep(wait)
    raise ExportError("{} failed after {} attempts: {}".format(label, MAX_RETRIES, last_err))


def split_bbox(bbox):
    mid_lat = (bbox["south"] + bbox["north"]) / 2
    mid_lon = (bbox["west"] + bbox["east"]) / 2
    return [
        {"south": bbox["south"], "west": bbox["west"], "north": mid_lat, "east": mid_lon},
        {"south": bbox["south"], "west": mid_lon, "north": mid_lat, "east": bbox["east"]},
        {"south": mid_lat, "west": bbox["west"], "north": bbox["north"], "east": mid_lon},
        {"south": mid_lat, "west": mid_lon, "north": bbox["north"], "east": bbox["east"]},
    ]


def fetch_category(name, highways):
    print("Fetching {} ({})...".format(name, ", ".join(highways)))
    try:
        return fetch_overpass(build_query(highways, BBOX), name), False
    except ExportError as err:
        print("  Whole bbox failed ({}). Splitting into 4 tiles...".format(err))

    merged = {}
    for i, tile in enumerate(split_bbox(BBOX), 1):
        elements = fetch_overpass(build_query(highways, tile), "{} tile {}/4".format(name, i))
        for el in elements:
            if el.get("type") == "way":
                merged[el["id"]] = el  # dedupe ways crossing tile borders
    return list(merged.values()), True


def to_feature(el, keep_tags=KEEP_TAGS):
    geom = el.get("geometry") or []
    coords = [[pt["lon"], pt["lat"]] for pt in geom if pt]
    if len(coords) < 2:
        return None
    tags = el.get("tags", {})
    props = {"osm_id": el["id"]}
    for key in keep_tags:
        props[key] = tags.get(key)
    for key in DIRECTION_TAGS:
        if key in tags:
            props[key] = tags[key]
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {"type": "LineString", "coordinates": coords},
    }


def parse_only(argv):
    """--only NAME[,NAME] → list of category names, or None for all."""
    if "--only" not in argv:
        return None
    i = argv.index("--only")
    if i + 1 >= len(argv):
        print("ERROR: --only needs a name: " + ", ".join(CATEGORIES), file=sys.stderr)
        sys.exit(2)
    names = [n.strip() for n in argv[i + 1].split(",") if n.strip()]
    unknown = [n for n in names if n not in CATEGORIES]
    if unknown or not names:
        print("ERROR: unknown category {} (choose from: {})".format(unknown, ", ".join(CATEGORIES)), file=sys.stderr)
        sys.exit(2)
    return names


def main():
    only = parse_only(sys.argv[1:])
    collections = {}
    tiled = {}
    try:
        for name, highways in CATEGORIES.items():
            if only is not None and name not in only:
                continue
            elements, was_tiled = fetch_category(name, highways)
            keep = CATEGORY_TAGS.get(name, KEEP_TAGS)
            features = [f for f in (to_feature(el, keep) for el in elements if el.get("type") == "way") if f]
            if not features:
                raise ExportError("{}: Overpass returned 0 ways, refusing to write an empty file".format(name))
            features.sort(key=lambda f: f["properties"]["osm_id"])  # stable diffs between exports
            collections[name] = {"type": "FeatureCollection", "features": features}
            tiled[name] = was_tiled
            print("  ✓ {}: {} ways".format(name, len(features)))
    except ExportError as err:
        print("\nERROR: {}\nExisting files in data/network/ were NOT changed.".format(err), file=sys.stderr)
        sys.exit(1)

    os.makedirs(OUT_DIR, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    if only is not None and os.path.exists(manifest_path):
        # Partial export: keep the other files' entries and the main export date
        with open(manifest_path, encoding="utf-8") as fh:
            manifest = json.load(fh)
        manifest.setdefault("files", {})
    else:
        manifest = {
            "exported_at": now,
            "source": "OpenStreetMap via Overpass API (" + OVERPASS_URL + ")",
            "license": "© OpenStreetMap contributors, ODbL",
            "bbox": BBOX,
            "tags": KEEP_TAGS + DIRECTION_TAGS,
            "files": {},
        }

    # Write everything to temp files first, then swap in, so a crash
    # mid-write never leaves a half-updated set of files.
    pending = []
    for name, fc in collections.items():
        filename = name + ".geojson"
        path = os.path.join(OUT_DIR, filename)
        with open(path + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(fc, fh, ensure_ascii=False, separators=(",", ":"))
        pending.append((path + ".tmp", path))
        manifest["files"][filename] = {
            "features": len(fc["features"]),
            "highway": CATEGORIES[name],
            "tiled": tiled[name],
        }
        if name in CATEGORY_TAGS:
            manifest["files"][filename]["tags"] = CATEGORY_TAGS[name] + DIRECTION_TAGS
        if name == "main-roads":
            manifest["files"][filename]["use"] = ("ciclocarril direction and rating; last-resort routing layer "
                                                  "(ways closed to bikes are left out of the graph)")
        if only is not None:
            manifest["files"][filename]["exported_at"] = now
    with open(manifest_path + ".tmp", "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    pending.append((manifest_path + ".tmp", manifest_path))

    for tmp, final in pending:
        os.replace(tmp, final)

    print("\n✓ Export complete → data/network/")
    for filename, info in manifest["files"].items():
        if only is not None and filename[:-len(".geojson")] not in only:
            continue
        size_kb = os.path.getsize(os.path.join(OUT_DIR, filename)) / 1024
        print("  {}: {} features ({:.0f} KB)".format(filename, info["features"], size_kb))


if __name__ == "__main__":
    main()
