# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pyproj"]
# ///
"""Start a new airfield: look its runways up on OpenStreetMap and write airfields/<id>.json.

    uv run tools/add_airfield.py east-fortune "East Fortune" 56.000849 -2.735324

Give a position anywhere on the airfield. Runways are taken from OpenStreetMap
within 1.5 km of it and marked as not confirmed: public maps of small strips are
often a little out, so check them on the map page (/map.html?airfield=<id>)
after baking. If OpenStreetMap has no runway there, one is not invented; draw it
on the map page instead.

Then bake the scenery:

    uv run tools/bake.py airfields/<id>.json
    uv run tools/bake_objects.py airfields/<id>.json
"""
from __future__ import annotations

import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter"]
to_bng = Transformer.from_crs(4326, 27700, always_xy=True)


def near(way: dict, lat: float, lon: float) -> bool:
    return any(abs(p["lat"] - lat) < 0.0135 and abs(p["lon"] - lon) < 0.0135 / math.cos(math.radians(lat)) for p in way.get("geometry", []))


def osm_runways(lat: float, lon: float, saved: str | None = None) -> list[dict]:
    if saved:
        # an answer saved earlier (the public servers are often slow); it may cover several airfields
        ways = json.loads(Path(saved).read_text(encoding="utf-8"))["elements"]
        return [w for w in ways if w.get("tags", {}).get("aeroway") == "runway" and near(w, lat, lon)]
    query = f'[out:json][timeout:60];way["aeroway"="runway"](around:1500,{lat},{lon});out geom tags;'
    last = None
    for host in OVERPASS:
        try:
            req = urllib.request.Request(host, data=urllib.parse.urlencode({"data": query}).encode(),
                                         headers={"User-Agent": "airfield-lookup/0.1"})
            return json.load(urllib.request.urlopen(req, timeout=75))["elements"]
        except Exception as exc:  # noqa: BLE001 - try the next mirror
            last = exc
    raise SystemExit(f"OpenStreetMap could not be reached: {last}")


def heading(a: np.ndarray, b: np.ndarray) -> float:
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) % 360


def name_for(a: np.ndarray, b: np.ndarray) -> str:
    """Runway numbers from the direction it lies in, lower number first: 11/29, 07/25."""
    low = round(min(heading(a, b), heading(b, a)) / 10) % 18 or 18
    return f"{low:02d}/{low + 18:02d}"


def main() -> None:
    if len(sys.argv) not in (5, 6):
        sys.exit(__doc__)
    ident, name, lat, lon = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
    saved = sys.argv[5] if len(sys.argv) == 6 else None

    # each OpenStreetMap runway as a straight piece: two ends in grid metres
    pieces = []
    for way in osm_runways(lat, lon, saved):
        pts = np.array([to_bng.transform(p["lon"], p["lat"]) for p in way.get("geometry", [])])
        tags = way.get("tags", {})
        if len(pts) < 2:
            continue
        width = None
        if np.hypot(*(pts[0] - pts[-1])) < 1:
            # drawn as an outline, not a centre line: take the long axis of the shape
            centre = pts[:-1].mean(axis=0)
            _, _, axes = np.linalg.svd(pts[:-1] - centre)
            along = (pts[:-1] - centre) @ axes[0]
            across = (pts[:-1] - centre) @ axes[1]
            a, b = centre + axes[0] * along.min(), centre + axes[0] * along.max()
            width = float(across.max() - across.min())
        else:
            a, b = pts[0], pts[-1]
        try:
            width = float(str(tags.get("width", "")).split()[0])
        except (ValueError, IndexError):
            pass
        pieces.append({"a": a, "b": b, "ref": tags.get("ref"), "width": width, "surface": tags.get("surface", "")})

    # join pieces that meet end to end and lie in the same line (a runway mapped in sections)
    joined = True
    while joined:
        joined = False
        for i, p in enumerate(pieces):
            for q in pieces[i + 1:]:
                for pa, pb in ((p["a"], p["b"]), (p["b"], p["a"])):
                    for qa, qb in ((q["a"], q["b"]), (q["b"], q["a"])):
                        turn = abs((heading(pa, pb) - heading(qa, qb) + 180) % 360 - 180)
                        if np.hypot(*(pb - qa)) < 8 and turn < 12:
                            p.update(a=pa, b=qb, ref=p["ref"] or q["ref"], width=p["width"] or q["width"])
                            pieces[:] = [x for x in pieces if x is not q]
                            joined = True
                            break
                    if joined:
                        break
                if joined:
                    break
            if joined:
                break

    pieces.sort(key=lambda p: -np.hypot(*(p["b"] - p["a"])))
    runways = []
    for p in pieces:
        a, b = (p["a"], p["b"]) if p["a"][0] <= p["b"][0] else (p["b"], p["a"])  # west end first
        runways.append({
            "name": p["ref"] if p["ref"] and "/" in p["ref"] else name_for(a, b),
            "widthM": round(p["width"] or (15 if "grass" in p["surface"] or not p["surface"] else 23)),
            # OpenStreetMap does not say how long the grass is kept: assume short until someone who knows says otherwise
            "surface": "hard" if any(w in p["surface"] for w in ("asphalt", "concrete", "paved", "tarmac")) else "short-grass",
            "confirmed": False,
            "endsBng": [[round(float(a[0]), 1), round(float(a[1]), 1)], [round(float(b[0]), 1), round(float(b[1]), 1)]],
        })

    e, n = to_bng.transform(lon, lat)
    if runways:
        # line up on the longest runway at its east end, facing west: into the usual wind
        a, b = (np.array(p) for p in runways[0]["endsBng"])
        start = b + (a - b) / np.hypot(*(a - b)) * 20
        start = {"bng": [round(float(start[0]), 1), round(float(start[1]), 1)], "heading": round(heading(b, a))}
    else:
        start = {"bng": [round(e, 1), round(n, 1)], "heading": 270}

    cfg = {"id": ident, "name": name, "lat": lat, "lon": lon, "runways": runways, "start": start, "windsocks": [], "barriers": []}
    path = ROOT / "airfields" / f"{ident}.json"
    if path.exists():
        sys.exit(f"{path} already exists; delete it first if you really want to start again.")
    path.write_text(json.dumps(cfg, indent=2) + "\n")
    print(f"{name}: " + (", ".join(f"{r['name']} {np.hypot(r['endsBng'][1][0] - r['endsBng'][0][0], r['endsBng'][1][1] - r['endsBng'][0][1]):.0f} m" for r in runways) or "no runway on OpenStreetMap"))


if __name__ == "__main__":
    main()
