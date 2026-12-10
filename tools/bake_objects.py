# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "pyproj", "tifffile", "scipy", "rasterio"]
# ///
"""Find trees and buildings around an airfield and add them to its scenery pack.

    uv run tools/bake_objects.py airfields/oxenhope.json

Run it after tools/bake.py. It covers the pack's inner two rings (4 km square).

How it works, all from Environment Agency 1 m LIDAR:

- Buildings: the "last return" surface survey minus the ground survey is the
  height of solid things (bare trees mostly vanish from it). Each solid blob
  becomes a box, with a pitched roof where the heights show one, and its roof
  coloured from the aerial photo. Static caravans come out as small boxes.
- Trees: the Vegetation Object Model gives the height of trees and bushes.
  Each high point in it becomes a tree of that height, tinted from the photo.

Writes trees.bin (7 numbers a tree: east, north, height, crown radius, r, g, b)
and buildings.json, and points pack.json at them. With --debug it also writes
cache/objects-<id>.jpg, the photo with what it found drawn on top.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
from bake import CACHE, GRID, ROOT, SURFACE, UA, VEGETATION, fill_gaps, lidar, lidar_box, scot_lidar, to_bng  # noqa: E402

Image.MAX_IMAGE_PIXELS = None

MIN_TREE_M = 2.5
MIN_BUILDING_M = 2.0
MIN_BUILDING_AREA = 10      # square metres: a small shed
MAX_TREES = 45000
BASE_GREEN = np.array([0.20, 0.31, 0.14])


def photo_grid(out: Path, pack: dict, size: int, margin: int) -> np.ndarray:
    """The aerial photo at 1 m a pixel, lined up with the LIDAR grid."""
    outer = np.asarray(Image.open(out / pack["rings"][1]["photo"]).convert("RGB").resize((size, size), Image.BOX))
    inner_size = int(pack["rings"][0]["size"])
    inner = np.asarray(Image.open(out / pack["rings"][0]["photo"]).convert("RGB").resize((inner_size, inner_size), Image.BOX))
    rgb = outer.copy()
    a = (size - inner_size) // 2
    rgb[a:a + inner_size, a:a + inner_size] = inner
    return np.pad(rgb, ((margin, margin), (margin, margin), (0, 0)), mode="edge").astype(np.float32) / 255


OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
            "https://overpass.private.coffee/api/interpreter"]
# what a building is taken to stand, in metres, where the surface survey cannot say
USUAL_HEIGHT = {"hangar": 9, "industrial": 7, "barn": 7, "farm": 6, "farm_auxiliary": 5, "church": 10, "school": 6,
                "garage": 3, "shed": 3, "hut": 3, "roof": 3, "greenhouse": 4}


def turbine_height(e: float, n: float) -> float:
    """How high a wind turbine outside the surveyed square stands, from a small piece of the same survey; 0 if it cannot be told."""
    try:
        top = lidar_box(e - 20, n - 20, e + 20, n + 20, 1, "turbine_surface", SURFACE)
        ground = lidar_box(e - 20, n - 20, e + 20, n + 20, 1, "turbine_ground")
        top = top[np.isfinite(top) & (top > -1000) & (top < 5000)]
        ground = ground[np.isfinite(ground) & (ground > -1000) & (ground < 5000)]
        return float(top.max() - np.percentile(ground, 10)) if len(top) and len(ground) else 0.0
    except Exception as exc:  # noqa: BLE001
        print(f"    turbine at {e:.0f}, {n:.0f}: {str(exc)[:70]}", flush=True)
        return 0.0


def metres(text: str | None) -> float:
    """A height or width from a map tag such as "80" or "80 m"; 0 if it is not a number."""
    try:
        return float((text or "").split()[0])
    except (ValueError, IndexError):
        return 0.0


def osm_things(cfg: dict, box: tuple[float, float, float, float]) -> dict | None:
    """Building outlines, wind turbines and aircraft on show from OpenStreetMap, kept in cache/osm/<id>.json.

    The public servers are often too busy to answer; if none does, carry on without.
    """
    import time
    import urllib.parse
    import urllib.request
    path = CACHE / "osm" / f"{cfg['id']}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    from pyproj import Transformer
    to_wgs = Transformer.from_crs(27700, 4326, always_xy=True)
    w, s_ = to_wgs.transform(box[0], box[1])
    e, n = to_wgs.transform(box[2], box[3])
    near = f"({s_:.4f},{w:.4f},{n:.4f},{e:.4f})"
    # wind turbines are looked for about 5 km further out than buildings: they are seen from a long way off
    wide = f"({s_ - 0.045:.4f},{w - 0.075:.4f},{n + 0.045:.4f},{e + 0.075:.4f})"
    query = ('[out:json][timeout:90];('
             f'way["building"]{near};'
             f'node["generator:source"="wind"]{wide};way["generator:source"="wind"]{wide};'
             f'node["historic"="aircraft"]{near};way["historic"="aircraft"]{near};'
             ');out body geom;')
    for attempt in range(6):
        host = OVERPASS[attempt % len(OVERPASS)]
        try:
            req = urllib.request.Request(host, data=urllib.parse.urlencode({"data": query}).encode(), headers={"User-Agent": UA})
            found = json.loads(urllib.request.urlopen(req, timeout=120).read())
            if found.get("elements"):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(json.dumps(found))
                return found
        except Exception as exc:  # noqa: BLE001
            print(f"    OpenStreetMap ({host.split('/')[2]}): {str(exc)[:80]}", flush=True)
        time.sleep(5 * (attempt + 1))
    print("    no answer from OpenStreetMap; buildings from LIDAR only", flush=True)
    return None


def best_rectangle(xs: np.ndarray, ys: np.ndarray) -> tuple[float, float, float, float, float]:
    """Smallest rectangle round a blob of pixels: centre x, y, angle, length, width."""
    best = None
    for deg in range(0, 90, 3):
        a = np.radians(deg)
        u = xs * np.cos(a) + ys * np.sin(a)
        v = -xs * np.sin(a) + ys * np.cos(a)
        u0, u1 = np.percentile(u, [1, 99])
        v0, v1 = np.percentile(v, [1, 99])
        area = (u1 - u0 + 1) * (v1 - v0 + 1)
        if best is None or area < best[0]:
            best = (area, a, (u0 + u1) / 2, (v0 + v1) / 2, u1 - u0 + 1, v1 - v0 + 1)
    _, a, cu, cv, lu, lv = best
    cx = cu * np.cos(a) - cv * np.sin(a)
    cy = cu * np.sin(a) + cv * np.cos(a)
    if lv > lu:  # make "length" the long side
        a, lu, lv = a + np.pi / 2, lv, lu
    return cx, cy, a, lu, lv


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    debug = "--debug" in sys.argv
    cfg = json.loads(Path(args[0]).read_text(encoding="utf-8"))
    out = ROOT / "public" / "scenery" / cfg["id"]
    pack = json.loads((out / "pack.json").read_text(encoding="utf-8"))
    e_c, n_c = pack["centreBng"]
    size = int(pack["rings"][1]["size"])
    margin = int(size / (GRID - 1))
    box = (e_c - size / 2 - margin, n_c - size / 2 - margin, e_c + size / 2 + margin, n_c + size / 2 + margin)

    print("heights…", flush=True)
    sources = pack.get("heights", ["ea"])
    west, north = box[0], box[3]
    clear = 1  # how far from a building a tree must be, in metres
    skirt = None  # heights of everything, where a building must also stand clear of its surroundings
    if "ea" in sources:
        ground, west, north, _ = lidar(*box, 1, f"ring1_{e_c:.0f}_{n_c:.0f}_{size:.0f}")
        surface, *_ = lidar(*box, 1, f"surface1_{e_c:.0f}_{n_c:.0f}_{size:.0f}", SURFACE)
        veg, *_ = lidar(*box, 1, f"veg1_{e_c:.0f}_{n_c:.0f}_{size:.0f}", VEGETATION)
        ground = fill_gaps(ground)
        missing = ~np.isfinite(surface) | (surface < -1000) | (surface > 5000)
        height = np.where(missing, 0, surface - ground).clip(0, 80).astype(np.float32)
        veg = np.where(np.isfinite(veg) & (veg > 0) & (veg < 80), veg, 0).astype(np.float32)
        dsm = np.where(missing, np.nan, surface)
    elif "scot" in sources:
        # Scotland has one surface survey, which sees roofs and treetops alike. Tell them apart by
        # texture: a roof is smooth from one metre to the next, a tree is not.
        ground = scot_lidar(*box, 1.0, "dtm")
        top = scot_lidar(*box, 1.0, "dsm")
        above = np.where(np.isfinite(top) & np.isfinite(ground), top - ground, 0).clip(0, 80).astype(np.float32)
        ragged = ndimage.uniform_filter(np.abs(above - ndimage.uniform_filter(above, size=3)), size=5)
        smooth_top = ndimage.binary_opening((above >= MIN_BUILDING_M) & (ragged < 0.3), structure=np.ones((3, 3)))
        height = np.where(ndimage.binary_dilation(smooth_top, iterations=1), above, 0).astype(np.float32)
        veg = above
        clear = 3  # the edge of a roof is a step, which would otherwise read as a row of bushes
        skirt = above
        dsm = top
    else:
        print("No LIDAR here that shows trees or buildings; leaving the pack without them.")
        return
    rgb = photo_grid(out, pack, size, margin)
    green = 2 * rgb[..., 1] - rgb[..., 0] - rgb[..., 2]          # how much greener than red and blue

    # ---- buildings: whatever is tall in the last-return survey. The laser goes through
    # tree canopy to the ground, so trees are mostly absent from it; roofs and caravans are not.
    solid = height >= MIN_BUILDING_M
    solid = ndimage.binary_opening(solid, structure=np.ones((2, 2)))
    labels, count = ndimage.label(solid)
    print(f"  {count} solid blobs", flush=True)

    buildings = []
    is_building = np.zeros_like(solid)
    slices = ndimage.find_objects(labels)
    for i, sl in enumerate(slices, start=1):
        blob = labels[sl] == i
        area = int(blob.sum())
        if area < MIN_BUILDING_AREA:
            continue
        if skirt is not None:
            # A building has walls: the ground just outside it is at ground level. A rocky knoll or a
            # bank of gorse, which this survey also shows as smooth and tall, fades away gradually.
            grow = tuple(slice(max(0, a.start - 4), a.stop + 4) for a in sl)
            here = labels[grow] == i
            ring = ndimage.binary_dilation(here, iterations=4) & ~ndimage.binary_dilation(here, iterations=2)
            if area < 20 or not ring.any() or np.median(skirt[grow][ring]) > 0.6:
                continue
        h = height[sl][blob]
        # an evergreen hedge or conifer that slipped through is green from above
        if green[sl][blob].mean() > 0.09:
            continue
        ys, xs = np.nonzero(blob)
        cx, cy, angle, length, width = best_rectangle(xs.astype(np.float32), ys.astype(np.float32))
        if width < 2 or area / (length * width) < 0.4:
            continue
        eave, mid, ridge = np.percentile(h, [25, 50, 95])
        pitched = ridge - eave >= 0.8 and width >= 4
        px, py = sl[1].start + cx + 0.5, sl[0].start + cy + 0.5
        colour = (rgb[sl][blob].mean(axis=0) * 255).round().astype(int).tolist()
        buildings.append([
            round(west + px - e_c, 1), round(north - py - n_c, 1),          # centre: east, north
            round(float(np.cos(angle)), 3), round(float(-np.sin(angle)), 3),  # which way its length runs
            round(float(length), 1), round(float(width), 1),
            round(float(eave if pitched else mid), 1), round(float(ridge if pitched else mid), 1),
            *colour,
        ])
        is_building[sl] |= blob
    print(f"  {len(buildings)} buildings from LIDAR", flush=True)

    # ---- buildings and one-off things from OpenStreetMap. Its outlines are drawn by hand and are
    # better than blobs of LIDAR; and in Scotland the ground survey has the big sheds and hangars
    # left in it as raised ground, so by height above "ground" they are not there at all. Each
    # outline's height is the surface survey inside it, less the surface just outside it.
    osm = osm_things(cfg, box)
    features: dict = {"turbines": [], "aircraft": []}
    if osm:
        rows_n, cols_n = dsm.shape
        to_px = lambda lon, lat: (lambda e, n: (e - west, north - n))(*to_bng.transform(lon, lat))  # noqa: E731
        mapped = np.zeros_like(solid)
        from_osm = []
        outlines = []
        for el in osm["elements"]:
            tags = el.get("tags", {})
            if "building" not in tags or el["type"] != "way" or len(el.get("geometry", [])) < 4:
                continue
            if tags.get("historic") == "aircraft":
                continue   # an aircraft on show is sometimes mapped as a building too (Carlisle's Vulcan): it is modelled as an aircraft below
            pts = [to_px(g["lon"], g["lat"]) for g in el["geometry"]]
            xs_, ys_ = [p[0] for p in pts], [p[1] for p in pts]
            x0, x1, y0, y1 = int(min(xs_)) - 9, int(max(xs_)) + 10, int(min(ys_)) - 9, int(max(ys_)) + 10
            if x0 < 0 or y0 < 0 or x1 > cols_n or y1 > rows_n:
                continue
            tile = Image.new("L", (x1 - x0, y1 - y0), 0)
            ImageDraw.Draw(tile).polygon([(x - x0, y - y0) for x, y in pts], fill=1)
            inside = np.asarray(tile, dtype=bool)
            if inside.sum() < 6:
                continue
            around = ndimage.binary_dilation(inside, iterations=7) & ~ndimage.binary_dilation(inside, iterations=3)
            roof, base = dsm[y0:y1, x0:x1][inside], dsm[y0:y1, x0:x1][around]
            roof, base = roof[np.isfinite(roof)], base[np.isfinite(base)]
            usual = float(tags.get("height", "0").split()[0]) if tags.get("height", "").replace(".", "").split(" ")[0].isdigit() else 0
            usual = usual or USUAL_HEIGHT.get(tags["building"], 5.5)
            if len(roof) >= 4 and len(base) >= 4:
                floor = np.percentile(base, 20)
                eave, mid, ridge = (float(v - floor) for v in np.percentile(roof, [25, 55, 95]))
            else:
                eave = mid = ridge = 0
            if mid < 1.8:      # the survey does not show it (too new, or outside the survey): the usual height for its kind
                eave, mid, ridge = usual * 0.8, usual, usual
            ys, xs = np.nonzero(inside)
            cx, cy, angle, length, width = best_rectangle(xs.astype(np.float32), ys.astype(np.float32))
            pitched = ridge - eave >= 0.8 and width >= 4
            colour = (rgb[y0:y1, x0:x1][inside].mean(axis=0) * 255).round().astype(int).tolist()
            from_osm.append([
                round(west + x0 + cx + 0.5 - e_c, 1), round(north - (y0 + cy + 0.5) - n_c, 1),
                round(float(np.cos(angle)), 3), round(float(-np.sin(angle)), 3),
                round(float(length), 1), round(float(width), 1),
                round(float(eave if pitched else mid), 1), round(float(ridge if pitched else mid), 1),
                *colour,
            ])
            mapped[y0:y1, x0:x1] |= ndimage.binary_dilation(inside, iterations=2)
            outlines.append(pts)
        # keep what LIDAR found only where the map has nothing
        kept = [b for b in buildings if not mapped[int(np.clip(north - (b[1] + n_c), 0, rows_n - 1)), int(np.clip(b[0] + e_c - west, 0, cols_n - 1))]]
        print(f"  {len(from_osm)} buildings from OpenStreetMap outlines, {len(kept)} more from LIDAR alone", flush=True)
        buildings = kept + from_osm
        is_building |= mapped

        # The survey sees a turbine's tower as a tree and a parked aircraft as a flat-roofed shed with a
        # tree for a fin. Where one of these is modelled in its own right, nothing else may stand.
        claimed = np.zeros_like(solid)
        ground_at = lambda x, y: float(np.nanpercentile(dsm[max(0, int(y) - 25):int(y) + 25, max(0, int(x) - 25):int(x) + 25], 10))  # noqa: E731
        for el in osm["elements"]:
            tags = el.get("tags", {})
            geom = el.get("geometry") or ([{"lon": el["lon"], "lat": el["lat"]}] if "lat" in el else [])
            if not geom:
                continue
            pts = [to_px(g["lon"], g["lat"]) for g in geom]
            x, y = float(np.mean([p[0] for p in pts])), float(np.mean([p[1] for p in pts]))
            here = [round(west + x - e_c, 1), round(north - y - n_c, 1)]
            covered = 30 <= x < cols_n - 30 and 30 <= y < rows_n - 30
            if tags.get("generator:source") == "wind":
                hub = 0.0
                if covered:
                    # the survey catches the tower and the nacelle on top of it
                    patch = dsm[int(y) - 5:int(y) + 6, int(x) - 5:int(x) + 6]
                    if np.isfinite(patch).any():
                        hub = float(np.nanmax(patch)) - ground_at(x, y)
                elif "ea" in sources:
                    # outside the square that was surveyed for trees and buildings: look at the survey just round it
                    hub = turbine_height(e_c + here[0], n_c + here[1])
                surveyed = 8 <= hub <= 160
                # failing the survey, what the map says; failing that, a small farm turbine
                said = metres(tags.get("height:hub"))
                hub = hub if surveyed else said if 8 <= said <= 160 else 25.0
                across = metres(tags.get("rotor:diameter"))
                rotor = across if 5 <= across <= 200 else hub * 0.8
                features["turbines"].append({"at": here, "hubM": round(hub, 1), "rotorM": round(rotor, 1), "surveyed": surveyed})
                if covered:
                    reach = int(max(6, hub * 0.4))   # the sweep of the blades, seen from above
                    yy, xx = np.ogrid[-reach:reach + 1, -reach:reach + 1]
                    claimed[int(y) - reach:int(y) + reach + 1, int(x) - reach:int(x) + reach + 1] |= (xx * xx + yy * yy) <= reach * reach
            elif tags.get("historic") == "aircraft" and len(pts) >= 6 and covered:
                if mapped[int(y), int(x)]:
                    continue   # indoors
                features["aircraft"].append({
                    "name": tags.get("name") or tags.get("model") or "Aircraft", "model": tags.get("model", ""),
                    "outline": [[round(west + px - e_c, 2), round(north - py - n_c, 2)] for px, py in pts],
                })
                shadow = Image.new("L", (cols_n, rows_n), 0)
                ImageDraw.Draw(shadow).polygon(pts, fill=1)
                claimed |= ndimage.binary_dilation(np.asarray(shadow, dtype=bool), iterations=5)
        before = len(buildings)
        buildings = [b for b in buildings if not claimed[int(np.clip(north - (b[1] + n_c), 0, rows_n - 1)), int(np.clip(b[0] + e_c - west, 0, cols_n - 1))]]
        is_building |= claimed   # and no trees there either
        print(f"  {len(features['turbines'])} wind turbines, {len(features['aircraft'])} aircraft on show; "
              f"{before - len(buildings)} buildings dropped where one of them stands", flush=True)

    # ---- trees: the high points of the vegetation heights
    near_building = ndimage.binary_dilation(is_building, iterations=clear)
    canopy = np.where((veg >= MIN_TREE_M) & ~near_building, veg, 0)
    smooth = ndimage.gaussian_filter(canopy, 1.0)
    tops_small = (smooth == ndimage.maximum_filter(smooth, size=5)) & (smooth < 9)
    tops_big = (smooth == ndimage.maximum_filter(smooth, size=9)) & (smooth >= 9)
    tops = (tops_small | tops_big) & (smooth >= MIN_TREE_M)
    rows, cols = np.nonzero(tops)
    tree_h = ndimage.maximum_filter(canopy, size=3)[rows, cols]
    blurred = ndimage.uniform_filter(rgb, size=(3, 3, 1))[rows, cols]
    colour = np.clip((0.6 * blurred + 0.4 * BASE_GREEN) * 1.3, 0, 1)
    trees = np.column_stack([
        west + cols + 0.5 - e_c, north - rows - 0.5 - n_c, tree_h,
        np.clip(0.36 * tree_h, 1.4, 7.0), colour,   # crown about three-quarters as wide as the tree is tall
    ]).astype("<f4")
    if len(trees) > MAX_TREES:
        # keep everything near the airfield, thin out the rest
        inner = pack["rings"][0]["size"] / 2
        close = (np.abs(trees[:, 0]) < inner) & (np.abs(trees[:, 1]) < inner)
        rng = np.random.default_rng(1)
        keep = close | (rng.random(len(trees)) < (MAX_TREES - close.sum()) / max(1, (~close).sum()))
        trees = trees[keep]
    print(f"  {len(trees)} trees", flush=True)

    trees.tofile(out / "trees.bin")
    (out / "buildings.json").write_text(json.dumps(buildings, separators=(",", ":")))
    pack = json.loads((out / "pack.json").read_text(encoding="utf-8"))  # re-read: the map page may have saved meanwhile
    pack["trees"], pack["buildings"] = "trees.bin", "buildings.json"
    import shared_objects
    # turbines whose size the airfield's file gives are set to that, whatever the survey made of them
    given = shared_objects.known_turbines(features, cfg, [e_c, n_c])
    if given:
        print(f"  {given} wind turbines set from {Path(args[0]).name}", flush=True)
    if features["turbines"] or features["aircraft"]:
        (out / "features.json").write_text(json.dumps(features, separators=(",", ":")))
        pack["features"] = "features.json"
    (out / "pack.json").write_text(json.dumps(pack, indent=1))
    print("wrote", out)
    # and the copy that goes into git for other people, without the colours taken from the photo
    print("shared:", shared_objects.export(out))

    if debug:
        # the middle 1.4 km, 2 pixels to the metre, with finds drawn on
        half = 700
        c = height.shape[0] // 2
        crop = (rgb[c - half:c + half, c - half:c + half] * 255).astype(np.uint8)
        img = Image.fromarray(crop).resize((half * 4, half * 4), Image.BICUBIC)
        d = ImageDraw.Draw(img)
        to_px = lambda e, n: ((e + e_c - west - (c - half)) * 2, (north - n - n_c - (c - half)) * 2)  # noqa: E731
        for e, n, de, dn, length, width, *_ in buildings:
            if abs(e) > half or abs(n) > half:
                continue
            corners = [(e + de * a * length / 2 - dn * b * width / 2, n + dn * a * length / 2 + de * b * width / 2)
                       for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
            d.polygon([to_px(*p) for p in corners], outline=(255, 60, 60))
        for e, n, h, r, *_ in trees:
            if abs(e) > half or abs(n) > half:
                continue
            x, y = to_px(e, n)
            d.ellipse([x - r * 2, y - r * 2, x + r * 2, y + r * 2], outline=(255, 235, 60))
        path = CACHE / f"objects-{cfg['id']}.jpg"
        img.save(path, quality=85)
        print("debug image", path)


if __name__ == "__main__":
    main()
