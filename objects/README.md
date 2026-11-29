# Trees, buildings and landmarks for each airfield

What `tools/bake_objects.py` found for each airfield, kept here so that nobody else has to
download the LIDAR and run it again. `tools/bake.py` puts these into your scenery pack when it
builds one, and tints each tree and roof from your own copy of the aerial photo.

For each airfield:

- `trees.bin`: three numbers a tree (32-bit, little-endian): metres east and north of the
  pack's centre, and height in metres.
- `buildings.json`: eight numbers a building: its middle (east, north), the direction of its
  long side (cos, sin), length, width, and the heights of its eaves and ridge, in metres.
- `features.json`: wind turbines (where, hub height, rotor width) and aircraft on show (name
  and outline), where there are any.
- `meta.json`: the pack centre the positions are measured from (National Grid metres), how
  many of each there are, and what they came from.

There are no colours here. In a pack every tree and roof is tinted from the aerial photo,
which is Esri's and may not be passed on, so the tints are left out.

## Where it comes from, and its terms

The code in this repository is under the MIT licence. The data in this folder is not: it is
made from other people's data and keeps their terms.

- Heights of trees and buildings, and some building shapes: Environment Agency LIDAR
  Composite and Scottish Government LIDAR. Contains public sector information licensed under
  the Open Government Licence v3.0.
- Other building shapes, wind turbines and aircraft on show: OpenStreetMap.
  (c) OpenStreetMap contributors, available under the Open Database Licence
  (https://www.openstreetmap.org/copyright). If you change or add to this data and pass it on,
  it has to be on the same terms.

`meta.json` says which of the two LIDAR surveys an airfield used.
