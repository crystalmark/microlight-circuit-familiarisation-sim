# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "pyproj", "tifffile", "scipy", "rasterio"]
# ///
"""Bake a scenery pack for one airfield.

    uv run tools/bake.py airfields/oxenhope.json

Writes public/scenery/<id>/: pack.json, ringN.height.bin, ringN.jpg.

The pack is a set of nested square "rings" centred on the airfield. Each ring
is a 513 x 513 grid of heights and one photo. Ring 0 is 1,024 m across with a
2 m grid; each later ring is 4 times wider and 4 times coarser. Everything is
in British National Grid metres, so the viewer can treat the world as flat.

Sources:
  heights  England: Environment Agency LIDAR Composite DTM 1 m (Open Government Licence)
           Scotland: Scottish Government LIDAR DTM, 50 cm or 1 m, where it has been flown
           (Open Government Licence), for the two inner rings
           anywhere else, and under any gaps: Copernicus GLO-30, a 30 m surface model
  photos   Esri World Imagery tiles (see README: fine for a private prototype,
           needs replacing with a keyed service before the sim is shared)
"""
from __future__ import annotations

import io
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
import tifffile
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds
from scipy import ndimage

import logging
logging.getLogger("tifffile").setLevel(logging.ERROR)

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "cache"
UA = "scenery-bake-script/0.1"

GRID = 513          # vertices per ring side
RINGS = 4           # 1 km, 4 km, 16 km, 65 km
RING0_SIZE = 1024   # metres
TEX = 4096          # photo pixels per ring side

WCS = "https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m-2022/wcs"
COVERAGE = "13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m"
# Two more Environment Agency surveys, used by bake_objects.py. Both 1 m, Open Government Licence.
# SURFACE is the last laser return: roofs, walls and vehicles, but bare trees mostly vanish.
# VEGETATION is the Vegetation Object Model: the height of trees and bushes above the ground.
SURFACE = ("https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-last-return-dsm-1m/wcs",
           "9ba4d5ac-d596-445a-9056-dae3ddec0178__Lidar_Composite_Elevation_LZ_DSM_1m")
VEGETATION = ("https://environment.data.gov.uk/spatialdata/vegetation-object-model/wcs",
              "ecae3bef-1e1d-4051-887b-9dc613c928ec__Vegetation_Object_Model_Elevation_2022")
# Scottish Government LIDAR, as plain files. Listed newest first: later surveys win where they overlap.
SCOT = "https://srsp-open-data.s3.eu-west-2.amazonaws.com"
SCOT_SETS = ["national-lidar-programme", "phase-6", "phase-5", "phase-4", "phase-3", "phase-2", "phase-1"]
# Copernicus GLO-30: the whole world at 30 m, in one-degree files. A surface model (it sees treetops
# and roofs), so it is only the fallback.
COPERNICUS = "https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif"
REMOTE = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
              GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="4", GDAL_HTTP_RETRY_DELAY="2")
TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
MAX_ZOOM = 19

to_bng = Transformer.from_crs(4326, 27700, always_xy=True)
to_wgs = Transformer.from_crs(27700, 4326, always_xy=True)


def fetch(url: str, dest: Path, tries: int = 8) -> bytes:
    if dest.exists() and dest.stat().st_size > 0:
        return dest.read_bytes()
    dest.parent.mkdir(parents=True, exist_ok=True)
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            data = urllib.request.urlopen(req, timeout=45).read()
            dest.write_bytes(data)
            return data
        except Exception as exc:  # noqa: BLE001 - retry anything, report the last
            last = exc
            if getattr(exc, "code", None) == 404:
                break  # not there, and asking again will not change that
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"failed to fetch {url}: {last}")


# ---------------------------------------------------------------- heights

def lidar_box(e0: float, n0: float, e1: float, n1: float, scale: float, tag: str,
              source: tuple[str, str] = (WCS, COVERAGE)) -> np.ndarray:
    url = (f"{source[0]}?service=WCS&version=2.0.1&request=GetCoverage&coverageId={source[1]}"
           f"&format=image/tiff&subset=E({e0:.0f},{e1:.0f})&subset=N({n0:.0f},{n1:.0f})")
    if scale != 1:
        url += f"&scalefactor={scale}"
    raw = fetch(url, CACHE / "lidar" / f"{tag}_{e0:.0f}_{n0:.0f}_{e1:.0f}_{n1:.0f}.tif")
    return tifffile.imread(io.BytesIO(raw)).astype(np.float32)


def lidar(e0: float, n0: float, e1: float, n1: float, scale: float, tag: str,
          source: tuple[str, str] = (WCS, COVERAGE)) -> tuple[np.ndarray, float, float, float]:
    """Fetch DTM for a BNG box. Returns (array north-up, west edge, north edge, pixel size).

    The server returns exactly the box asked for, so the pixel size follows from the width.
    It refuses very large requests, so 1 m data is fetched in 2 km pieces and joined.
    """
    if scale != 1:
        # Thinned out by the server. Asked for in one go, a box much over 16 km comes back
        # mostly empty, so wider ones are fetched as a grid of pieces and joined.
        px = 1 / scale
        n = max(1, math.ceil((e1 - e0) / 17000))
        if n == 1:
            arr = lidar_box(e0, n0, e1, n1, scale, tag, source)
            return arr, e0, n1, (e1 - e0) / arr.shape[1]
        we, hn = (e1 - e0) / n, (n1 - n0) / n
        want = (round(hn / px), round(we / px))
        rows = []
        for j in range(n):
            row = []
            for i in range(n):
                part = lidar_box(e0 + i * we, n1 - (j + 1) * hn, e0 + (i + 1) * we, n1 - j * hn, scale, tag, source)
                if part.shape != want:
                    part = ndimage.zoom(part, (want[0] / part.shape[0], want[1] / part.shape[1]), order=0)
                row.append(part)
            rows.append(np.hstack(row))
        return np.vstack(rows), e0, n1, px
    piece = 2000
    rows = []
    top = n1
    while top > n0:
        bottom = max(n0, top - piece)
        row, left = [], e0
        while left < e1:
            right = min(e1, left + piece)
            row.append(lidar_box(left, bottom, right, top, 1, tag, source))
            left = right
        rows.append(np.hstack(row))
        top = bottom
    return np.vstack(rows), e0, n1, 1.0


def fill_gaps(arr: np.ndarray) -> np.ndarray:
    """LIDAR has no data over water. Fill each gap flat, at the level of its lowest shore."""
    bad = ~np.isfinite(arr) | (arr < -1000) | (arr > 5000)
    if not bad.any():
        return arr
    out = arr.copy()
    if bad.all():
        out[:] = 0
        return out
    labels, count = ndimage.label(bad)
    edge = ndimage.binary_dilation(bad, iterations=1) & ~bad
    # which gap does each shore pixel belong to?
    grown = ndimage.grey_dilation(labels, size=3)
    shore_label = grown[edge]
    shore_height = arr[edge]
    level = np.full(count + 1, np.nan, dtype=np.float32)
    order = np.argsort(shore_label, kind="stable")
    sl, sh = shore_label[order], shore_height[order]
    starts = np.searchsorted(sl, np.arange(1, count + 1), side="left")
    ends = np.searchsorted(sl, np.arange(1, count + 1), side="right")
    for i in range(count):
        if ends[i] > starts[i]:
            level[i + 1] = np.percentile(sh[starts[i]:ends[i]], 5)
    level[np.isnan(level)] = 0  # gaps touching nothing valid: sea level
    out[bad] = level[labels[bad]]
    return out


# ---- Scotland

def square_origin(letters: str) -> tuple[int, int]:
    """South-west corner of a 100 km National Grid square, e.g. NT -> (300000, 600000)."""
    a, b = (ord(c) - 65 - (1 if c > "I" else 0) for c in letters.upper())
    e = ((a - 2) % 5) * 5 + b % 5
    n = 19 - (a // 5) * 5 - b // 5
    return e * 100000, n * 100000


def square_letters(e: float, n: float) -> str:
    e100, n100 = int(e // 100000), int(n // 100000)
    a = (19 - n100) - (19 - n100) % 5 + (e100 + 10) // 5
    b = (19 - n100) * 5 % 25 + e100 % 5
    return "".join(chr(v + 65 + (1 if v > 7 else 0)) for v in (a, b))


def tile_extent(name: str) -> tuple[float, float, float, float] | None:
    """Ground covered by a Scottish LIDAR file, from its name: NT57 (10 km), NT57NE (5 km) or NO5000 (1 km)."""
    ref = name.split("_")[0]
    if len(ref) < 4 or not ref[:2].isalpha():
        return None
    try:
        e0, n0 = square_origin(ref[:2])
    except ValueError:
        return None
    rest = ref[2:]
    if rest.isdigit() and len(rest) == 4:
        e, n, size = e0 + int(rest[:2]) * 1000, n0 + int(rest[2:]) * 1000, 1000
    elif rest[:2].isdigit() and len(rest) in (2, 4):
        e, n, size = e0 + int(rest[0]) * 10000, n0 + int(rest[1]) * 10000, 10000
        if len(rest) == 4:
            if rest[2:] not in ("NE", "NW", "SE", "SW"):
                return None
            size = 5000
            e += 5000 if rest[3] == "E" else 0
            n += 5000 if rest[2] == "N" else 0
    else:
        return None
    return e, n, e + size, n + size


def scot_files(e0: float, n0: float, e1: float, n1: float, kind: str = "dtm") -> list[str]:
    """Addresses of the Scottish LIDAR files that cover any of this box, newest survey first."""
    import re
    found = []
    prefixes = {square_letters(e, n) + str(int(e % 100000 // 10000))
                for e in np.arange(e0, e1 + 9999, 10000).clip(max=e1) for n in np.arange(n0, n1 + 9999, 10000).clip(max=n1)}
    for name in SCOT_SETS:
        for prefix in sorted(prefixes):
            listing = CACHE / "scot" / f"{name}_{kind}_{prefix}.xml"
            token, keys = "", []
            if listing.exists():
                keys = listing.read_text(encoding="utf-8").split()
            else:
                while True:
                    url = f"{SCOT}/?list-type=2&prefix=lidar/{name}/{kind}/27700/gridded/{prefix}" + (f"&continuation-token={urllib.parse.quote(token)}" if token else "")
                    for attempt in range(6):
                        try:
                            xml = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=45).read().decode()
                            break
                        except Exception:  # noqa: BLE001 - the store drops the odd connection
                            if attempt == 5:
                                raise
                            time.sleep(2 * (attempt + 1))
                    keys += re.findall(r"<Key>([^<]+\.tif)</Key>", xml)
                    more = re.search(r"<NextContinuationToken>([^<]+)", xml)
                    if not more:
                        break
                    token = more.group(1)
                listing.parent.mkdir(parents=True, exist_ok=True)
                listing.write_text("\n".join(keys))
            for key in keys:
                ext = tile_extent(key.rsplit("/", 1)[-1])
                if ext and ext[0] < e1 and ext[2] > e0 and ext[1] < n1 and ext[3] > n0:
                    found.append(f"{SCOT}/{key}")
    return found


def scot_lidar(e0: float, n0: float, e1: float, n1: float, px: float, kind: str = "dtm") -> np.ndarray:
    """Scottish LIDAR over a box at `px` metres a pixel, north-up. NaN where nothing has been flown."""
    rows, cols = round((n1 - n0) / px), round((e1 - e0) / px)
    out = np.full((rows, cols), np.nan, dtype=np.float32)
    with rasterio.Env(**REMOTE):
        for url in scot_files(e0, n0, e1, n1, kind):
            if not np.isnan(out).any():
                break
            part = None
            outside = False
            # The store drops a read now and then. Skipping the file would quietly leave a hole (once, at
            # East Fortune, it cost a third of the buildings and trees), so try again before giving up.
            for attempt in range(4):
                try:
                    with rasterio.open(url) as src:
                        b = src.bounds
                        w, s, e, n = max(e0, b.left), max(n0, b.bottom), min(e1, b.right), min(n1, b.top)
                        c0, c1 = round((w - e0) / px), round((e - e0) / px)
                        r0, r1 = round((n1 - n) / px), round((n1 - s) / px)
                        if c1 <= c0 or r1 <= r0:
                            outside = True
                            break
                        part = src.read(1, window=from_bounds(w, s, e, n, src.transform), out_shape=(r1 - r0, c1 - c0),
                                        resampling=Resampling.average, masked=True).astype(np.float32).filled(np.nan)
                    break
                except Exception as exc:  # noqa: BLE001 - one bad file should not stop the bake
                    print(f"    {url.rsplit('/', 1)[-1]}: {str(exc)[:70]} (try {attempt + 1} of 4)", flush=True)
                    time.sleep(3 * (attempt + 1))
            if outside:
                continue
            if part is None:
                print(f"    GAVE UP on {url.rsplit('/', 1)[-1]}: the result has a hole there. Run it again.", flush=True)
                continue
            part[(part < -500) | (part > 5000)] = np.nan
            target = out[r0:r1, c0:c1]
            fill = np.isnan(target) & np.isfinite(part)
            target[fill] = part[fill]
    return out


# ---- everywhere

def base_heights(e0: float, n0: float, e1: float, n1: float, px: float) -> np.ndarray:
    """Copernicus 30 m heights over a box, north-up. The sea, and anything missing, is 0."""
    rows, cols = round((n1 - n0) / px), round((e1 - e0) / px)
    out = np.zeros((rows, cols), dtype=np.float32)
    lon, lat = to_wgs.transform([e0, e1, e0, e1], [n0, n0, n1, n1])
    grid = from_origin(e0, n1, px, px)
    with rasterio.Env(**REMOTE):
        for la in range(math.floor(min(lat) - 0.01), math.floor(max(lat) + 0.01) + 1):
            for lo in range(math.floor(min(lon) - 0.01), math.floor(max(lon) + 0.01) + 1):
                name = f"Copernicus_DSM_COG_10_{'N' if la >= 0 else 'S'}{abs(la):02d}_00_{'E' if lo >= 0 else 'W'}{abs(lo):03d}_00_DEM"
                try:
                    with rasterio.open(COPERNICUS.format(name=name)) as src:
                        with WarpedVRT(src, crs="EPSG:27700", transform=grid, width=cols, height=rows,
                                       resampling=Resampling.bilinear, src_nodata=-32767, nodata=-32767) as vrt:
                            part = vrt.read(1)
                except Exception:  # noqa: BLE001 - a square that is all sea has no file
                    continue
                good = part > -1000
                out[good] = part[good]
    return out


def blend(arr: np.ndarray, base: np.ndarray, px: float) -> np.ndarray:
    """Fill the gaps in LIDAR with the coarse heights, easing one into the other over about 200 m."""
    bad = ~np.isfinite(arr)
    if not bad.any():
        return arr
    if bad.all():
        return base
    dist, (ri, ci) = ndimage.distance_transform_edt(bad, return_indices=True)
    offset = (arr - base)[ri, ci]  # how far the LIDAR sits from the coarse heights at the nearest surveyed spot
    out = arr.copy()
    out[bad] = (base + offset * np.exp(-dist * px / 200))[bad]
    return out


def ring_heights(e_c: float, n_c: float, size: float, index: int, sources: list[str]) -> np.ndarray:
    """Heights at the ring's grid nodes (row 0 = north edge), each the mean of the ground around it."""
    cell = size / (GRID - 1)
    fine = size <= 4096
    # work at 1 m where that is a sane size, else at a quarter of the grid spacing
    px = 1.0 if fine else cell / 4
    margin = cell
    e0, n0, e1, n1 = e_c - size / 2 - margin, n_c - size / 2 - margin, e_c + size / 2 + margin, n_c + size / 2 + margin
    west, north = e0, n1
    arr = None
    if "ea" in sources:
        try:
            arr, west, north, px = lidar(e0, n0, e1, n1, px if fine else 1 / (cell / 4), f"ring{index}_{e_c:.0f}_{n_c:.0f}_{size:.0f}")
            # exactly zero is how the service fills ground it has not surveyed, such as the far side of the border
            arr[~np.isfinite(arr) | (arr < -1000) | (arr > 5000) | (arr == 0)] = np.nan
        except Exception as exc:  # noqa: BLE001
            print(f"    no Environment Agency heights for this ring: {exc}", flush=True)
            arr = None
    if arr is None:
        arr = np.full((round((n1 - n0) / px), round((e1 - e0) / px)), np.nan, dtype=np.float32)
    if "scot" in sources and fine and np.isnan(arr).any():
        part = scot_lidar(e0, n0, e1, n1, px)
        if part.shape == arr.shape:
            fill = np.isnan(arr) & np.isfinite(part)
            arr[fill] = part[fill]
    missing = float(np.isnan(arr).mean())
    if missing > 0:
        print(f"    {missing:.0%} from the 30 m fallback", flush=True)
        # the fallback is coarse, so fetch it no finer than 10 m and stretch it to fit
        bpx = max(px, 10.0)
        base = base_heights(e0, n0, e1, n1, bpx)
        if base.shape != arr.shape:
            base = ndimage.zoom(base, (arr.shape[0] / base.shape[0], arr.shape[1] / base.shape[1]), order=1)
        arr = blend(arr, base, px)
    # box-average over one grid cell, then sample at the node positions
    k = max(1, round(cell / px))
    smooth = ndimage.uniform_filter(arr, size=k, mode="nearest") if k > 1 else arr
    xs = e_c - size / 2 + np.arange(GRID) * cell
    ys = n_c + size / 2 - np.arange(GRID) * cell
    col = (xs - west) / px - 0.5
    row = (north - ys) / px - 0.5
    rr, cc = np.meshgrid(row, col, indexing="ij")
    return ndimage.map_coordinates(smooth, [rr, cc], order=1, mode="nearest").astype(np.float32)


def match_edges(inner: np.ndarray, outer: np.ndarray, size_in: float, size_out: float) -> np.ndarray:
    """Ease the outer part of a ring's heights into the next ring out, so the two meet exactly.

    Without this there is a step where they meet whenever the two rings come from different
    surveys. In Scotland the 4 km ring is LIDAR (bare ground) and the 16 km ring is the 30 m
    worldwide model (which includes treetops and roofs): they differed by up to 12 m at East
    Fortune, which showed as a cliff 2 km from the airfield.
    """
    g = inner.shape[0]
    cell_in, cell_out = size_in / (g - 1), size_out / (g - 1)
    along = -size_in / 2 + np.arange(g) * cell_in            # east of the centre, and (negated) north of it
    col = (along + size_out / 2) / cell_out
    row = (size_out / 2 + along) / cell_out
    rr, cc = np.meshgrid(row, col, indexing="ij")
    there = ndimage.map_coordinates(outer, [rr, cc], order=1, mode="nearest")
    steps = np.minimum(np.arange(g), np.arange(g)[::-1])
    from_edge = np.minimum(steps[None, :], steps[:, None]) * cell_in
    band = max(size_in * 0.08, 6 * cell_in)                   # 330 m of the 4 km ring, 80 m of the 1 km one
    t = np.clip(from_edge / band, 0, 1)
    return (there + (inner - there) * t * t * (3 - 2 * t)).astype(np.float32)


def height_sources(e: float, n: float) -> list[str]:
    """Which LIDAR covers this spot: England's ("ea"), Scotland's ("scot"), both near the border, or neither."""
    found = []
    # England: ask for a small patch. The service answers "not found" at once outside its area,
    # so there is no need for the patience the real downloads get.
    url = (f"{WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId={COVERAGE}"
           f"&format=image/tiff&subset=E({e - 100:.0f},{e + 100:.0f})&subset=N({n - 100:.0f},{n + 100:.0f})")
    answered = False
    for attempt in range(6):
        try:
            raw = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=45).read()
            probe = tifffile.imread(io.BytesIO(raw)).astype(np.float32)
            if ((probe > -1000) & (probe < 5000) & (probe != 0)).sum() > 100:  # outside its area it can answer with zeros
                found.append("ea")
            answered = True
            break
        except Exception as exc:  # noqa: BLE001
            if getattr(exc, "code", None) == 404:
                answered = True  # a plain "not here"
                break
            time.sleep(3 * (attempt + 1))
    if not answered:
        # Never guess: carrying on would quietly swap 1 m LIDAR for the 30 m fallback.
        raise SystemExit("The Environment Agency height service is not answering, so it is not known whether it covers "
                         "this airfield. Try again later, or say so with --heights ea (or scot, or none).")
    for attempt in range(3):
        try:
            if np.isfinite(scot_lidar(e - 100, n - 100, e + 100, n + 100, 2.0)).any():
                found.append("scot")
            break
        except Exception as exc:  # noqa: BLE001
            print(f"  could not ask for Scottish LIDAR (try {attempt + 1}): {exc}", flush=True)
            time.sleep(3)
    return found


# ----------------------------------------------------------------- photos

def merc_px(lat: np.ndarray, lon: np.ndarray, z: int) -> tuple[np.ndarray, np.ndarray]:
    n = 256 * 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    return x, y


def ring_photo(e_c: float, n_c: float, size: float, lat: float) -> Image.Image:
    want = size / TEX  # metres per output pixel
    z = MAX_ZOOM
    while z > 1 and 156543.03 * math.cos(math.radians(lat)) / 2 ** (z - 1) <= want:
        z -= 1
    # where each output pixel sits in the tile mosaic: exact on a coarse lattice, interpolated between
    step = 32
    lat_n = TEX // step + 1
    ex = e_c - size / 2 + (np.arange(lat_n) * step + 0.5) * want
    ny = n_c + size / 2 - (np.arange(lat_n) * step + 0.5) * want
    ee, nn = np.meshgrid(ex, ny)
    lon_g, lat_g = to_wgs.transform(ee, nn)
    mx, my = merc_px(lat_g, lon_g, z)
    tx0, ty0 = int(mx.min() // 256), int(my.min() // 256)
    tx1, ty1 = int(mx.max() // 256), int(my.max() // 256)
    jobs = [(x, y) for x in range(tx0, tx1 + 1) for y in range(ty0, ty1 + 1)]
    print(f"    zoom {z}: {len(jobs)} tiles", flush=True)

    def get(xy: tuple[int, int]) -> tuple[int, int, bytes]:
        x, y = xy
        return x, y, fetch(TILES.format(z=z, x=x, y=y), CACHE / "tiles" / str(z) / str(x) / f"{y}.jpg")

    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256, 3), dtype=np.uint8)
    with ThreadPoolExecutor(8) as pool:
        for x, y, data in pool.map(get, jobs):
            tile = np.asarray(Image.open(io.BytesIO(data)).convert("RGB"))
            mosaic[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = tile

    # upsample the lattice to every output pixel
    idx = (np.arange(TEX) + 0.0) / step
    ii, jj = np.meshgrid(idx, idx, indexing="ij")
    px = ndimage.map_coordinates(mx - tx0 * 256, [ii, jj], order=1, mode="nearest") - 0.5
    py = ndimage.map_coordinates(my - ty0 * 256, [ii, jj], order=1, mode="nearest") - 0.5
    out = np.empty((TEX, TEX, 3), dtype=np.uint8)
    for c in range(3):
        out[..., c] = ndimage.map_coordinates(mosaic[..., c], [py, px], order=1, mode="nearest")
    return Image.fromarray(out)


# ------------------------------------------------------------------- main

def main() -> None:
    cfg_path = Path(sys.argv[1])
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    out = ROOT / "public" / "scenery" / cfg["id"]
    out.mkdir(parents=True, exist_ok=True)

    e, n = to_bng.transform(cfg["lon"], cfg["lat"])
    # snap the centre so every ring's edges fall on the next ring's grid lines
    snap = RING0_SIZE * 4 ** (RINGS - 1) / (GRID - 1) * 4
    e_c, n_c = round(e / snap) * snap, round(n / snap) * snap
    print(f"{cfg['name']}: BNG {e:.0f},{n:.0f} -> pack centre {e_c:.0f},{n_c:.0f}")
    forced = [a.split("=", 1)[1] if "=" in a else sys.argv[i + 1] for i, a in enumerate(sys.argv) if a.split("=")[0] == "--heights"]
    if forced:
        sources = [] if forced[0] == "none" else forced[0].split(",")
    else:
        sources = cfg.get("heights") or height_sources(e, n)
    print(f"  LIDAR here: {', '.join(sources) or 'none, so 30 m heights throughout'}", flush=True)

    heights_only = "--heights-only" in sys.argv   # leave the photos as they are
    all_heights = []
    for i in range(RINGS):
        size = RING0_SIZE * 4 ** i
        print(f"  ring {i}: {size / 1000:g} km heights", flush=True)
        all_heights.append(ring_heights(e_c, n_c, size, i, sources))
    for i in range(RINGS - 1):
        all_heights[i] = match_edges(all_heights[i], all_heights[i + 1], RING0_SIZE * 4 ** i, RING0_SIZE * 4 ** (i + 1))

    rings = []
    for i in range(RINGS):
        size = RING0_SIZE * 4 ** i
        print(f"  ring {i}: {size / 1000:g} km", flush=True)
        h = all_heights[i]
        lo, hi = float(h.min()), float(h.max())
        scale = max(hi - lo, 1e-3) / 65535
        ((h - lo) / scale).round().astype("<u2").tofile(out / f"ring{i}.height.bin")
        print(f"    heights {lo:.1f} to {hi:.1f} m", flush=True)
        if not (heights_only and (out / f"ring{i}.jpg").exists()):
            img = ring_photo(e_c, n_c, size, cfg["lat"])
            img.save(out / f"ring{i}.jpg", quality=86, subsampling=1)
            img.resize((TEX // 2, TEX // 2), Image.LANCZOS).save(out / f"ring{i}.half.jpg", quality=86, subsampling=1)
        rings.append({"size": size, "grid": GRID, "heights": f"ring{i}.height.bin",
                      "heightMin": lo, "heightScale": scale,
                      "photo": f"ring{i}.jpg", "photoHalf": f"ring{i}.half.jpg"})

    def local(bng: list[float]) -> list[float]:
        return [round(bng[0] - e_c, 2), round(bng[1] - n_c, 2)]

    # Runways, the start point, windsocks, walls and fences are kept in grid metres
    # (edit them on the map page, /map.html, rather than by hand).
    pack = {
        "id": cfg["id"], "name": cfg["name"],
        "centreBng": [e_c, n_c],
        "centreLatLon": [cfg["lat"], cfg["lon"]],
        "airfield": [round(e - e_c, 2), round(n - n_c, 2)],
        "runways": [{"name": r["name"], "widthM": r["widthM"], "confirmed": r.get("confirmed", False),
                     "surface": r.get("surface", "long-grass"),
                     **({"circuit": r["circuit"]} if r.get("circuit") else {}),
                     **({"emergencyOnly": True} if r.get("emergencyOnly") else {}),
                     "ends": [local(p) for p in r["endsBng"]]} for r in cfg.get("runways", [])],
        "start": {"position": local(cfg["start"]["bng"]), "heading": cfg["start"]["heading"]},
        "windsocks": [{"position": local(w["bng"]), "heightM": w["heightM"]} for w in cfg.get("windsocks", [])],
        "barriers": [{"kind": b["kind"], "heightM": b["heightM"], "points": [local(p) for p in b["pointsBng"]]}
                     for b in cfg.get("barriers", [])],
        **({"overheadJoinFt": cfg["overheadJoinFt"]} if cfg.get("overheadJoinFt") else {}),
        **({"deadsideMaxM": cfg["deadsideMaxM"]} if cfg.get("deadsideMaxM") else {}),
        **({"radio": cfg["radio"]} if cfg.get("radio") else {}),
        # aircraft standing beside the strip: where each stands, the way its nose points, and how it looks
        **({"parked": [{"kind": p.get("kind", "flexwing"), "position": local(p["bng"]), "heading": p["heading"],
                        **({"look": p["look"]} if p.get("look") else {})}
                       for p in cfg["parked"]]} if cfg.get("parked") else {}),
        # signs beside the taxiways: holding point names and the like
        **({"signs": [{"text": s["text"], "kind": s["kind"], "position": local(s["bng"]), "facing": s["facing"]}
                      for s in cfg["signs"]]} if cfg.get("signs") else {}),
        # an airfield's own circuits, where it publishes ones that are not plain rectangles
        **({"patterns": [{**{k: v for k, v in pat.items() if k != "cornersBng"}, "corners": [local(c) for c in pat["cornersBng"]]}
                         for pat in cfg["patterns"]]} if cfg.get("patterns") else {}),
        # places the airfield asks pilots not to fly over: each a point or a line, and how far round it
        **({"avoidAreas": [{"name": a["name"], "radiusM": a["radiusM"], "points": [local(p) for p in a["pointsBng"]]}
                           for a in cfg["avoidAreas"]]} if cfg.get("avoidAreas") else {}),
        "rings": rings,
        "heights": sources,
        "attribution": "Terrain: " + ", ".join(
            (["Environment Agency LIDAR Composite"] if "ea" in sources else [])
            + (["Scottish Government LIDAR"] if "scot" in sources else [])
        ) + (", Open Government Licence v3.0; " if sources else "") + "Copernicus GLO-30 (ESA). "
                       "Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community.",
    }
    # Trees and buildings come from tools/bake_objects.py; keep pointing at them if they are there.
    # But only if they were found round this centre: every position in them is measured from the
    # pack's centre, and a runway added or moved can shift that by half a kilometre. (Sherburn's
    # were left 512 m out that way, with a hangar standing on the runway.) Then they are thrown
    # away, and put back below from objects/<id>/, which knows the centre it was measured from.
    before = json.loads((out / "pack.json").read_text(encoding="utf-8")).get("centreBng") if (out / "pack.json").exists() else None
    moved = before is not None and [float(v) for v in before] != [float(e_c), float(n_c)]
    for key, name in (("trees", "trees.bin"), ("buildings", "buildings.json"), ("features", "features.json")):
        if (out / name).exists():
            if moved:
                (out / name).unlink()
            else:
                pack[key] = name
    if moved:
        print(f"  the pack's centre has moved from {before[0]:.0f},{before[1]:.0f}: its trees and buildings no longer fit.\n"
              "  Run tools/bake_objects.py for this airfield to find them again round the new centre.", flush=True)
    (out / "pack.json").write_text(json.dumps(pack, indent=1))
    # Trees and buildings somebody has already found for this airfield are in objects/<id>/:
    # put them in, tinted from the photo just downloaded, unless this pack has its own.
    import shared_objects
    if "trees" not in pack and (shared_objects.SHARED / cfg["id"] / "meta.json").exists():
        print("objects:", shared_objects.install(shared_objects.SHARED / cfg["id"], out))
    write_index()
    print("wrote", out)


def write_index() -> None:
    """The list of airfields the sim can offer: every pack that has been baked."""
    packs = []
    for path in sorted((ROOT / "public" / "scenery").glob("*/pack.json")):
        pack = json.loads(path.read_text(encoding="utf-8"))
        packs.append({"id": pack["id"], "name": pack["name"]})
    packs.sort(key=lambda p: p["name"])
    (ROOT / "public" / "scenery" / "index.json").write_text(json.dumps(packs, indent=1))


if __name__ == "__main__":
    main()
