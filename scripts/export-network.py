#!/usr/bin/env python3
"""
Export Gijón's street and footway network from OpenStreetMap (Overpass API)
to static GeoJSON files used by the safe-routing graph in map.js.

Run by hand from the repo root, then commit the output:

    python scripts/export-network.py

Writes:
    data/network/streets.geojson   highway=residential|tertiary|unclassified|living_street|pedestrian|service
    data/network/footways.geojson  highway=footway|path|cycleway
    data/network/manifest.json     export date, feature counts, bbox, tags kept

Properties: osm_id + KEEP_TAGS (null when missing) + DIRECTION_TAGS (only when
present: oneway:bicycle, junction, cycleway[:left|:right|:both][:oneway]).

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
}

KEEP_TAGS = ["highway", "name", "oneway", "lanes", "maxspeed", "access", "bicycle"]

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


def to_feature(el):
    geom = el.get("geometry") or []
    coords = [[pt["lon"], pt["lat"]] for pt in geom if pt]
    if len(coords) < 2:
        return None
    tags = el.get("tags", {})
    props = {"osm_id": el["id"]}
    for key in KEEP_TAGS:
        props[key] = tags.get(key)
    for key in DIRECTION_TAGS:
        if key in tags:
            props[key] = tags[key]
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {"type": "LineString", "coordinates": coords},
    }


def main():
    collections = {}
    tiled = {}
    try:
        for name, highways in CATEGORIES.items():
            elements, was_tiled = fetch_category(name, highways)
            features = [f for f in (to_feature(el) for el in elements if el.get("type") == "way") if f]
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
    manifest = {
        "exported_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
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
    manifest_path = os.path.join(OUT_DIR, "manifest.json")
    with open(manifest_path + ".tmp", "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    pending.append((manifest_path + ".tmp", manifest_path))

    for tmp, final in pending:
        os.replace(tmp, final)

    print("\n✓ Export complete → data/network/")
    for filename, info in manifest["files"].items():
        size_kb = os.path.getsize(os.path.join(OUT_DIR, filename)) / 1024
        print("  {}: {} features ({:.0f} KB)".format(filename, info["features"], size_kb))


if __name__ == "__main__":
    main()
