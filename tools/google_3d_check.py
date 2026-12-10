"""Does Google have real 3D (buildings and trees with shape) at a place, or only
smooth ground with a photo laid on it?

    python3 tools/google_3d_check.py "Oxenhope airfield" 53.8128 -1.932 300

The last number is the height of the ground above sea level, in metres; a rough
figure is enough. Give several places by repeating the four values.

It walks Google's Photorealistic 3D Tiles down to the finest tile at each place
and counts the triangles in it. A finest tile is about 40 m across: a few hundred
triangles means bare ground, a few thousand means real 3D.

The key is read from .env.local (VITE_GOOGLE_TILES_KEY). Each run counts as one
session against the 1,000 free sessions a month.
"""
from __future__ import annotations

import json
import math
import pathlib
import struct
import sys
import urllib.parse
import urllib.request

BASE = "https://tile.googleapis.com"
ROOT = pathlib.Path(__file__).resolve().parent.parent


def read_key() -> str:
    for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
        if line.startswith("VITE_GOOGLE_TILES_KEY="):
            return line.split("=", 1)[1].strip()
    sys.exit("No VITE_GOOGLE_TILES_KEY in .env.local")


KEY = read_key()
session: str | None = None
fetched: dict[str, dict] = {}


def url_for(uri: str) -> str:
    global session
    u = urllib.parse.urlparse(uri)
    q = dict(urllib.parse.parse_qsl(u.query))
    session = q.get("session", session)
    if session:
        q["session"] = session
    q["key"] = KEY
    return f"{BASE}{u.path}?{urllib.parse.urlencode(q)}"


def get_json(uri: str) -> dict:
    path = urllib.parse.urlparse(uri).path
    if path not in fetched:
        fetched[path] = json.load(urllib.request.urlopen(url_for(uri), timeout=30))
    return fetched[path]


def ecef(lat: float, lon: float, h: float) -> tuple[float, float, float]:
    a, e2 = 6378137.0, 6.69437999014e-3
    la, lo = math.radians(lat), math.radians(lon)
    n = a / math.sqrt(1 - e2 * math.sin(la) ** 2)
    return ((n + h) * math.cos(la) * math.cos(lo), (n + h) * math.cos(la) * math.sin(lo), (n * (1 - e2) + h) * math.sin(la))


def holds(box: list[float], points: list[tuple[float, float, float]]) -> bool:
    for p in points:
        d = [p[i] - box[i] for i in range(3)]
        if all(abs(sum(d[i] * box[3 + 3 * k + i] for i in range(3))) <= sum(v * v for v in box[3 + 3 * k: 6 + 3 * k]) for k in range(3)):
            return True
    return False


def deepest(node: dict, points, depth: int) -> tuple[int, dict]:
    kids = node.get("children") or []
    if not kids:
        uri = (node.get("content") or {}).get("uri", "")
        if ".json" in uri and len(fetched) < 400:
            return deepest(get_json(uri)["root"], points, depth)
        return depth, node
    best = (depth, node)
    for kid in kids:
        if holds(kid["boundingVolume"]["box"], points):
            got = deepest(kid, points, depth + 1)
            if got[0] > best[0]:
                best = got
    return best


def main() -> None:
    args = sys.argv[1:]
    if not args or len(args) % 4:
        sys.exit(__doc__)
    root = get_json("/v1/3dtiles/root.json")["root"]
    for i in range(0, len(args), 4):
        name, lat, lon, amsl = args[i], float(args[i + 1]), float(args[i + 2]), float(args[i + 3])
        # the tiles measure height from the ellipsoid, about 50 m more than from sea level in Britain; try a spread
        points = [ecef(lat, lon, amsl + 50 + dh) for dh in range(-40, 41, 5)]
        depth, node = deepest(root, points, 0)
        data = urllib.request.urlopen(url_for(node["content"]["uri"]), timeout=30).read()
        gltf = json.loads(data[20: 20 + struct.unpack("<I", data[12:16])[0]])
        triangles = sum(gltf["accessors"][p["indices"]]["count"] // 3 for m in gltf.get("meshes", []) for p in m["primitives"] if "indices" in p)
        box = node["boundingVolume"]["box"]
        across = max(2 * math.sqrt(sum(v * v for v in box[3 + 3 * k: 6 + 3 * k])) for k in range(3))
        verdict = "real 3D" if triangles > 1200 else "some shape" if triangles > 500 else "bare ground with a photo on it"
        print(f"{name:32s} finest tile {across:4.0f} m across, {triangles:5d} triangles: {verdict}")


if __name__ == "__main__":
    main()
