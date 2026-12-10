# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""Trees, buildings and one-off landmarks for each airfield, in a form that can be shared.

    uv run tools/shared_objects.py airfields/oxenhope.json     put the shared objects into your own pack
    uv run tools/shared_objects.py --export                    (owner) refresh objects/ from the packs on this machine
    uv run tools/shared_objects.py --turbines airfields/oxenhope.json
                                                               set the turbines the airfield's file gives a size for

Finding the trees and buildings (tools/bake_objects.py) means downloading a lot of LIDAR and
takes a while. What it finds is kept in objects/<id>/, in git, so that nobody else has to:

- trees.bin       three numbers a tree: metres east and north of the pack's centre, and height
- buildings.json  eight numbers a building: middle (east, north), direction of its long side
                  (cos, sin), length, width, height of the eaves and of the ridge
- features.json   wind turbines and aircraft on show, as tools/bake_objects.py writes them
- meta.json       the pack centre the positions are measured from, and what the objects came from

There are no colours in there. In a pack each tree and roof is tinted from the aerial photo,
and the photo is Esri's and may not be passed on, so the tints are left out and put back on
your own machine from your own copy of the photo. Without a photo they get plain colours.

Sources: Environment Agency and Scottish Government LIDAR (Open Government Licence v3.0) and
OpenStreetMap (Open Database Licence, (c) OpenStreetMap contributors).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None

ROOT = Path(__file__).resolve().parent.parent
SHARED = ROOT / "objects"
PACKS = ROOT / "public" / "scenery"
# the same green the trees are mixed with in tools/bake_objects.py
BASE_GREEN = np.array([0.20, 0.31, 0.14])
PLAIN_LEAF = np.array([0.27, 0.37, 0.21])
PLAIN_ROOF = np.array([112, 108, 102])


def known_turbines(features: dict, cfg: dict, centre: list[float]) -> int:
    """Put right the wind turbines whose size the airfield's own file gives.

    The survey misses a slender tower as often as not, and the map seldom says how big a turbine
    is. Where somebody knows better, the airfield's file says so (`turbines`: where it stands, how
    high its hub is and how wide its rotor), and that wins: the turbine found within 60 m is put
    right, and one that was not found at all is added. Returns how many were set.
    """
    turbines = features.setdefault("turbines", [])
    for known in cfg.get("turbines", []):
        at = [round(known["bng"][0] - centre[0], 1), round(known["bng"][1] - centre[1], 1)]
        near = [t for t in turbines if (t["at"][0] - at[0]) ** 2 + (t["at"][1] - at[1]) ** 2 < 60 ** 2]
        if near:
            one = min(near, key=lambda t: (t["at"][0] - at[0]) ** 2 + (t["at"][1] - at[1]) ** 2)
        else:
            one = {}
            turbines.append(one)
        one.update({"at": at, "hubM": float(known["hubM"]), "rotorM": float(known["rotorM"]), "surveyed": False, "given": True})
    return len(cfg.get("turbines", []))


def export(pack_dir: Path) -> str | None:
    """Write objects/<id>/ from a pack's own files, leaving the colours behind."""
    pack = json.loads((pack_dir / "pack.json").read_text(encoding="utf-8"))
    if not pack.get("trees") and not pack.get("buildings"):
        return None
    out = SHARED / pack["id"]
    out.mkdir(parents=True, exist_ok=True)
    trees = np.fromfile(pack_dir / pack["trees"], dtype="<f4").reshape(-1, 7) if pack.get("trees") else np.zeros((0, 7), "<f4")
    trees[:, :3].astype("<f4").tofile(out / "trees.bin")
    buildings = json.loads((pack_dir / pack["buildings"]).read_text(encoding="utf-8")) if pack.get("buildings") else []
    (out / "buildings.json").write_text(json.dumps([b[:8] for b in buildings], separators=(",", ":")))
    turbines = aircraft = 0
    if pack.get("features"):
        features = json.loads((pack_dir / pack["features"]).read_text(encoding="utf-8"))
        (out / "features.json").write_text(json.dumps(features, separators=(",", ":")))
        turbines, aircraft = len(features.get("turbines", [])), len(features.get("aircraft", []))
    elif (out / "features.json").exists():
        (out / "features.json").unlink()
    heights = pack.get("heights", [])
    (out / "meta.json").write_text(json.dumps({
        "id": pack["id"],
        "centreBng": pack["centreBng"],
        "trees": len(trees), "buildings": len(buildings), "turbines": turbines, "aircraft": aircraft,
        "sources": (["Environment Agency LIDAR, Open Government Licence v3.0"] if "ea" in heights else [])
                   + (["Scottish Government LIDAR, Open Government Licence v3.0"] if "scot" in heights else [])
                   + ["OpenStreetMap, Open Database Licence, (c) OpenStreetMap contributors"],
    }, indent=1) + "\n")
    return f"{pack['id']}: {len(trees)} trees, {len(buildings)} buildings, {turbines} turbines, {aircraft} aircraft"


def photo(pack_dir: Path, pack: dict) -> tuple[np.ndarray, float, float] | None:
    """Your own photo at 1 m a pixel over the pack's inner two rings, with where its top-left corner is."""
    try:
        size = int(pack["rings"][1]["size"])
        outer = Image.open(pack_dir / pack["rings"][1]["photo"]).convert("RGB").resize((size, size), Image.BOX)
        inner_size = int(pack["rings"][0]["size"])
        inner = Image.open(pack_dir / pack["rings"][0]["photo"]).convert("RGB").resize((inner_size, inner_size), Image.BOX)
    except (OSError, KeyError, IndexError):
        return None
    a = (size - inner_size) // 2
    outer.paste(inner, (a, a))
    e_c, n_c = pack["centreBng"]
    return np.asarray(outer), e_c - size / 2, n_c + size / 2


def install(shared: Path, pack_dir: Path) -> str:
    """Put objects/<id>/ into a pack, tinting each tree and roof from the pack's own photo."""
    pack = json.loads((pack_dir / "pack.json").read_text(encoding="utf-8"))
    meta = json.loads((shared / "meta.json").read_text(encoding="utf-8"))
    e_c, n_c = pack["centreBng"]
    # positions are from the centre the objects were found round; a pack baked round another centre is allowed for
    de, dn = meta["centreBng"][0] - e_c, meta["centreBng"][1] - n_c
    found = photo(pack_dir, pack)

    trees = np.fromfile(shared / "trees.bin", dtype="<f4").reshape(-1, 3).astype(np.float64)
    trees[:, 0] += de
    trees[:, 1] += dn
    if found is not None and len(trees):
        rgb, west, north = found
        # each tree takes the photo's colour where it stands, smoothed over the three metres round it, mixed with green
        soft = np.asarray(Image.fromarray(rgb).filter(ImageFilter.BoxBlur(1))).astype(np.float32) / 255
        cols = np.clip(np.floor(trees[:, 0] + e_c - west).astype(int), 0, soft.shape[1] - 1)
        rows = np.clip(np.floor(north - (trees[:, 1] + n_c)).astype(int), 0, soft.shape[0] - 1)
        colour = np.clip((0.6 * soft[rows, cols] + 0.4 * BASE_GREEN) * 1.3, 0, 1)
    else:
        # no photo: one green, a little lighter or darker from tree to tree
        vary = 0.88 + 0.24 * ((trees[:, 0] * 12.9898 + trees[:, 1] * 78.233) % 1.0)
        colour = np.clip(PLAIN_LEAF[None, :] * vary[:, None], 0, 1)
    full = np.column_stack([trees, np.clip(0.36 * trees[:, 2], 1.4, 7.0), colour]).astype("<f4")
    full.tofile(pack_dir / "trees.bin")

    buildings = json.loads((shared / "buildings.json").read_text(encoding="utf-8"))
    done = []
    for cx, cy, c, s, length, width, eave, ridge in buildings:
        cx, cy = cx + de, cy + dn
        roof = PLAIN_ROOF
        if found is not None:
            rgb, west, north = found
            # the photo's colour over the roof: a few points along and across it
            along = np.linspace(-0.4, 0.4, 5)[:, None] * length
            across = np.linspace(-0.3, 0.3, 3)[None, :] * width
            e = cx + along * c - across * s
            n = cy + along * s + across * c
            cols = np.clip(np.floor(e + e_c - west).astype(int), 0, rgb.shape[1] - 1)
            rows = np.clip(np.floor(north - (n + n_c)).astype(int), 0, rgb.shape[0] - 1)
            roof = rgb[rows, cols].reshape(-1, 3).mean(axis=0)
        done.append([round(cx, 1), round(cy, 1), c, s, length, width, eave, ridge, *np.round(roof).astype(int).tolist()])
    (pack_dir / "buildings.json").write_text(json.dumps(done, separators=(",", ":")))

    pack["trees"], pack["buildings"] = "trees.bin", "buildings.json"
    if (shared / "features.json").exists():
        features = json.loads((shared / "features.json").read_text(encoding="utf-8"))
        if de or dn:
            for t in features.get("turbines", []):
                t["at"] = [t["at"][0] + de, t["at"][1] + dn]
            for a in features.get("aircraft", []):
                a["outline"] = [[p[0] + de, p[1] + dn] for p in a["outline"]]
        (pack_dir / "features.json").write_text(json.dumps(features, separators=(",", ":")))
        pack["features"] = "features.json"
    (pack_dir / "pack.json").write_text(json.dumps(pack, indent=1))
    return f"{len(full)} trees and {len(done)} buildings from objects/{meta['id']}, " + ("tinted from your photo" if found is not None else "in plain colours (no photo found)")


def main() -> None:
    if "--export" in sys.argv:
        for path in sorted(PACKS.glob("*/pack.json")):
            line = export(path.parent)
            if line:
                print(line)
        return
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        raise SystemExit(__doc__)
    airfield = json.loads(Path(args[0]).read_text(encoding="utf-8"))["id"]
    if not (SHARED / airfield / "meta.json").exists():
        raise SystemExit(f"nothing shared for {airfield}: run tools/bake_objects.py to find its trees and buildings")
    if not (PACKS / airfield / "pack.json").exists():
        raise SystemExit(f"no pack for {airfield} yet: run tools/bake.py first")
    if "--turbines" in sys.argv:
        # only put the turbines right, in the pack and in the shared copy, without finding everything again
        pack_dir = PACKS / airfield
        pack = json.loads((pack_dir / "pack.json").read_text(encoding="utf-8"))
        path = pack_dir / "features.json"
        features = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {"turbines": [], "aircraft": []}
        given = known_turbines(features, json.loads(Path(args[0]).read_text(encoding="utf-8")), pack["centreBng"])
        path.write_text(json.dumps(features, separators=(",", ":")))
        if pack.get("features") != "features.json":
            pack["features"] = "features.json"
            (pack_dir / "pack.json").write_text(json.dumps(pack, indent=1))
        print(f"{given} wind turbines set from {Path(args[0]).name}; shared:", export(pack_dir))
        return
    print(install(SHARED / airfield, PACKS / airfield))


if __name__ == "__main__":
    main()
