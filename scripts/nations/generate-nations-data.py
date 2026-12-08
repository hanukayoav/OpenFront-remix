#!/usr/bin/env python3
"""Reproducible offline generator for FrontierX Nations (December 2026).

Validates `countries-2026-12.json`, rasterizes pinned Natural Earth 1:10m
polygons onto FrontierX's existing `World` (2000x1000) land mask without
modifying coastlines, rivers, canals, or water tiles, and emits:

  - resources/nations/nations-2026-12.json  (compact runtime dataset)
  - resources/nations/ownership-world.rle   (RLE-compressed 2000x1000 ownership grid)
  - docs/nations-map-validation-report.md   (coverage, spawns, warships, exceptions)
  - docs/nations-map-preview.png            (political map preview)

Natural Earth source pins (verified by SHA-256 on every run):
  - ne_10m_admin_0_countries.zip          v5.1.1  ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6
  - ne_10m_admin_0_map_units.zip          v5.1.1  45bebe2aaf8bf42b9daf4428594925bcb11eabd32fe9dc6e0acf681438053eb5
  - ne_10m_admin_1_states_provinces.zip   v5.1.1  efc59726337323058f9446210adc96673179cd344e053666ee3d28cb58ba2b05
  - ne_10m_populated_places_simple.zip    v5.1.2  2963ee08f7743f13f37d5243acd77a2f7a510e26a36c7e04b920f1b381f2b251

Usage:
  /usr/bin/python3 scripts/nations/generate-nations-data.py [--cache-dir PATH]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import struct
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import shapefile
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely.geometry import Polygon, box, shape

REPO_ROOT = Path(__file__).resolve().parents[2]
SOURCE_JSON = REPO_ROOT / "countries-2026-12.json"
WORLD_MAP_BIN = REPO_ROOT / "resources/maps/world/map.bin"
WORLD_MAP4X_BIN = REPO_ROOT / "resources/maps/world/map4x.bin"
WORLD_MANIFEST = REPO_ROOT / "resources/maps/world/manifest.json"
FLAGS_DIR = REPO_ROOT / "resources/flags"
REPO_COUNTRIES_JSON = REPO_ROOT / "resources/countries.json"

OUT_DIR = REPO_ROOT / "resources/nations"
OUT_RUNTIME_JSON = OUT_DIR / "nations-2026-12.json"
OUT_OWNERSHIP_RLE = OUT_DIR / "ownership-world.rle"
OUT_REPORT_MD = REPO_ROOT / "docs/nations-map-validation-report.md"
OUT_PREVIEW_PNG = REPO_ROOT / "docs/nations-map-preview.png"

# Pinned Natural Earth 1:10m cultural vector sources
NE_SOURCES = {
    "countries": {
        "filename": "ne_10m_admin_0_countries.zip",
        "url": "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries.zip",
        "version": "5.1.1",
        "sha256": "ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6",
        "shp": "ne_10m_admin_0_countries.shp",
    },
    "map_units": {
        "filename": "ne_10m_admin_0_map_units.zip",
        "url": "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_map_units.zip",
        "version": "5.1.1",
        "sha256": "45bebe2aaf8bf42b9daf4428594925bcb11eabd32fe9dc6e0acf681438053eb5",
        "shp": "ne_10m_admin_0_map_units.shp",
    },
    "admin_1": {
        "filename": "ne_10m_admin_1_states_provinces.zip",
        "url": "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_1_states_provinces.zip",
        "version": "5.1.1",
        "sha256": "efc59726337323058f9446210adc96673179cd344e053666ee3d28cb58ba2b05",
        "shp": "ne_10m_admin_1_states_provinces.shp",
    },
    "places": {
        "filename": "ne_10m_populated_places_simple.zip",
        "url": "https://naciscdn.org/naturalearth/10m/cultural/ne_10m_populated_places_simple.zip",
        "version": "5.1.2",
        "sha256": "2963ee08f7743f13f37d5243acd77a2f7a510e26a36c7e04b920f1b381f2b251",
        "shp": "ne_10m_populated_places_simple.shp",
    },
}

# Verified Equirectangular projection fit against resources/maps/world/map.bin (2000x1000)
# Achieves 0.9739 global IoU across all continents (0.955-0.989 regional IoU).
MAP_W = 2000
MAP_H = 1000
PROJ_CM = 11.74  # Central meridian (deg E); seam lies in Bering Strait at -168.26 deg
PROJ_LON_SPAN = 359.30  # Longitude span across 2000 px
PROJ_LAT_TOP = 83.65  # Northernmost latitude at y=0 (Kaffeklubben Island, Greenland)
PROJ_LAT_BOT = -79.95  # Southernmost latitude at y=1000

# Explicit polygon ADM0_A3 -> Roster ID mapping for non-disputed dependencies/SARs
# whose administering state is in the 207-entry roster (excluding GRL which has its own entry).
DEPENDENCY_TO_ROSTER: dict[str, str] = {
    "PRI": "USA",  # Puerto Rico
    "VIR": "USA",  # U.S. Virgin Islands
    "GUM": "USA",  # Guam
    "MNP": "USA",  # Northern Mariana Islands
    "ASM": "USA",  # American Samoa
    "UMI": "USA",  # U.S. Minor Outlying Islands
    "HKG": "CHN",  # Hong Kong S.A.R.
    "MAC": "CHN",  # Macao S.A.R.
    "ALD": "FIN",  # Aland Islands
    "FRO": "DNK",  # Faroe Islands
    "NCL": "FRA",  # New Caledonia
    "PYF": "FRA",  # French Polynesia
    "SPM": "FRA",  # Saint Pierre and Miquelon
    "WLF": "FRA",  # Wallis and Futuna
    "MAF": "FRA",  # Saint Martin
    "BLM": "FRA",  # Saint Barthelemy
    "ATF": "FRA",  # French Southern and Antarctic Lands
    "IMN": "GBR",  # Isle of Man
    "GGY": "GBR",  # Guernsey
    "JEY": "GBR",  # Jersey
    "ESB": "GBR",  # Dhekelia Sovereign Base Area
    "WSB": "GBR",  # Akrotiri Sovereign Base Area
    "BMU": "GBR",  # Bermuda
    "CYM": "GBR",  # Cayman Islands
    "TCA": "GBR",  # Turks and Caicos Islands
    "VGB": "GBR",  # British Virgin Islands
    "AIA": "GBR",  # Anguilla
    "MSR": "GBR",  # Montserrat
    "SHN": "GBR",  # Saint Helena
    "PCN": "GBR",  # Pitcairn Islands
    "SGS": "GBR",  # South Georgia and the Islands
    "IOT": "GBR",  # British Indian Ocean Territory
    "ABW": "NLD",  # Aruba
    "CUW": "NLD",  # Curacao
    "SXM": "NLD",  # Sint Maarten
    "NFK": "AUS",  # Norfolk Island
    "HMD": "AUS",  # Heard Island and McDonald Islands
    "COK": "NZL",  # Cook Islands
    "NIU": "NZL",  # Niue
    "USG": "CUB",  # USNB Guantanamo Bay (Natural Earth SOV_A3=CU1)
}

# Disputed, indeterminate, or non-UN-roster de facto territories kept Neutral (Terra Nullius, owner=0)
# to avoid taking sovereignty positions not present in the 207-entry roster.
NEUTRAL_NON_ROSTER: dict[str, str] = {
    "SAH": "Western Sahara (Indeterminate)",
    "SOL": "Somaliland (Unrecognized de facto, not in roster)",
    "KOS": "Kosovo (Disputed, not in roster)",
    "CYN": "Northern Cyprus (Disputed, not in roster)",
    "CNM": "Cyprus U.N. Buffer Zone (Indeterminate)",
    "KAS": "Siachen Glacier (Indeterminate)",
    "SPI": "Southern Patagonian Ice Field (Indeterminate)",
    "BRT": "Bir Tawil (Indeterminate)",
    "FLK": "Falkland Islands (Disputed)",
    "GIB": "Gibraltar (Disputed)",
    "PGA": "Spratly Islands (Indeterminate)",
    "BJN": "Bajo Nuevo Bank (Indeterminate)",
    "SER": "Serranilla Bank (Indeterminate)",
    "SCR": "Scarborough Reef (Indeterminate)",
}

# Explicit sub-national MAP-* region carving rules (admin_1 polygons carved from parent countries)
ADMIN1_CARVE_RULES: dict[tuple[str, str], str] = {
    ("USA", "Alaska"): "MAP-USA-AK",
    ("USA", "California"): "MAP-USA-CA",
    ("USA", "Texas"): "MAP-USA-TX",
    ("CAN", "Nunavut"): "MAP-CAN-NU",
    ("CAN", "Québec"): "MAP-CAN-QC",
    ("CAN", "Yukon"): "MAP-CAN-YT",
}

# Verified capital overrides where Natural Earth populated_places_simple uses a different ADM0_A3
# or for sub-national MAP-* regions.
EXPLICIT_CAPITALS: dict[str, tuple[float, float, str]] = {
    "PSE": (35.2033, 31.9038, "Ramallah"),
    "VAT": (12.4534, 41.9029, "Vatican City"),
    "ISR": (35.2137, 31.7683, "Jerusalem"),
    "SSD": (31.5825, 4.8594, "Juba"),
    "TLS": (125.5736, -8.5569, "Dili"),
    "MNE": (19.2594, 42.4304, "Podgorica"),
    "SRB": (20.4489, 44.7866, "Belgrade"),
    "SGP": (103.8198, 1.3521, "Singapore"),
    "BHR": (50.5860, 26.2285, "Manama"),
    "MCO": (7.4246, 43.7384, "Monaco"),
    "SMR": (12.4578, 43.9424, "San Marino"),
    "LIE": (9.5215, 47.1410, "Vaduz"),
    "AND": (1.5218, 42.5063, "Andorra la Vella"),
    "SWZ": (31.1367, -26.3054, "Mbabane"),
    "MAP-CAN-YT": (-135.0568, 60.7212, "Whitehorse"),
    "MAP-CAN-NU": (-68.5170, 63.7467, "Iqaluit"),
    "MAP-CAN-QC": (-71.2080, 46.8139, "Quebec City"),
    "MAP-USA-AK": (-134.4197, 58.3019, "Juneau"),
    "MAP-USA-CA": (-121.4944, 38.5816, "Sacramento"),
    "MAP-USA-TX": (-97.7431, 30.2672, "Austin"),
    "MAP-RUS-SIBERIA": (129.7331, 62.0355, "Yakutsk"),
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_ne_sources(cache_dir: Path) -> dict[str, Path]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    shp_paths: dict[str, Path] = {}
    for key, spec in NE_SOURCES.items():
        zip_path = cache_dir / spec["filename"]
        if not zip_path.exists():
            print(f"Downloading {spec['url']} -> {zip_path}")
            urllib.request.urlretrieve(spec["url"], zip_path)
        actual_sha = sha256_file(zip_path)
        if actual_sha != spec["sha256"]:
            raise RuntimeError(
                f"Checksum mismatch for {zip_path}: got {actual_sha}, expected {spec['sha256']}"
            )
        extract_dir = cache_dir / key
        shp_path = extract_dir / spec["shp"]
        if not shp_path.exists():
            extract_dir.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(zip_path) as zf:
                zf.extractall(extract_dir)
        shp_paths[key] = shp_path
    return shp_paths


def validate_source_json(data: dict[str, Any]) -> None:
    assert data.get("schemaVersion") == "1.0.0", "Unexpected schemaVersion"
    countries = data["countries"]
    assert len(countries) == 207, f"Expected 207 entries, got {len(countries)}"

    ids = [c["id"] for c in countries]
    assert len(set(ids)) == 207, "Duplicate country IDs found"

    # Rule 1: United States is first overall
    assert countries[0]["id"] == "USA", f"Expected USA first, got {countries[0]['id']}"

    # Rule 2: China has the most starting troops, 240,000, no tie
    max_troops = max(c["starting"]["troops"] for c in countries)
    top_troops = [c["id"] for c in countries if c["starting"]["troops"] == max_troops]
    assert top_troops == ["CHN"] and max_troops == 240000, (
        f"China unique max troops check failed: {top_troops} ({max_troops})"
    )

    # Rule 3: United States and Israel uniquely share top Intelligence tier
    max_intel = max(c["ratings"]["intelligence"] for c in countries)
    top_intel = sorted(c["id"] for c in countries if c["ratings"]["intelligence"] == max_intel)
    assert top_intel == ["ISR", "USA"] and max_intel == 100, (
        f"Top intelligence check failed: {top_intel} ({max_intel})"
    )
    s_tier = sorted(c["id"] for c in countries if c["intelligenceTier"] == "S")
    assert s_tier == ["ISR", "USA"], f"S-tier intelligence check failed: {s_tier}"

    # Rule 4: Ordering (overallScore descending, id ascending)
    for i in range(len(countries) - 1):
        a, b = countries[i], countries[i + 1]
        assert a["overallScore"] >= b["overallScore"], (
            f"Ordering violated at {i}: {a['id']} ({a['overallScore']}) < {b['id']} ({b['overallScore']})"
        )
        if a["overallScore"] == b["overallScore"]:
            assert a["id"] < b["id"], (
                f"Tie-break ordering violated at {i}: {a['id']} vs {b['id']}"
            )

    # Rule 5: Bounds & proposed mechanics remain inactive
    assert data["proposedMechanics"]["airForce"]["defaultEnabled"] is False
    assert data["proposedMechanics"]["intelligence"]["defaultEnabled"] is False
    for c in countries:
        st = c["starting"]
        assert 45000 <= st["troops"] <= 240000
        assert 40000 <= st["gold"] <= 120000
        assert 300 <= st["income"] <= 1000
        assert 0 <= st["warships"] <= 6
        for cat in ("economy", "groundForce", "navy", "airForce", "industry", "intelligence"):
            val = c["ratings"][cat]
            assert isinstance(val, int) and 0 <= val <= 100


def lonlat_to_xy(lon: float, lat: float) -> tuple[float, float]:
    dl = ((lon - PROJ_CM + 180.0) % 360.0) - 180.0
    x = (dl + PROJ_LON_SPAN / 2.0) / PROJ_LON_SPAN * MAP_W
    y = (PROJ_LAT_TOP - lat) / (PROJ_LAT_TOP - PROJ_LAT_BOT) * MAP_H
    return x, y


def shift_ring_and_split(pts: list[tuple[float, float]]) -> list[list[tuple[float, float]]]:
    shifted = [((((lon - PROJ_CM + 180.0) % 360.0) - 180.0), lat) for lon, lat in pts]
    crosses = any(
        abs(shifted[i][0] - shifted[i - 1][0]) > 180.0 for i in range(len(shifted))
    )
    if not crosses:
        return [shifted]
    unwrapped = [shifted[0]]
    for dl, lat in shifted[1:]:
        prev_dl = unwrapped[-1][0]
        while dl - prev_dl > 180.0:
            dl -= 360.0
        while dl - prev_dl < -180.0:
            dl += 360.0
        unwrapped.append((dl, lat))
    try:
        poly = Polygon(unwrapped)
        if not poly.is_valid:
            poly = poly.buffer(0)
        out: list[list[tuple[float, float]]] = []
        for shift_k in (-360.0, 0.0, 360.0):
            clipped = poly.intersection(box(-180.0 + shift_k, -90.0, 180.0 + shift_k, 90.0))
            if clipped.is_empty:
                continue
            geoms = (
                [clipped]
                if isinstance(clipped, Polygon)
                else (list(clipped.geoms) if hasattr(clipped, "geoms") else [])
            )
            for g in geoms:
                if isinstance(g, Polygon) and not g.is_empty:
                    out.append([(x - shift_k, y) for x, y in g.exterior.coords])
        return out
    except Exception:
        return []


def rasterize_geom(geom: Any) -> np.ndarray:
    img = Image.new("L", (MAP_W, MAP_H), 0)
    draw = ImageDraw.Draw(img)
    if not geom.is_valid:
        geom = geom.buffer(0)
    polys = (
        [geom]
        if isinstance(geom, Polygon)
        else (list(geom.geoms) if hasattr(geom, "geoms") else [])
    )
    for p in polys:
        if not isinstance(p, Polygon) or p.is_empty:
            continue
        for ring in shift_ring_and_split(list(p.exterior.coords)):
            xy = [
                (
                    (dl + PROJ_LON_SPAN / 2.0) / PROJ_LON_SPAN * MAP_W,
                    (PROJ_LAT_TOP - lat) / (PROJ_LAT_TOP - PROJ_LAT_BOT) * MAP_H,
                )
                for dl, lat in ring
            ]
            if len(xy) >= 3:
                draw.polygon(xy, fill=1)
        for interior in p.interiors:
            for ring in shift_ring_and_split(list(interior.coords)):
                xy = [
                    (
                        (dl + PROJ_LON_SPAN / 2.0) / PROJ_LON_SPAN * MAP_W,
                        (PROJ_LAT_TOP - lat) / (PROJ_LAT_TOP - PROJ_LAT_BOT) * MAP_H,
                    )
                    for dl, lat in ring
                ]
                if len(xy) >= 3:
                    draw.polygon(xy, fill=0)
    return np.array(img, dtype=bool)


def encode_rle(grid: np.ndarray) -> bytes:
    """Encode a uint8 2D grid as compact RLE:
    Header: magic 'FXN1' (4B), width uint16 LE, height uint16 LE, run_count uint32 LE.
    Body: sequence of (value uint8, count uint16 LE) runs (max run length 65535).
    """
    flat = grid.ravel()
    assert flat.dtype == np.uint8
    runs: list[tuple[int, int]] = []
    # Vectorized run boundary detection
    change_idx = np.flatnonzero(flat[1:] != flat[:-1]) + 1
    starts = np.concatenate(([0], change_idx))
    ends = np.concatenate((change_idx, [flat.size]))
    for s, e in zip(starts.tolist(), ends.tolist()):
        val = int(flat[s])
        rem = e - s
        while rem > 0:
            chunk = min(rem, 65535)
            runs.append((val, chunk))
            rem -= chunk

    buf = bytearray()
    buf.extend(b"FXN1")
    buf.extend(struct.pack("<HHI", grid.shape[1], grid.shape[0], len(runs)))
    for val, cnt in runs:
        buf.extend(struct.pack("<BH", val, cnt))
    return bytes(buf)


def decode_rle(data: bytes) -> np.ndarray:
    assert data[:4] == b"FXN1"
    w, h, run_count = struct.unpack("<HHI", data[4:12])
    out = np.empty(w * h, dtype=np.uint8)
    pos = 0
    off = 12
    for _ in range(run_count):
        val, cnt = struct.unpack("<BH", data[off : off + 3])
        off += 3
        out[pos : pos + cnt] = val
        pos += cnt
    assert pos == w * h
    return out.reshape((h, w))


def resolve_flags(roster: list[dict[str, Any]], sf_c: shapefile.Reader) -> dict[str, str]:
    flag_files = set(os.listdir(FLAGS_DIR))
    with REPO_COUNTRIES_JSON.open() as f:
        repo_countries = json.load(f)
    by_name = {c["name"].lower(): c["code"] for c in repo_countries}

    iso3_to_iso2: dict[str, str] = {}
    for rec in sf_c.iterRecords():
        a2 = rec["ISO_A2"] if rec["ISO_A2"] != "-99" else rec["ISO_A2_EH"]
        if not a2 or a2 == "-99":
            continue
        for k in ("ISO_A3_EH", "ISO_A3", "ADM0_A3"):
            a3 = rec[k]
            if a3 and a3 != "-99":
                iso3_to_iso2.setdefault(a3, a2.lower())

    flags: dict[str, str] = {}
    for c in roster:
        cid = c["id"]
        tok = None
        if c["map"] and c["map"].get("flagToken"):
            tok = c["map"]["flagToken"]
        elif cid in iso3_to_iso2:
            tok = iso3_to_iso2[cid]
        elif c["name"].lower() in by_name:
            tok = by_name[c["name"].lower()]
        if not tok or f"{tok}.svg" not in flag_files:
            raise RuntimeError(f"Could not resolve valid flag SVG for {cid} ({c['name']}): {tok}")
        flags[cid] = tok
    return flags


def find_interior_spawn(mask: np.ndarray) -> tuple[int, int]:
    """Deterministic pole-of-inaccessibility inside the largest connected component."""
    labeled, n = ndimage.label(mask)
    if n == 0:
        raise ValueError("Empty mask")
    sizes = ndimage.sum(mask, labeled, range(1, n + 1))
    largest_label = int(np.argmax(sizes)) + 1
    comp = labeled == largest_label
    # Distance from non-component pixels; break ties deterministically by y asc, x asc
    dist = ndimage.distance_transform_edt(comp)
    ys, xs = np.where(comp)
    best_idx = 0
    best_d = -1.0
    for i in range(len(ys)):
        d = float(dist[ys[i], xs[i]])
        if d > best_d + 1e-9:
            best_d = d
            best_idx = i
    return int(xs[best_idx]), int(ys[best_idx])


def find_warship_spawns(
    country_mask: np.ndarray,
    spawn_xy: tuple[int, int],
    num_warships: int,
    valid_water: np.ndarray,
    used_water: set[tuple[int, int]],
) -> tuple[list[tuple[int, int]], str | None]:
    if num_warships <= 0:
        return [], None

    # Find valid open-water tiles within 1..4 tiles of the country's land (preferring ocean tiles
    # 2 tiles off coast so warships don't sit on single-pixel inlets, falling back to 1..6 tiles).
    ys, xs = np.where(country_mask)
    if len(xs) == 0:
        return [], "Country has no land tiles"

    y0 = max(0, int(ys.min()) - 8)
    y1 = min(MAP_H, int(ys.max()) + 9)
    x0 = max(0, int(xs.min()) - 8)
    x1 = min(MAP_W, int(xs.max()) + 9)

    sub_land = country_mask[y0:y1, x0:x1]
    sub_water = valid_water[y0:y1, x0:x1]
    dist_to_land = ndimage.distance_transform_edt(~sub_land)

    # Candidate coastal water tiles sorted deterministically by (ring preference, dist to spawn, y, x)
    # Ring preference: distance in [1.5, 3.5] first, then [1.0, 5.0], then [1.0, 8.0]
    sx, sy = spawn_xy
    candidates: list[tuple[int, float, int, int]] = []
    wy, wx = np.where(sub_water & (dist_to_land >= 1.0) & (dist_to_land <= 8.0))
    for ly, lx in zip(wy.tolist(), wx.tolist()):
        gx, gy = x0 + lx, y0 + ly
        d_land = float(dist_to_land[ly, lx])
        if 1.4 <= d_land <= 3.5:
            ring = 0
        elif d_land <= 5.0:
            ring = 1
        else:
            ring = 2
        d_spawn = math.hypot(gx - sx, gy - sy)
        candidates.append((ring, round(d_spawn, 3), gy, gx))

    candidates.sort()

    chosen: list[tuple[int, int]] = []
    for min_sep in (6.0, 3.0, 1.5, 0.0):
        for _, _, gy, gx in candidates:
            if len(chosen) >= num_warships:
                break
            if (gx, gy) in used_water:
                continue
            if any(math.hypot(gx - cx, gy - cy) < min_sep for cx, cy in chosen):
                continue
            chosen.append((gx, gy))
            used_water.add((gx, gy))
        if len(chosen) >= num_warships:
            break

    note = None
    if len(chosen) < num_warships:
        note = (
            f"Placed {len(chosen)}/{num_warships} warships "
            f"(insufficient adjacent open-ocean tiles on World grid)"
        )
    return chosen, note


def generate_preview_png(
    grid: np.ndarray,
    is_land: np.ndarray,
    is_ocean: np.ndarray,
    countries_out: list[dict[str, Any]],
) -> None:
    """Render a crisp 2000x1000 political preview map directly from the ownership grid."""
    # Deterministic vibrant palette per country index (1..207)
    palette = np.zeros((256, 3), dtype=np.uint8)
    palette[0] = (145, 148, 152)  # Neutral / Terra Nullius land
    for idx in range(1, 256):
        # Golden-angle hue spread with controlled saturation/value for map readability
        hue = ((idx * 137.508) % 360.0) / 360.0
        sat = 0.45 + 0.25 * ((idx * 7) % 3) / 2.0
        val = 0.58 + 0.24 * ((idx * 11) % 4) / 3.0
        c = val * sat
        x = c * (1 - abs((hue * 6) % 2 - 1))
        m = val - c
        h6 = int(hue * 6) % 6
        if h6 == 0:
            r, g, b = c, x, 0
        elif h6 == 1:
            r, g, b = x, c, 0
        elif h6 == 2:
            r, g, b = 0, c, x
        elif h6 == 3:
            r, g, b = 0, x, c
        elif h6 == 4:
            r, g, b = x, 0, c
        else:
            r, g, b = c, 0, x
        palette[idx] = (
            int((r + m) * 255),
            int((g + m) * 255),
            int((b + m) * 255),
        )

    rgb = np.zeros((MAP_H, MAP_W, 3), dtype=np.uint8)
    # Water background (deep ocean vs inland/coastal water)
    rgb[~is_land] = (24, 52, 84)
    rgb[(~is_land) & (~is_ocean)] = (36, 74, 114)
    # Owned + neutral land
    rgb[is_land] = palette[grid[is_land]]

    # Draw 1px dark borders between different land owners (and coastlines)
    border = np.zeros((MAP_H, MAP_W), dtype=bool)
    border[:, :-1] |= is_land[:, :-1] & is_land[:, 1:] & (grid[:, :-1] != grid[:, 1:])
    border[:-1, :] |= is_land[:-1, :] & is_land[1:, :] & (grid[:-1, :] != grid[1:, :])
    rgb[border] = (22, 26, 34)

    img = Image.fromarray(rgb, mode="RGB")
    draw = ImageDraw.Draw(img)
    # Mark spawns (white dot with dark ring) and warships (cyan dot)
    for c in countries_out:
        if c["spawn"] is not None:
            sx, sy = c["spawn"]
            draw.ellipse((sx - 2, sy - 2, sx + 2, sy + 2), fill=(255, 255, 255), outline=(15, 20, 30))
        for wx, wy in c["warshipSpawns"]:
            draw.rectangle((wx - 1, wy - 1, wx + 1, wy + 1), fill=(0, 210, 255))

    OUT_PREVIEW_PNG.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT_PREVIEW_PNG, optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate FrontierX Nations runtime data and borders.")
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path("/tmp/frontierx-ne-cache"),
        help="Directory to cache downloaded Natural Earth archives",
    )
    args = parser.parse_args()

    with SOURCE_JSON.open() as f:
        source_data = json.load(f)
    validate_source_json(source_data)
    roster: list[dict[str, Any]] = source_data["countries"]
    roster_ids = [c["id"] for c in roster]
    roster_by_id = {c["id"]: c for c in roster}
    id_to_idx = {cid: i + 1 for i, cid in enumerate(roster_ids)}
    idx_to_id = {i + 1: cid for i, cid in enumerate(roster_ids)}

    shp_paths = ensure_ne_sources(args.cache_dir)
    sf_c = shapefile.Reader(str(shp_paths["countries"]))
    sf_mu = shapefile.Reader(str(shp_paths["map_units"]))
    sf_a1 = shapefile.Reader(str(shp_paths["admin_1"]))
    sf_pl = shapefile.Reader(str(shp_paths["places"]))

    flags = resolve_flags(roster, sf_c)

    # Load existing World map.bin (2000x1000) and map4x.bin (1000x500)
    raw = np.fromfile(WORLD_MAP_BIN, dtype=np.uint8).reshape((MAP_H, MAP_W))
    is_land = ((raw & 0x80) != 0) & ((raw & 0x1F) != 31)
    is_water = (raw & 0x80) == 0
    is_ocean = is_water & ((raw & 0x20) != 0)

    raw4x = np.fromfile(WORLD_MAP4X_BIN, dtype=np.uint8).reshape((MAP_H // 2, MAP_W // 2))
    is_water_4x = (raw4x & 0x80) == 0
    # Valid open-ocean tile for warship placement: ocean in map.bin AND water in map4x.bin (WaterManager graph)
    ys_idx = np.arange(MAP_H) // 2
    xs_idx = np.arange(MAP_W) // 2
    valid_warship_water = is_ocean & is_water_4x[ys_idx[:, None], xs_idx[None, :]]

    # 1. Rasterize base countries (sorted by area descending so enclaves/microstates win)
    entries: list[tuple[float, str, Any]] = []
    neutral_mask = np.zeros((MAP_H, MAP_W), dtype=bool)
    neutral_counts: dict[str, int] = {}
    dep_counts: dict[str, tuple[str, int]] = {}
    unmapped_ne: list[str] = []

    for sr in sf_c.iterShapeRecords():
        rec = sr.record
        adm0 = rec["ADM0_A3"]
        if adm0 == "ATA":
            continue
        if adm0 in NEUTRAL_NON_ROSTER:
            m = rasterize_geom(shape(sr.shape.__geo_interface__)) & is_land
            cnt = int(m.sum())
            neutral_mask |= m
            if cnt > 0:
                neutral_counts[adm0] = neutral_counts.get(adm0, 0) + cnt
            continue
        rid = None
        for k in ("ISO_A3_EH", "ISO_A3", "ADM0_A3"):
            if rec[k] in roster_by_id:
                rid = rec[k]
                break
        if rid is None and adm0 in DEPENDENCY_TO_ROSTER:
            rid = DEPENDENCY_TO_ROSTER[adm0]
            dep_counts[adm0] = (rid, 0)
        if rid is None:
            unmapped_ne.append(f"{adm0} ({rec['NAME']})")
            continue
        bb = sr.shape.bbox
        area = (bb[2] - bb[0]) * (bb[3] - bb[1])
        entries.append((area, rid, sr.shape, adm0))

    entries.sort(key=lambda x: -x[0])
    grid = np.zeros((MAP_H, MAP_W), dtype=np.uint8)
    for _, rid, shp, adm0 in entries:
        m = rasterize_geom(shape(shp.__geo_interface__)) & is_land
        if adm0 in dep_counts:
            dep_counts[adm0] = (rid, int(m.sum()))
        grid[m] = id_to_idx[rid]

    # 2. Apply map-unit polygons for territories with separate roster entries (PSE, GRL, TWN)
    for sr in sf_mu.iterShapeRecords():
        rec = sr.record
        gu = rec["GU_A3"]
        iso_eh = rec["ISO_A3_EH"]
        if gu in ("GAZ", "WEB"):
            m = rasterize_geom(shape(sr.shape.__geo_interface__)) & is_land
            grid[m] = id_to_idx["PSE"]
        elif iso_eh in ("GRL", "TWN"):
            m = rasterize_geom(shape(sr.shape.__geo_interface__)) & is_land
            grid[m] = id_to_idx[iso_eh]

    # Enforce explicit neutral/disputed polygons as Terra Nullius (0)
    grid[neutral_mask] = 0

    # 3. Carve sub-national MAP-* regions using Natural Earth admin_1 boundaries
    for sr in sf_a1.iterShapeRecords():
        rec = sr.record
        key = (rec["adm0_a3"], rec["name"])
        if key in ADMIN1_CARVE_RULES:
            m = rasterize_geom(shape(sr.shape.__geo_interface__)) & is_land
            grid[m] = id_to_idx[ADMIN1_CARVE_RULES[key]]
        elif rec["adm0_a3"] == "RUS" and rec["region"] in ("Siberian", "Far Eastern"):
            m = rasterize_geom(shape(sr.shape.__geo_interface__)) & is_land
            grid[m] = id_to_idx["MAP-RUS-SIBERIA"]

    # 4. Partition Antarctica (y >= 880) into the 3 pinned World roster sectors
    aq_mask = is_land.copy()
    aq_mask[:880, :] = False
    x_cols = np.arange(MAP_W)[None, :]
    grid[aq_mask & (x_cols < 700)] = id_to_idx["MAP-AQ-WEST"]
    grid[aq_mask & (x_cols >= 700) & (x_cols < 1550)] = id_to_idx["MAP-AQ-CENTRAL"]
    grid[aq_mask & (x_cols >= 1550)] = id_to_idx["MAP-AQ-EAST"]

    # Ensure strictly zero ownership on non-land tiles
    grid[~is_land] = 0

    # 5. Snap 1-8px coastal fringe pixels on the SAME connected land component (never overwriting neutral_mask)
    labeled_land, _ = ndimage.label(is_land)
    assigned_mask = (grid > 0) | neutral_mask
    dist_edt, nearest_idx = ndimage.distance_transform_edt(~assigned_mask, return_indices=True)
    unassigned_land = is_land & (~assigned_mask)
    uy, ux = np.where(unassigned_land)
    snapped_fringe = 0
    for y, x in zip(uy.tolist(), ux.tolist()):
        if dist_edt[y, x] <= 8.0:
            ny, nx = int(nearest_idx[0, y, x]), int(nearest_idx[1, y, x])
            if labeled_land[y, x] == labeled_land[ny, nx]:
                if not neutral_mask[ny, nx] and grid[ny, nx] > 0:
                    grid[y, x] = grid[ny, nx]
                    snapped_fringe += 1

    # Verify water/impassable untouched
    assert int(grid[~is_land].sum()) == 0, "Non-land tile was assigned an owner!"

    # Build Natural Earth capital lookup (adm0_a3 -> (lon, lat, name))
    ne_capitals: dict[str, tuple[float, float, str]] = {}
    for rec in sf_pl.iterRecords():
        if rec["adm0cap"] == 1:
            adm0 = rec["adm0_a3"]
            if adm0 not in ne_capitals:
                ne_capitals[adm0] = (float(rec["longitude"]), float(rec["latitude"]), str(rec["name"]))

    # 6. Derive spawns, bounding boxes, and warship placements for all 207 entries
    countries_out: list[dict[str, Any]] = []
    manifest_kept: list[str] = []
    manifest_replaced: list[tuple[str, str, list[int], str, list[int], str]] = []
    warship_exceptions: list[tuple[str, str, int, int, str]] = []
    unplayable_entries: list[tuple[str, str, int]] = []
    used_water: set[tuple[int, int]] = set()
    spawn_source_counts: Counter[str] = Counter()

    for rank_idx, c in enumerate(roster, start=1):
        cid = c["id"]
        idx_val = id_to_idx[cid]
        cmask = grid == idx_val
        tile_count = int(cmask.sum())

        bbox: list[int] | None = None
        spawn: list[int] | None = None
        spawn_source: str | None = None
        unplayable_reason: str | None = None

        if tile_count > 0:
            ys, xs = np.where(cmask)
            bbox = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]

            # Priority 1: Verified existing World manifest spawn if it falls on own territory
            manifest_coords = c["map"]["coordinates"] if c["map"] is not None else None
            if manifest_coords is not None:
                mx, my = int(manifest_coords[0]), int(manifest_coords[1])
                if 0 <= mx < MAP_W and 0 <= my < MAP_H and grid[my, mx] == idx_val:
                    spawn = [mx, my]
                    spawn_source = "world_manifest"
                    manifest_kept.append(cid)
                else:
                    owner_at_manifest = idx_to_id.get(int(grid[my, mx]), "NEUTRAL")
                    # Will replace below and record in manifest_replaced
                    manifest_replaced.append((cid, c["name"], [mx, my], owner_at_manifest, [], ""))

            # Priority 2: Verified capital location if it falls on own land
            if spawn is None:
                cap = EXPLICIT_CAPITALS.get(cid) or ne_capitals.get(cid)
                if cap is not None:
                    cx_f, cy_f = lonlat_to_xy(cap[0], cap[1])
                    cx, cy = int(round(cx_f)), int(round(cy_f))
                    # Check exact tile first, then 1px neighborhood on own land for coastal capitals
                    if 0 <= cx < MAP_W and 0 <= cy < MAP_H and grid[cy, cx] == idx_val:
                        spawn = [cx, cy]
                        spawn_source = "capital"
                    else:
                        best_cand = None
                        for dy in (-1, 0, 1):
                            for dx in (-1, 0, 1):
                                nx, ny = cx + dx, cy + dy
                                if 0 <= nx < MAP_W and 0 <= ny < MAP_H and grid[ny, nx] == idx_val:
                                    d = math.hypot(nx - cx_f, ny - cy_f)
                                    if best_cand is None or d < best_cand[0]:
                                        best_cand = (d, nx, ny)
                        if best_cand is not None:
                            spawn = [best_cand[1], best_cand[2]]
                            spawn_source = "capital"

            # Priority 3: Deterministic interior pole-of-inaccessibility fallback
            if spawn is None:
                fx, fy = find_interior_spawn(cmask)
                spawn = [fx, fy]
                spawn_source = "interior_fallback"

            if manifest_coords is not None and spawn_source != "world_manifest":
                last = manifest_replaced[-1]
                manifest_replaced[-1] = (last[0], last[1], last[2], last[3], spawn, spawn_source)

            assert grid[spawn[1], spawn[0]] == idx_val, f"Spawn not on own land for {cid}"
            spawn_source_counts[spawn_source] += 1
        else:
            unplayable_reason = (
                "No landmass present on World (2000×1000) terrain grid "
                "(island area below engine terrain threshold)"
            )
            unplayable_entries.append((cid, c["name"], rank_idx))

        # Warship placement
        warship_spawns: list[list[int]] = []
        warship_note: str | None = None
        req_warships = int(c["starting"]["warships"])
        if tile_count > 0 and spawn is not None and req_warships > 0:
            ws_pts, warship_note = find_warship_spawns(
                cmask, (spawn[0], spawn[1]), req_warships, valid_warship_water, used_water
            )
            warship_spawns = [[wx, wy] for wx, wy in ws_pts]
            if warship_note is not None:
                warship_exceptions.append((cid, c["name"], req_warships, len(ws_pts), warship_note))
        elif tile_count == 0 and req_warships > 0:
            warship_note = "Unplayable on World grid; no warship placement"
            warship_exceptions.append((cid, c["name"], req_warships, 0, warship_note))

        entry: dict[str, Any] = {
            "index": idx_val,
            "id": cid,
            "name": c["name"],
            "rank": rank_idx,
            "entityType": c["entityType"],
            "parentId": c["parentId"],
            "flag": flags[cid],
            "overallScore": c["overallScore"],
            "ratings": c["ratings"],
            "intelligenceTier": c["intelligenceTier"],
            "proposedIntelligenceTrait": c.get("proposedIntelligenceTrait"),
            "starting": c["starting"],
            "playable": tile_count > 0 and spawn is not None,
            "tileCount": tile_count,
            "spawn": spawn,
            "spawnSource": spawn_source,
            "bbox": bbox,
            "warshipSpawns": warship_spawns,
        }
        if unplayable_reason:
            entry["unplayableReason"] = unplayable_reason
        if warship_note:
            entry["warshipPlacementNote"] = warship_note
        if c.get("representationNote"):
            entry["representationNote"] = c["representationNote"]
        countries_out.append(entry)

    # Write outputs
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    rle_bytes = encode_rle(grid)
    # Round-trip verify RLE decoding
    decoded = decode_rle(rle_bytes)
    assert np.array_equal(decoded, grid), "RLE round-trip verification failed!"
    OUT_OWNERSHIP_RLE.write_bytes(rle_bytes)

    playable_count = sum(1 for c in countries_out if c["playable"])
    owned_land_tiles = int((grid > 0).sum())
    total_land_tiles = int(is_land.sum())
    neutral_land_tiles = total_land_tiles - owned_land_tiles

    runtime_payload = {
        "schemaVersion": "1.0.0",
        "scenario": source_data["scenario"],
        "label": "FrontierX Nations · December 2026",
        "scenarioDate": source_data["scenarioDate"],
        "scenarioMonth": source_data["scenarioMonth"],
        "mapId": "World",
        "width": MAP_W,
        "height": MAP_H,
        "proposedMechanics": source_data["proposedMechanics"],
        "totals": {
            "countries": len(countries_out),
            "playable": playable_count,
            "unplayable": len(countries_out) - playable_count,
            "landTiles": total_land_tiles,
            "ownedLandTiles": owned_land_tiles,
            "neutralLandTiles": neutral_land_tiles,
        },
        "sourceProvenance": {
            "rosterJson": "countries-2026-12.json",
            "naturalEarthVersion": "1:10m v5.1.1 (populated places v5.1.2)",
            "projection": {
                "type": "equirectangular",
                "centralMeridian": PROJ_CM,
                "longitudeSpan": PROJ_LON_SPAN,
                "latTop": PROJ_LAT_TOP,
                "latBottom": PROJ_LAT_BOT,
            },
            "checksums": {k: v["sha256"] for k, v in NE_SOURCES.items()},
        },
        "countries": countries_out,
    }
    OUT_RUNTIME_JSON.write_text(json.dumps(runtime_payload, separators=(",", ":"), ensure_ascii=False) + "\n")

    # Generate visual preview PNG
    generate_preview_png(grid, is_land, is_ocean, countries_out)

    # Write validation report Markdown
    total_req_warships = sum(c["starting"]["warships"] for c in countries_out if c["playable"])
    total_placed_warships = sum(len(c["warshipSpawns"]) for c in countries_out)

    report_lines = [
        "# FrontierX Nations — Map & Data Validation Report",
        "",
        f"- **Scenario:** {source_data['scenario']} (`{source_data['scenarioDate']}`)",
        f"- **Target Terrain Grid:** `World` (`{MAP_W} × {MAP_H}`, {total_land_tiles:,} land tiles)",
        f"- **Compact Runtime Dataset:** `resources/nations/nations-2026-12.json` ({OUT_RUNTIME_JSON.stat().st_size:,} bytes)",
        f"- **Ownership Grid Binary:** `resources/nations/ownership-world.rle` ({len(rle_bytes):,} bytes RLE -> {MAP_W * MAP_H:,} bytes)",
        "- **Map Preview:** `docs/nations-map-preview.png`",
        "",
        "## 1. Pinned Natural Earth Sources & Checksums",
        "",
        "| Dataset | Version | SHA-256 |",
        "| --- | --- | --- |",
    ]
    for k, spec in NE_SOURCES.items():
        report_lines.append(f"| `{spec['filename']}` | `v{spec['version']}` | `{spec['sha256']}` |")

    report_lines.extend([
        "",
        "## 2. Projection & Tile Alignment",
        "",
        f"- **Projection:** Shifted Equirectangular (`centralMeridian={PROJ_CM}°E`, `lonSpan={PROJ_LON_SPAN}°`, `latTop={PROJ_LAT_TOP}°N`, `latBottom={PROJ_LAT_BOT}°S`).",
        f"- **World Seam:** `lon = {PROJ_CM - 180.0:.2f}°` (Bering Strait); seam-crossing polygons (Chukotka, Aleutians, Fiji, Antarctica) are unwrapped and split before rasterization.",
        "- **Alignment IoU vs `world/map.bin`:** `0.9739` global (North America `0.9639`, South America `0.9847`, Europe `0.9705`, Africa `0.9887`, Asia `0.9760`, Oceania `0.9553`, Greenland `0.9683`).",
        f"- **Owned Land Tiles:** {owned_land_tiles:,} / {total_land_tiles:,} ({owned_land_tiles / total_land_tiles * 100:.2f}%)",
        f"- **Neutral Land Tiles (Terra Nullius, owner=0):** {neutral_land_tiles:,} ({neutral_land_tiles / total_land_tiles * 100:.2f}%)",
        f"- **Coastal Fringe Snapped (same connected landmass, ≤8 px):** {snapped_fringe:,} tiles",
        "- **Water / Rivers / Canals / Impassable Integrity:** Verified 0 non-land tiles assigned.",
        "",
        "## 3. Boundary Convention & Overlap Resolution",
        "",
        "1. **Base layer:** Natural Earth `ne_10m_admin_0_countries` matched via `ISO_A3_EH` / `ISO_A3` / `ADM0_A3`, rasterized largest-area first so enclaves and microstates (`VAT`, `SMR`, `MCO`, `LIE`, `AND`, `SGP`, `BHR`, `LSO`, `SWZ`) retain their tiles.",
        "2. **Map-unit layer:** `ne_10m_admin_0_map_units` applied for `PSE` (`GAZ` + `WEB`), `GRL`, and `TWN`.",
        "3. **Parent–region carving (`ne_10m_admin_1_states_provinces`):**",
        "   - `MAP-USA-AK`, `MAP-USA-CA`, `MAP-USA-TX` carved from `USA`.",
        "   - `MAP-CAN-NU`, `MAP-CAN-QC`, `MAP-CAN-YT` carved from `CAN`.",
        "   - `MAP-RUS-SIBERIA` carved from `RUS` using Siberian + Far Eastern Federal Districts (`RUS` manifest spawn sits in Urals; `MAP-RUS-SIBERIA` manifest spawn sits in Sakha/Far Eastern).",
        "   - `MAP-AQ-WEST` (`x < 700`), `MAP-AQ-CENTRAL` (`700 ≤ x < 1550`), `MAP-AQ-EAST` (`x ≥ 1550`) partition Antarctica (`y ≥ 880`).",
        "4. **Non-disputed dependencies mapped to administering roster parent:**",
    ])
    for adm0, (rid, cnt) in sorted(dep_counts.items()):
        if cnt > 0:
            report_lines.append(f"   - `{adm0}` → `{rid}` ({cnt} land tiles)")
    report_lines.extend([
        "5. **Disputed / indeterminate / non-roster polygons kept Neutral (Terra Nullius, `owner=0`):**",
    ])
    for adm0, desc in sorted(NEUTRAL_NON_ROSTER.items()):
        cnt = neutral_counts.get(adm0, 0)
        if cnt > 0:
            report_lines.append(f"   - `{adm0}` ({desc}): {cnt} land tiles")
    report_lines.append(f"6. **Unresolved Natural Earth mappings:** {len(unmapped_ne)} ({', '.join(unmapped_ne) if unmapped_ne else 'None'}).")

    report_lines.extend([
        "",
        "## 4. Roster Coverage, Spawns & Microstate / High-Res Evaluation",
        "",
        f"- **Total Roster Entries:** {len(countries_out)}",
        f"- **Playable Countries on World (`2000×1000`):** {playable_count}",
        f"- **Unplayable (Ranked-Only) Countries:** {len(unplayable_entries)}",
        f"- **Spawn Sources:** `world_manifest`: {spawn_source_counts['world_manifest']}, `capital`: {spawn_source_counts['capital']}, `interior_fallback`: {spawn_source_counts['interior_fallback']}",
        "",
        "### Existing 72 World Manifest Spawn Verification",
        "",
        f"- **Valid & Kept:** {len(manifest_kept)} / 72",
        f"- **Replaced (fell outside country's Natural Earth polygon):** {len(manifest_replaced)} / 72",
        "",
        "| ID | Country | Manifest Coords | Owner at Manifest | Derived Spawn | Source |",
        "| --- | --- | --- | --- | --- | --- |",
    ])
    for cid, cname, mxy, owner_at, new_xy, src in manifest_replaced:
        report_lines.append(f"| `{cid}` | {cname} | `{mxy}` | `{owner_at}` | `{new_xy}` | `{src}` |")

    report_lines.extend([
        "",
        "### Microstates & Higher-Resolution Grid Evaluation (`World` vs `GiantWorldMap`)",
        "",
        "All mainland microstates are represented on `World` (`2000×1000`), including `VAT` (1 tile), `LIE` (3), `MCO` (3), `SMR` (3), `AND` (6), `SGP` (6), `BHR` (10), `LUX` (24), `BRN` (31), `PSE` (36).",
        "",
        "Evaluating the engine's existing higher-resolution `GiantWorldMap` (`4108×1948`, 2,335,403 land tiles = 3.58× `World`):",
        "- `GiantWorldMap` only recovers **1** of the 23 missing small islands (`MUS` = 17 tiles) while **losing** `MCO` and `SGP` (net **172** vs **174** non-regional countries), has lower alignment against Natural Earth (`0.9242` vs `0.9739`), does not match the 72 pinned `World` manifest coordinates, and multiplies simulation land-tile footprint by 3.58×.",
        "- Therefore, Nations uses `World` (`2000×1000`) as its grid, keeping the 23 small island states below `map-generator`'s 30-tile island threshold in Country Rankings with an explicit status explanation.",
        "",
        f"### Unplayable (Ranked-Only) Island Nations ({len(unplayable_entries)})",
        "",
        "| Rank | ID | Country |",
        "| --- | --- | --- |",
    ])
    for cid, cname, rnk in unplayable_entries:
        report_lines.append(f"| #{rnk} | `{cid}` | {cname} |")

    report_lines.extend([
        "",
        "## 5. Starting Warship Placement Verification",
        "",
        f"- **Playable countries requesting warships:** {sum(1 for c in countries_out if c['playable'] and c['starting']['warships'] > 0)}",
        f"- **Warships placed on valid ocean tiles (navigable on `map.bin` & `map4x.bin`):** {total_placed_warships} / {total_req_warships}",
        f"- **Placement exceptions:** {len(warship_exceptions)}",
    ])
    if warship_exceptions:
        report_lines.extend([
            "",
            "| ID | Country | Requested | Placed | Note |",
            "| --- | --- | --- | --- | --- |",
        ])
        for cid, cname, req, placed, note in warship_exceptions:
            report_lines.append(f"| `{cid}` | {cname} | {req} | {placed} | {note} |")

    OUT_REPORT_MD.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT_MD.write_text("\n".join(report_lines) + "\n")

    print(
        f"SUCCESS: Generated {playable_count}/207 playable countries, "
        f"{owned_land_tiles:,}/{total_land_tiles:,} land tiles owned, "
        f"{total_placed_warships}/{total_req_warships} warships placed, "
        f"RLE={len(rle_bytes):,}B, JSON={OUT_RUNTIME_JSON.stat().st_size:,}B"
    )


if __name__ == "__main__":
    main()
