# Flexwing sim

A flexwing (weight-shift microlight) simulator that runs in a browser: flat on a
computer screen, or in VR in a Quest 3's own browser. The aim is to get to know an
airfield before flying there for real.

This is the first milestone: real ground and photos around Oxenhope, a basic
P&M QuikR flight model, and the headset's controllers standing in for the bar.

## Run it on a computer

```bash
npm install
npm run dev
```

Open http://localhost:5173.

It is written and tried on a Mac. Nothing in it is meant to be particular
to one: it needs Node
(a version that runs TypeScript files as they are, 22.18 or later) and a
browser, and the commands are the same on Windows and Linux. Two things
differ there:

- The tools that build scenery are Python, run with `uv`. Where this page
  says `python3`, Windows calls it `python` or `py`.
- On Windows the firewall asks, the first time, whether Node may accept
  connections. Allow it on private networks, or the headset cannot reach the
  server (see below).

Keys: arrows move the bar (down = push out, nose up), W/S engine rpm up/down
(Shift for faster), Z/X steer on
the ground, B brake, R back to the runway, 1/2/3… start from each runway end, O runway outlines, Q altimeter on QFE or QNH, drag the mouse to look around.

## Run it in the Quest 3

The headset's browser only allows VR on https pages, so there is a second
server for it:

```bash
npm run dev:quest
```

It prints a "Network" address such as `https://192.168.x.x:5174`. With the
computer and the headset on the same Wi-Fi, type that address into the Quest's browser.
The certificate is home-made, so the browser warns once: choose Advanced, then
Proceed. Then press **Enter VR**.

If the headset cannot get the page, the server's own output says how far it
got: a line "192.168.x.x opened /" each time another machine opens the page,
and "connected, but no secure connection was made" when the headset reached
the computer but its browser would not accept the certificate (accept the warning
again). No line at all means nothing arrived: the wrong address, the two
not on the same network, or the computer's firewall turning it away.

The address has to be `https`. A browser given the bare address may ask in
plain `http`, which used to get no answer at all (the Quest's browser said
"empty response" and the server looked dead). Now the server sends such a
request on to the same address on https, and says so in its output
(`plainToSecure` in `vite.config.ts`).

In the headset:

- **Taking the bar:** turn your hands palm down, as on a bar, and you have hold
  of it. Turn them thumbs up and you have let go. Squeezing a grip button also
  holds it. A short buzz marks each change.
- The bar has one neutral place. Taking hold does not move it: it then moves by
  as much as your hands do, so reach for it where you see it. With one hand on
  it the other is free.
- Let go with both hands and the bar springs back to neutral and the aircraft
  flies hands-off, which is how to see what speed and climb a given rpm gives.
- **A** or **X** recentres the view. Pressed while holding the bar, it also
  makes where your hands are the bar's neutral place.
- **A** or **X** held down for a moment takes a screenshot instead (see Screenshots).
- A compass is clamped to the front strut, below where the bar meets the strut
  and just left of the moving map: a card floating in a clear ball, staying
  level as the aircraft pitches and banks. It reads like a real one: the figures run
  backwards (flying north, 33 is to the right of the line and 3 to the left),
  and it shows where the nose points, not the track over the ground
  (`src/compass.ts`).
- The radio's screen on the panel shows what the sim is reading from the bar,
  for example "40% BACK" or "HANDS OFF".
- Pull the bar in to speed up, push out to slow down; move it left to roll right.
- Right stick up/down: hand throttle. Right trigger: foot throttle.
- Left stick: nosewheel steering. Left trigger: brake.
- **B**: back to the runway the circuit shown is for (see Circuit guidance).
- **Y**: onto short final for that runway, to practise the landing (see Practising the landing).

### Steady in the headset

- **The flight moves on by exactly each frame's length** (`src/sim/pace.ts`).
  It used to go in fixed steps of 1/120 s, which is one step every frame at
  120 frames a second and two at 60, but a headset draws 72 or 90: one frame
  got one step and the next two, so the world went past 0.25 m in one frame
  and 0.50 m in the next. Flown for 40 seconds through a take-off, a climb
  and a turn, the aircraft ends within half a metre of the same place at 60,
  72, 90 and 120.
- **The cockpit leans half as much as the wing on its wheels and all of it
  in the air**, and now goes from one to the other over 0.4 s. It used to
  change in one frame at lift-off and touchdown.
- **The flight stops while the headset's own menu is up**, since the
  controllers then belong to the menu, and when you leave VR. It carries on
  when the menu closes or you go back in; out of the headset, **P** carries
  on too.
- **The headset's own recentre** (holding its menu button) puts you back in
  the seat, as A or X does; it used to leave you sitting off to one side.
- **Leaving VR** puts the page's view back in the seat looking ahead. It was
  left where the headset last was, with one eye's lens.
- **If the graphics are lost** (a headset does it when memory runs short)
  the page says so and loads again, once; a second time within a minute it
  stops and says to reload.
- **Coming back from the map page** loads the sim afresh, so a runway you
  moved is where you put it.
- **Clouds stay level.** Each puff is a card turned to face you; it is now
  turned to face where you are with its top edge level in the world. Before,
  every cloud tipped over as you tilted your head or banked, and the two eyes
  saw the cards turned differently.

### Screenshots

To show what is wrong with something, take a picture of it: hold **A** or
**X** down for a moment in the headset (the controllers buzz; let go sooner
and it recentres the view as before), or press **K** at the keyboard. "Screenshot 3
kept" shows on the page and across the moving map.

The picture is what you were looking at, drawn afresh from between your eyes
as one ordinary picture, 1600 by 1200 (`src/screenshot.ts`). It is kept in
`shots/` on the machine the sim is served from, named by the time and the
airfield, with a `.json` beside it saying where it was taken: where the
aircraft was, its height and heading, where your eyes were and which way they
looked, which ground was showing, and the read-out's line about tiles and
memory. So whoever looks at it can go and stand in the same place.

`shots/` is not in git: the pictures show Esri's photos or Google's tiles.
The dev server takes only a JPEG, of limited size, from this machine or the
home network, under a name of its own making, and no more than 400 of them
(`shotsApi` in `vite.config.ts`).

The headset draws for sharpness, so the instruments can be read from the seat.
If it struggles, add `?sharp=1&foveation=1` to the address to trade sharpness
for speed.

Add `?crew=2` to the address to fly two up at maximum weight (the default is one
person on board). Add `?q=high` for the full-detail scenery in the headset, or
`?q=low` on the computer to see what the headset gets. `?wind=250/5` sets the wind
(from 250° at 5 knots).

## Scenery packs

Each airfield is a "pack" baked ahead of time from open data. The sim offers
every pack that has been baked in the **Airfield** list at the top of the help
panel, and remembers the one you flew last.

### Adding an airfield

```bash
uv run tools/add_airfield.py darley-moor "Darley Moor" 52.9693 -1.74868
uv run tools/bake.py airfields/darley-moor.json
uv run tools/bake_objects.py airfields/darley-moor.json
```

1. `add_airfield.py` takes a short id, the name and a position anywhere on the
   airfield. It looks the runways up on OpenStreetMap and writes
   `airfields/<id>.json`. Those runways are marked as not checked: small strips
   are often mapped a little out, so look at them on the map page afterwards.
2. `bake.py` downloads the ground heights and photos and writes
   `public/scenery/<id>/`. Allow five to ten minutes; downloads are kept in
   `cache/`, so a second run is quick. It works out for itself which country's
   LIDAR covers the airfield. If the English service is not answering it stops
   instead of guessing; `--heights ea` (or `scot`, or `none`) tells it outright.
3. `bake_objects.py` adds trees and buildings, wherever England's or Scotland's
   LIDAR covers the airfield.

**For an airfield that is already in the repository, step 2 is all you need.**
The trees, buildings, wind turbines and aircraft on show that step 3 finds are
kept in `objects/<id>/`, in git, and `bake.py` puts them into your pack when it
builds it:

```bash
uv run tools/bake.py airfields/oxenhope.json
```

Every tree and building is kept as metres from the pack's centre. Adding or
moving a runway can shift that centre by half a kilometre; `bake.py` then
throws the pack's own trees and buildings away and says to run step 3 again.
(It used to keep them, and Sherburn's stood 512 m out, a hangar on the
runway.)

The photos cannot be passed on (they are Esri's), so the pack itself is not in
git and everyone bakes their own. The objects can be, with one thing left
out: in a pack each tree and roof is tinted from the photo, so the shared
copies carry no colours, and the tints are put back on your machine from the
photo you downloaded yourself. `objects/README.md` has the formats and the
terms the data is under (Open Government Licence for the LIDAR, Open Database
Licence for OpenStreetMap's part). Running step 3 yourself refreshes
`objects/<id>/` as well as your pack; `uv run tools/shared_objects.py
airfields/<id>.json` puts the shared objects into a pack you already have.

Wind turbines are looked for out to about 7 km, and each one's height is
measured from the LIDAR survey where it shows there (Oxenhope's Ovenden Moor
wind farm came out at about 70 m to the hub); one the survey does not show is
given the height the map has for it, or 25 m.

The survey misses a slender tower as often as it catches one. Where you know
a turbine's real size, give it in the airfield's file and it wins over the
survey and the map:

```json
"turbines": [{ "bng": [403946.5, 436563.8], "hubM": 31, "rotorM": 29, "source": "how you know" }]
```

The turbine found within 60 m of that point is put right; one that was not
found at all is added. `uv run tools/shared_objects.py --turbines
airfields/<id>.json` applies it to a pack you already have, without finding
everything else again. Oxenhope's turbine by the quarry to the north is set
this way, sized from the aerial photo and its shadow.

A pack is four nested squares centred on the airfield: 1 km across with a 2 m
grid, then 4 km, 16 km and 65 km, each four times coarser. Each has a height
grid and one photo. A pack is about 25 MB.

- **Ground heights in England:** Environment Agency LIDAR Composite DTM, 1 m,
  Open Government Licence v3.0.
- **Ground heights in Scotland:** Scottish Government LIDAR, 50 cm or 1 m, Open
  Government Licence v3.0, for the two inner squares wherever it has been
  flown. It does not cover the whole country.
- **Everywhere else, and under any gaps:** Copernicus GLO-30, a 30 m model of
  the whole world. It is coarse and it sees treetops and roofs rather than the
  ground, so slopes on a strip that relies on it are only approximate. The bake
  says what share of each square came from it.
- **Photos:** Esri World Imagery. Fine for trying things out privately, but the
  tiles are not licensed for redistribution: **replace this with a keyed
  imagery service before putting the sim anywhere public.** The pack folder and
  the download cache are kept out of git for the same reason.

### Smooth runways

The survey gives a height every metre or so, each a few centimetres out. Over
a field that is nothing; under the wheels at 45 mph it was a jolt ten times a
second on every runway, tarmac as much as grass, and here and there the
survey had caught something standing on a runway (East Fortune's 11/29 had a
30 cm step in it). So when a pack is loaded the ground under each runway is
redrawn before anything is built on it (`src/runwayGround.ts`): the survey's
own heights down the middle, with anything shorter than a few tens of metres
taken out and one even tilt across, eased back into the surveyed ground over
8 m at the edges and 15 m beyond each end. The runway's slope and any long
hump or dip stay: Crosland Moor still falls 27 m end to end, Oxenhope keeps
its 1.6 m hump. It is done at load, not in the bake, so it follows a runway
moved on the map page and needs no pack rebuilding. Rufforth East's jolts
went from 0.48 m/s to 0.02.

### Where the rings meet

Each ring's outer edge is eased into the heights of the next ring out, so the
ground is continuous where they meet. The sim does it again when a pack is
loaded (`src/rings.ts`), over a band three of the coarser ring's cells wide:
all of the difference at the edge, so there is no gap, and none of it at the
band's inner side. Only the outermost row used to be moved. At the headset's
quality, where each ring keeps every other point, the rings differ by more,
and all of it was in that one row: at Crosland Moor a step of 8.9 m in one
16 m cell, two kilometres out, which showed as a crease running round the
airfield. No one cell now takes more than 1.2 m of it. It matters most in Scotland, where the
4 km ring is LIDAR (bare ground) and the 16 km ring is the 30 m worldwide
model, which includes treetops and roofs: before this the two differed by up
to 12 m, which showed as a cliff 2 km from the airfield. The photo also gets
coarser there (4 m a pixel beyond 2 km, 1 m inside); that is by design, to
keep the headset's memory for the airfield itself.

`--heights-only` rebuilds a pack's heights and leaves its photos alone.

### Trees and buildings

```bash
uv run tools/bake_objects.py airfields/oxenhope.json
```

Run this after the main bake. It finds trees and buildings in the 4 km square
round the airfield and adds `trees.bin` and `buildings.json` to the pack. In
England it uses two more Environment Agency 1 m surveys, as below. Scotland has
a single surface survey that sees roofs and treetops alike, so there it tells
them apart by texture: a roof is smooth from one metre to the next, a tree is
not. That is a little less reliable than the English method.

- **Buildings** come from the "last return" surface survey, which sees roofs
  and walls but looks straight through bare trees. Each solid blob becomes a
  box, with a pitched roof where the heights show one, coloured from the
  aerial photo. Static caravans come out as small boxes.
- **Trees** come from the Vegetation Object Model, which gives the height of
  trees and bushes. Each high point becomes a tree of that height, tinted
  from the photo.

- **Outlines from OpenStreetMap**, where it has them, take the place of the
  LIDAR blobs: they are drawn by hand and are a better shape. Each one's
  height is the surface survey inside the outline less the surface just
  outside it. This also rescues big sheds and hangars in Scotland, where the
  ground survey has them left in as raised ground, so that by height above
  "ground" they were not there at all (East Fortune's museum hangars and the
  airfield's own were missing for that reason). The outlines are fetched once
  and kept in `cache/osm/<id>.json`; the public servers are often busy, and
  if none answers the bake carries on with LIDAR alone. So far only East
  Fortune has been rebuilt this way.
- **The runways are drawn by the sim**, over the photo, where the airfield's
  file says they are (`src/runwaySurface.ts`). The photo is a few tens of
  centimetres to the pixel, which is a smear from the height of a landing;
  the drawn runway is sharp at any distance. A hard runway is asphalt with
  white paint: edge lines, a broken middle line, bars across each threshold
  and its number at each end, all sized to the runway. They are the usual
  markings, not what is really painted there, which has not been checked. A
  grass runway keeps the photo's grass and is only made paler, with a mower's
  stripes. A beach is left alone. On Google's ground the runway lies on
  Google's surface, which is itself pressed flat under every runway (see
  Google's 3D tiles, below). A runway whose position has not been checked on the map page will be
  drawn a little off the one in the photo: move it there. `?runway=photo`
  leaves the runways as the photo has them.
- **A runway for emergency use only** (`"emergencyOnly": true` on the runway in
  the airfield's file, as on Darley Moor's 28/10) is drawn like any other but
  is left out of the circuit guidance and the starting places. A grass runway
  beside a hard one can be named with a G, as plates do: "01G/19G".
- **Taxiway signs** are the `signs` entry in `airfields/<id>.json`: where
  each stands, which way it faces, and what it says. A `location` sign is a
  taxiway or holding point's name in yellow on black ("C1"); a `report` sign
  is the black C on yellow that marks where to report on arrival. Carlisle
  has its four holding points (E, C1, D1, F) and its reporting point, from
  its SkyDemon plate and OpenStreetMap. They are drawn about twice life size
  so they can be read from a taxying aircraft in the headset
  (`src/objects.ts`).
- **Wind turbines and aircraft on show** also come from OpenStreetMap, into
  `features.json`, and `src/features.ts` draws them. A turbine's height is
  read from the surface survey where that covers it (25 m to the hub is
  assumed where it does not), and it turns to face the wind and spins with
  it. Blades a long way off are drawn up to four times wider than life, just
  enough to stay about a pixel of the headset wide, because a real turbine
  can be seen turning from much further away than a true-to-scale drawing of
  one can; close to, they are their true shape. An aircraft is built from its outline on the map: the outline as a slab
  for wings and tail, a body, a fin and three legs, a few hundred triangles.
  East Fortune has four turbines and, outside the National Museum of Flight,
  the Comet and the Vulcan (Concorde is indoors). Nothing else is drawn where
  one of these stands: the survey sees a turbine's tower as a tree and a
  parked aircraft as a shed with a tree for a fin.
- **Parked aircraft** stand beside a strip where its airfield file lists
  them (`parked`: where each stands on the National Grid, and the way its
  nose points in degrees from north). `tools/bake.py` puts the list into the
  pack and `src/parked.ts` draws them. A flexwing (`"kind": "flexwing"`) is
  the sim's own wing and trike drawn plainly, about 1,200 triangles, in one
  of eight colour schemes; a three-axis (`"kind": "threeAxis"`) is a plain
  high-wing microlight. Each has a dark patch on the ground under its wing,
  since the sim casts no shadows. They are scenery to see from the circuit
  and taxi past: nothing stops you going through one, and they are not on
  the map page. An airfield whose pack was baked before its file had the
  list, or before the list last changed, needs baking again.

  To make a line-up look like the aircraft that really stood there, give any
  of them a `look`. Colours are written `"#rrggbb"`, and anything left out
  comes from the colour scheme:

  | `look` | What it sets |
  | --- | --- |
  | `top` | the top of the sail (a three-axis: its wing and tail) |
  | `edge` | the sail's leading edge |
  | `under` | the underside of the sail |
  | `pod` | the pod and wheel spats (a three-axis: its body) |
  | `mast` | a faired mast in this colour; left out, the mast is a bare tube |
  | `fins` | small fins standing on the wing tips, in this colour |
  | `cover` | a cover over the trike, in this colour |
  | `tipDown` | `"left"` or `"right"`: parked with that wing tip on the ground |

  Carradale Bay has eight flexwings on the sand west of the strip, put
  where the aerial photo shows real ones standing, and a three-axis at the
  west end. Seven of the nine are coloured after two photos taken on the
  beach, one the day the aerial photo was taken and one the day before; they
  show the line-up arranged differently, so which aircraft stands in which
  place is a guess.

Add `--debug` to also write `cache/objects-<id>.jpg`: the photo with every
building and tree it found drawn on top. Add `?objects=0` to the sim's address
to fly without them.

To add an airfield, copy `airfields/oxenhope.json`, change the position, and
run both bakes. Then set the runways on the map page.

## The map page

With `npm run dev` running, open http://localhost:5173/map.html (add
`?airfield=<id>` for another pack). It has three tools; **Save** stores
everything from all three.

Changes can only be made in a browser on the computer the sim runs on, since
a save rewrites the airfield's file and its scenery pack there. Anywhere else,
the headset's browser above all, the page says "View only" and offers nothing
that changes the map: it can be moved, zoomed and read, and a tap on a runway
end shows that runway's figures. (It used to let you edit there and then
refuse the save.) The page asks the server whether it may save as it loads;
add `&view=1` to see the view-only page on the computer itself.

**Runways**

- **Add a runway** puts a new strip in the middle of the view. Pick a runway
  from the list, or by clicking one of its ends on the map, to edit it.
- Click the map to place each end of the chosen runway, or drag the ends.
- The panel shows its length, both directions, the ground height at each end
  and the gradient between them, all read from the LIDAR.
- Choose which runway end the sim starts from.

**Windsock**

- Click the map where the windsock stands; drag it to adjust. Set the pole
  height in the panel.
- In the sim it swings to the wind and fills out as the wind rises: limp in a
  calm, straight out at 15 knots. Set the wind with `?wind=250/8` on the sim's
  address.

**Walls & fences**

- Press **Wall**, **Fence** or **Hedge**, click along its line in the photo,
  then press **Finish** (or Enter). Backspace removes the last point.
- Pick one from the list to change its type or height, add more points, or
  remove it. Drag any point to move it.
- They follow the ground in the sim. They are for looking at: you can still
  taxi or fly through them.

Saving updates the pack and `airfields/<id>.json`, so a re-bake keeps it.
Reload the sim to pick up the change.

In the sim every runway is outlined in white on the ground (**O** hides the
outlines), and the number keys start you from each runway end in turn: 1 and 2
are the first runway's two ends, 3 and 4 the second's.

## The aircraft

`src/sim/aircraft.ts` holds the QuikR's figures. The engine is described by rpm,
as the pilot reads it: 1,800 at idle, 5,800 flat out. One figure comes from the
real aircraft: one up, it flies level and hands-off at 75 mph with 3,300 rpm,
and the thrust curve is fitted so the sim does exactly that at 1,500 ft. A
few hundred rpm more or less gives a gentle climb or descent at the same
speed. Two up, the same trim flies faster (about 83 mph) and needs more rpm.

Full-throttle thrust and drag are fitted to a SkyDemon track of a real flight:

- **Take-off, bumpy-field style.** Bar fully forward from the start, so it
  unsticks at minimum speed: about 5 seconds after first moving one up, about
  6 with a passenger. Then the bar is eased back to build speed just above the
  ground, reaching nearly 60 mph by 9 seconds, before climbing away. The checks
  fly this on the real slope of runway 11, which drops nearly 3% over its
  first 20 m.
- **Climb** of 1,100 to 1,250 ft/min at about 64 mph at full throttle.
- **Descent** with the throttle closed and the bar let go: 72 mph, a few mph
  under the 75 mph trim, coming down at about 600 ft/min. That is what its
  pilot sees, and the GPS track agrees: its one real descent was 4% slower
  through the air than level flight. 650 ft/min, the most he has seen, comes
  at about 75 mph. A little slower it comes down more gently (about 490 ft/min
  at 60 mph, the best glide, about 11:1). Slower than that the wing drags
  hard and it comes down faster again: about 520 ft/min at 52 mph, 690 at 42,
  and over 1,000 in the mush with the bar on the front strut. Those slow-end
  figures are fitted to the flare feeling right, not measured.
- **Brake:** stops it from 70 mph in about 5 seconds on dry grass.
- **The bar and speed.** Pushing out, equal movements of the bar give equal
  changes of speed. With the throttle closed: neutral is 72 mph, a quarter
  out about 62, half out 52, three-quarters 42, and fully out about 36, in the
  mush just past the stall. Easing the bar a third of the way out slows the
  descent from 600 ft/min to almost nothing for a few seconds, without turning
  it into a climb; the speed is under 65 mph in about 5 seconds, and it then
  carries on down at about 480 ft/min. A hard shove still balloons, as it
  would.
- **The flare.** The landing it is fitted to: throttle closed, round out,
  then the bar slowly forward as the speed goes, to touch as slowly as it will
  fly with the bar on the front strut. Held off like that it floats for three
  or four seconds from 58 mph and touches at about 38 mph. Three things make
  that work. The wing drags hard when slow with the throttle closed (above),
  so the speed goes in seconds. The wing follows the bar in half a second.
  And a push counts for less the further out the bar already is: the real bar
  pushes back harder the faster you are going for where it is, so nobody
  gets it to the strut at 55 mph, but hands in a headset feel nothing and
  can. Pushed to the strut over six seconds with no correcting it settles on
  gently at about 39 mph; over three seconds it balloons 6 ft and arrives heavily (it used
  to go up 27 ft and break the undercarriage). Steady flight is unchanged by
  this, so the speeds for each bar position above still hold. The slow-speed
  drag fades out as the engine drives, because on full throttle the real
  aircraft gathers speed too quickly after take-off to have it; that is a
  fit to two things seen, not something measured.
- **Pulling in** adds a little speed and a lot of descent. The wing is draggy
  with the bar in past trim, as a flexwing's is. With the throttle closed,
  10 cm back is about 75 mph and 660 ft/min; the bar on the chest is about
  85 mph and 1,230 ft/min, about 1 in 6. That is what gets it down onto East
  Fortune's runway 11 from a final turn at 200 ft: 200 ft to the flare takes
  about 250 m in a calm. On full throttle the bar on the chest gives about
  95 mph, holding level. The pull is also progressive, to stand in for the bar
  getting heavy, which the headset cannot give.

### Crosswind

A wind across the runway now does what it does to a flexwing
(`test/crosswind.test.ts` has the figures):

- **On the take-off roll it gets under the into-wind wing and lifts it.** Hold
  that wing down with the bar (wind from the left: bar to the right, which
  rolls left). Hands off, 5 kt across tilts the wing about 4°, 10 kt about 9°,
  and at 15 kt the tip goes on the ground, which ends the flight. Held down
  with half the bar's travel, 15 kt across is manageable. Too much bar the
  other way in a light wind digs the other tip in. A tip on the ground only
  ends the run with about 34 mph or more of air over the wing: at a taxi it
  rests there, because in a headset the bar is easily left to one side while
  the hands are on the sticks. The map says which it was, the wind getting
  under the wing or the wing being held over.
- **The nose swings into wind** as the wing takes the weight off the wheels:
  about 7° by lift-off in 8 kt across if it is not steered straight.
- **At lift-off the nose weathercocks** into wind over the next second, and
  the path over the ground carries straight on down the runway: 18° of crab in
  10 kt across.
- **In the air** it drifts with the wind, as it always did, so tracking the
  runway on final means pointing into wind.
- **At touchdown** it arrives crabbed. The tyres take hold and the trike
  swings round to the way it is going, as a flexwing does, and runs on down
  the runway. The sideways slide as the wheels touch is the crosswind; the
  landing grade notes it, and over about 19 kt of it rolls the aircraft over.
- **On the roll-out** the wind is under the wing again: keep it down.

On its wheels the cockpit leans by half the wing's tilt, as a cue, and the
read-out on the page says how much wind is across and warns when the wing is
coming up. 15 kt is taken as the QuikR's crosswind limit, from memory of the
handbook. There is still no gusting, no turbulence and no wind gradient.

The wind's lift on the wing grows with the air over it only up to about 38 mph,
the speed the wheels leave the ground at, while the bar's hold on the wing goes
on growing. So the roll-out after a landing behaves like the take-off roll in
the same wind. With the bar left alone and no brake, 5 kt across from a 61 mph
touchdown tilts the wing about 8°, and 8 kt from 55 mph about 13°; 10 kt from
50 mph has the tip down in four seconds, or tilts it 9° if you brake; and
15 kt held down with half the bar is 11°. (The lift was fitted to the take-off
roll and left growing with the square of the speed: arriving at 60 mph, 5 kt
across had the tip on the ground in two and a half seconds.)

### Landings are graded

As the wheels meet the ground the sim says how it went, on the page and on the
moving map (`src/sim/landing.ts`). The grade goes mostly by the rate of
descent at that moment, against what a microlight's undercarriage is built to
take, about 415 ft/min:

| Grade | Rate of descent at touchdown |
|---|---|
| Gentle | under 120 ft/min |
| Good | 120 to 235 |
| Firm | 235 to 330 |
| Heavy | 330 to 415 |
| Damaging | 415 to 590: more than it is built for |
| Crash | over 590: the undercarriage gives way |

It also gives the airspeed and ground speed, where on the runway you came down
(how far in, how far off the middle, how much is left), and remarks on a
touchdown that was fast, banked, bounced, short, long, downwind or off the
runway.

- **Which runway.** Where runways cross or lie side by side it is the one you
  were travelling along, by your path over the ground and not where the nose
  pointed. (The first in the airfield's list used to win: touching down just
  into Oxenhope's 07 was reported as "159 m into runway 11".)
- **Short.** Coming down up to 150 m before a runway you were heading for is
  given as so many metres short of it, and that remark comes first. It used
  to be "not on a runway" from 15 m out.
- **Downwind.** Faster over the ground than through the air by 3 kt or more
  is remarked on, with the figure.
- **The roll-out.** Once stopped, the report comes up again with how far it
  took to stop and how much runway was left. Leave the end or the side of the
  runway still doing 10 mph or more and it says so in red, with the speed.
  The hedge is still not solid.

A bounce or a wing well down marks the grade down. A bounce means the wheels
coming a foot or more back off the ground: touching down at flying speed they
skim an inch or two for a moment, and that is not counted (it used to be, so
even a well held-off landing was "bounced once" and a fast one "heavy"). Drift sideways is only marked
down from about 8 kt of wind across, since a flexwing lands pointing the way
it flies and the pilot cannot fly the drift off.

**Ground effect** is in: close to the ground the wing drags less for the lift
it makes and lifts a little more. A flexwing's wing sits high above its
wheels, so it gets less of it than a low-wing aeroplane: about 14% off the
drag due to lift with the wheels on the ground, 5% at 5 ft, nothing by 15 ft.
It is enough to feel as a little float in the flare.

### Runway surfaces

Each runway is hard, short grass (mown to 1 or 2 cm), long grass (2 to 7 cm)
or sand (the firm, damp sand of a beach at low tide), set on the map page. `src/sim/surface.ts` turns that into how freely the
wheels roll and how well the brake grips; off the runway it is long grass.
`?wet=1` makes everything wet. The HUD says what the wheels are on.

| | Take-off roll, one up | Stop from 50 mph, braking |
|---|---|---|
| Hard, dry | 40 m | 37 m |
| Short grass, dry | 41 m | 41 m |
| Long grass, dry | 42 m | 40 m |
| Hard, wet | 40 m | 49 m |
| Short grass, wet | 41 m | 73 m |
| Long grass, wet | 42 m | 69 m |
| Firm sand | 37 m | 44 m |

The sand figures are a guess: a little heavier to roll on than mown grass and
nearly as good to brake on. `?wet=1` makes it soft, wet sand, which drags and
gives.

The figures are judgement, set against the 5-second stop above and the surface
factors taught on the BMAA Strip Skills course (kept in `reference/`, out of
git): grass adds 20 to 25% to the take-off distance and wet grass 35% to the
landing distance. Those are planning factors for aircraft in general. The wet
grass stop here is about 75% longer on the ground, which is close to 35% on
the whole landing from 50 ft. Grass costs the QuikR much less than 20% on
take-off, because one up it has a great deal of thrust for its weight.

On full throttle it behaves as the real one does. Let go of a pushed-out bar
and the nose eases down as the speed builds to 75 mph, climbing all the while;
it does not dive. Pull the bar right back and it runs to about 95 mph, holding
level. At cruise rpm, the bar right back gives about 90 mph and a steep
descent. Under power the trike sits nose-up, because the engine pushes the
trike forward under the wing; with the throttle closed it hangs nose-down.

Hands-off, it settles by itself after a nudge, because the trike hanging
under the wing acts as a pendulum. Still first guesses, waiting for real
numbers: the stall, and the rpm below which the prop gives no push (2,200
here). Full throttle is 5,800 rpm, for take-off only; the rpm read-out turns
amber above 5,400, the most the engine should hold for longer.

### Reading a real flight

```bash
uv run tools/track_report.py tracks/2026-11-21-oxenhope.gpx
```

Give it a GPX track, such as a SkyDemon flight log, and it prints the wind it
estimates, the best climbs and steepest descents with the airspeed at the
time, how the speed built up on take-off, and a timeline. A GPS track only knows speed over the
ground, so airspeeds come from removing the estimated wind and are good to a
few mph. Tracks live in `tracks/`, which is kept out of git.

### What the aircraft looks like

`src/trike.ts` builds the QuikR from measurements, not from a model file: the
strutted wing with no kingpost, the control frame and base bar, the two wing
struts, front strut and mast, the pod with its screen, seats, wheels in spats,
the engine and a turning propeller. It is about 13,000 triangles, a small
fraction of what the scenery uses.

The wing, control frame and wing struts are one rigid piece that swings about
the hang point, as on the real aircraft: pull the bar in and the whole wing
noses down; move the bar left and the wing banks right. The nose wheel turns
with the steering and the hand throttle lever moves with the rpm.

The sail and pod colours are a guess (white with a blue leading edge and tips,
blue pod); the dimensions are from published figures and proportion, not from
measuring a real one.

### The shadow

`src/shadow.ts` lays the aircraft's shadow on the ground: a dark shape of the
wing and trike seen from above, where the sun would throw it, turned with the
aircraft and tilted to the slope. With the sun where the sim has it (about 40°
up, in the south-west), the shadow is 1.2 m to the north-east for every metre
of height, and slides in under the wheels as they touch: the best cue there
is for the last few feet. It fades with height and is gone by about 1,000 ft.
It falls on the ground only, not on trees or buildings, and nothing else
casts one. `?shadow=0` leaves it off.

### The moving map

`src/tablet.ts` puts a tablet on the dash, to the right of the front strut and
above the dials. It shows the airfield's own aerial photos turned so the way
you are heading is up, with:

- the runways and their numbers, and a dashed ring at a round distance;
- a white line for where the nose points and a green one for where you are
  actually going over the ground, so drift in a crosswind shows;
- a blue trail of where you have been, and a magenta line back to the airfield;
- ground speed, altitude, track, and the distance and bearing home;
- a band under the heading saying which guidance is drawn in the sky: a
  circuit, an overhead join, or "GUIDANCE OFF". Once you are on the line it
  names the leg you are flying on a bright tab; on the way in to an overhead
  join it gives the distance to the overhead.

The map is three layers, so that it glides instead of flickering:

- **The ground** (photos, runways, the guidance line, the trail) is drawn
  north-up on a sheet bigger than the screen, from small copies of the photos
  made when the tablet is built (1 m a pixel for the airfield's own square,
  coarser beyond). The graphics chip slides and turns that sheet under the
  screen every frame. The sheet is redrawn only when the aircraft nears its
  edge or the zoom changes, and always on the same pixel grid, so the photo
  looks the same after a redraw as before. New trail is added to the sheet
  as it stands, every few seconds, without touching the photo.
- **Lettering that belongs to the ground** (runway numbers, the line home,
  the newest bit of trail) is redrawn ten times a second, and between redraws
  is carried along with the ground under it.
- **Everything fixed to the screen** (the strips of figures, the aircraft
  symbol, the range ring, notices) is redrawn ten times a second.

What went wrong before, measured by comparing one frame with the next: the
photo redrawn turned to the heading four times a second made its detail
flicker; redrawing the whole sheet every four seconds to add trail made the
map pop each time; and ground lettering stepping ten times a second jittered
against a map that glides.

`[` and `]` show more or less ground (1.5 km to 48 km across); in the headset
push the left stick back or forward. `?map=0` leaves the tablet off. It is not
an aviation chart: there is no airspace on it.

### Circuits

`src/circuit.ts` works out each runway's circuit: along the runway and straight
ahead, a turn across, back parallel to the runway, a turn in, and down the
approach. `src/circuitMarkers.ts` draws it in the sky as a line with a gate to
fly through every 250 m and the name of each leg: green where it climbs, white
where it is level, amber where it comes down. The names are upright boards that
turn to face the aircraft, not your eyes, so they hold still when you look
around in the headset. The moving map shows the same
circuit as a dashed line.

- The line is not drawn along the ground. It used to run down the middle of
  the runway at head height: unseen from inside it, and a pale wall across
  half the view from a start a metre or two to one side (Sherburn).
- It starts on the circuit for the runway you start from. **C** steps through
  each runway direction and then to none; in the headset, press the left stick
  in. The choice of on or off is remembered. Each change is named across the
  moving map for a few seconds, since two runways can share one piece of sky
  (05 right-hand and 23 left-hand at Glassonby are the same box flown opposite
  ways).
- To take off from another runway, step the guidance to it and press **R** (in
  the headset, **B** or **Y**): "back to the runway" means the runway the
  guidance is for, so there is no taxying across a big airfield to take off
  into wind. After a crash you go back to that runway too, and the map says
  in red what went wrong (on the ground that is usually the wing being let
  over until its tip touches, at more than a fast taxi). With guidance off it
  is wherever you last started.
- Each runway's circuit height, and whether it is left- or right-hand for each
  direction, are set on the map page, which also draws both circuits.
- Where nothing has been set, the sim assumes left-hand at 1,000 ft above the
  airfield and says so wherever the circuit is named: "ASSUMED" on the
  downwind sign in the sky and in the band on the moving map.
- Circuit and joining heights are above the airfield's elevation, which the
  sim takes as the highest point of its runways from its own survey, and each
  line comes down to the ground at the start of its own runway (see The
  altimeter). They used to be measured from the average of the runway's two
  ends, which on a sloping runway put the end of the final metres above or
  below the threshold.
- The size follows the height: the downwind leg is 1.2 m out for every foot of
  height, and the circuit reaches 1 m beyond each end of the runway for every
  foot. The climb is drawn at about 950 ft/min and the descent at about
  650 ft/min, both at 65 mph. It is a plain rectangle with rounded corners: it
  does not yet bend round villages or follow a published noise-abatement route.

### The altimeter

The **Altimeter** list on the page, or **Q**, sets it to QFE or QNH, and the
choice is remembered (`?alt=qnh` sets it too). There is no control for it in
the headset: choose before going in.

- **QFE** (the default) reads nought on the airfield, so on the downwind leg
  it reads what the sign says. **QNH** reads height above the sea.
- The setting is in the altimeter's little window with its name under it. The
  sim's air is a standard day, so QNH is 1013 and QFE is whatever that makes
  the pressure at the airfield: 974 at Oxenhope.
- The moving map's figure follows the dial: "HEIGHT (QFE)" or "ALTITUDE
  (QNH)". The airfield's elevation is beside its name at the top of the map,
  and the band that names the guidance gives each height both ways, as a
  plate does: "CIRCUIT 29 LEFT-HAND · 1,000 ft QFE · 2,080 ft QNH". (It used
  to end "QNH 2,080", which reads as a pressure setting that cannot exist.)
- The elevation is the sim's own, the highest point of the runways in its
  survey. It is within a few feet of the published figure at most airfields
  and 13 ft over at St Michaels (29 ft against 16). It is not a published
  figure: take that from the airfield's plate.

The altimeter used to read above the sea only, with 1013 painted in its
window, while every sign gave heights above the runway and the elevation was
shown nowhere: at Oxenhope, a sign saying 1,000 ft against a dial at 2,080.

### What has not been checked

At the start, and again on going into the headset, the moving map lists what
about this airfield is a guess: runway positions that came from OpenStreetMap
and have not been checked, circuits that are only the assumed left-hand at
1,000 ft, an overhead join that is only the textbook one, and a radio
frequency that is only SafetyCom because nothing is recorded. The same shows
where each is used: "ASSUMED" on the downwind sign and in the map's band,
"TEXTBOOK, NOT PUBLISHED" on the overhead join's sign, and "(assumed)" after
the station's name on the plaque. Before this the page said some of it for a
few seconds, and in the headset a guessed circuit looked exactly as sure as a
published one.

### An airfield's own circuits

Some airfields publish circuits that are not plain rectangles, drawn to keep
clear of houses. Those go in the airfield's file as `patterns`, one for each
landing direction: the runway number, left- or right-hand, the height, and the
corners of the circuit over the ground in the order flown (`cornersBng`, in
National Grid metres). `tools/bake.py` copies them into the pack, and the sim
and the map page then use them in place of the rectangle. A pattern can also
say `finalTurnMinFt` (the circuit stays up until the turn onto final is done,
and lands further down the runway if the final is too short to lose the
height) and `overheadJoin: false` (the textbook overhead join is not offered).

East Fortune's four flexwing circuits are set this way, from Pooley's circuit
diagram: 25 and 29 left-hand, 07 and 11 right-hand, all south of the runways,
at 500 ft, with the turn onto final for 11 not below 200 ft. The join is
overhead at 1,500 ft, then down on the dead side to the north. That last rule
leaves only about 180 m of final, so the sim's line touches down half-way
along the runway and is still about 1 in 6, steeper than the aircraft glides.
There is no drawing tool for patterns yet: the corners are typed in.

Four more are set from their operators' own diagrams, each one fitted to the
map and its corners read off:

- **St Michaels**: six circuits at 500 ft, all east of the field (35, 31 and
  03 right-hand; 17, 13 and 21 left-hand), with the overhead join at 1,500 ft
  and the descent kept within about 450 m on the dead side, to the west.
- **Sherburn-in-Elmet**: the club's noise-abatement circuits at 1,000 ft (01,
  06 and 10 right-hand; 19, 24 and 28 left-hand), which bend round the five
  villages the AIP says not to fly over, and the overhead join at 2,000 ft.
- **Fife**: both circuits to the south (06 right-hand, 24 left-hand), flown
  as the airport draws them, with the leg of 290 degrees over the golf course
  before lining up on 24. The airport does not publish a circuit height:
  1,000 ft is unconfirmed.
- **Balado**: a circuit for each of the three grass runways, all to the south
  and east (07, 03 and 11 right-hand; 25, 21 and 29 left-hand), the 07/25 one
  following the motorway to keep west of Kinross. The airfield's page gives no
  circuit height either: 1,000 ft is the sim's usual figure.

Each file says where its figures came from (`proceduresSource`,
`patternsSource`) and how far to trust them. `test/airfields.test.ts` checks
every airfield's own circuits: that each goes round the way it says, leaves
and arrives lined up with its runway, and reaches its height.

### Places not to fly over

`avoidAreas` in an airfield's file lists the places it asks pilots to keep
clear of: villages, farms, a row of houses. Each has a name, one or more
points (`pointsBng`, National Grid metres) and a `radiusM`: one point makes a
circle, several make a band that wide along the line through them.

```json
"avoidAreas": [{ "name": "South Milford", "pointsBng": [[449580, 431570]], "radiusM": 700 }]
```

They show as red patches on the moving map and on the map page (which names
them), so you can see where the circuit runs between them. They are not
drawn in the sky or on the ground, and nothing happens if you fly over one.
The plain-words version, with anything that is not a place on the map (a
parachute zone, a neighbouring airfield's airspace), is the `avoid` line in
the same file. St Michaels' nine and five of Balado's come from the
operators' own diagrams; Sherburn's, Fife's and Balado's towns are named by
the airfield and placed, roughly, from OpenStreetMap.

### An airfield's own joining height

`overheadJoinFt` in an airfield's file sets the height an overhead join
arrives at, where the airfield gives one; otherwise it is 1,000 ft above the
circuit. Troutbeck has it: overhead at 1,500 ft for an 800 ft circuit, with
04 and 36 right-hand and 22 and 18 left-hand, from the Flexwing Adventurers'
briefing sheet.

### A dead side with something in the way

`deadsideMaxM` in an airfield's file limits how far out from the runway the
descent from the overhead may go. The height is then lost going round an oval
between that limit and the runway, turning the same way as the circuit, as
many times as it takes. East Fortune has it: the join is overhead at 1,500 ft
and the dead side is the strip between runway 11/29 and the railway, about
750 m to the north, so the descent is kept within 600 m and goes once round.

### The overhead join

**J** (in the headset, press the right stick in) changes the guidance for the
chosen runway direction between its circuit and the standard overhead join
into it. The join is drawn the same way, in three parts:

- **Overhead**, in violet: a circle over the airfield 1,000 ft above circuit
  height, turning the same way as the circuit, with a large sign above it
  ("OVERHEAD JOIN · RUNWAY 29 LEFT-HAND") that can be read from a few miles
  out. The circle passes over the start of the runway heading for the dead
  side, so wherever you arrive from you can pick it up and follow it round.
- **Descend deadside**, in amber: from over the start of the runway, out on
  the side away from the circuit, round and back, coming down to circuit
  height at about 570 ft/min. For a 1,000 ft descent it goes about 1.4 km out.
- **Crosswind join**, in white: level at circuit height across the far
  (upwind) end of the runway and on to the downwind leg. Downwind, base and
  final are then the same as the circuit's.

The choice is remembered. Like the circuits, it is the textbook pattern for a
left-hand circuit at 1,000 ft unless the runway has been told otherwise, and
it takes no account of a field's own joining rules: some airfields do not
allow overhead joins at all.

### Practising the landing

Two aids for the last few feet, which are harder to judge in a headset than in
the aircraft.

- **Start on short final.** **F** (in the headset, **Y**) puts you 300 m
  before the runway the guidance is for, about 120 ft up, at 60 mph with the
  throttle closed and the nose set off for any crosswind: half a minute to
  the wheels, so the landing can be flown twenty times in the time one
  circuit takes. Hold the bar a little out to keep it at 60; hands-off it
  speeds up and comes down short. After a crash from one of these you go back
  onto final, not to the runway.
  - The height is worked from the ground 90 m into the runway, where the
    approach is aimed, and raised if the ground on the way in stands in the
    line (the map says by how much). It used to go by the average of the
    runway's two ends: at Crosland Moor, which falls 27 m end to end, that
    started the approach to 07 at 78 ft, not 120, and it came down short.
  - Where the airfield's own circuit has a final shorter than 300 m, you start
    where its final turn ends, at its height. East Fortune's 11 is about 120 m
    out at 170 ft, about 1 in 6, which is steeper than the aircraft glides:
    the map says "bar in". A straight-in from 300 m would be over the place
    that circuit is drawn to avoid (`finalStart` in `src/circuit.ts`).
- **Height ticks.** Below 30 ft on the way down a tick sounds, faster and
  higher the nearer the wheels are to the ground: one a second at 30 ft,
  three a second at 10 ft, ten a second from 3 ft down, like a parking
  sensor. A real flexwing has nothing of the kind; it is there so that the
  round-out can be flown looking at the far end of the runway. Taking off is
  silent. The tick box on the page (or `?ticks=0`) turns it off
  (`src/heightCue.ts`). The moving map's ALTITUDE figure also becomes the
  wheels' height, to the foot, below 50 ft.

- **White markers down the runway edges.** Low white boxes, a metre long,
  every 20 m down both edges of every runway, like the tent markers many
  grass strips have. They are all the same size and the same distance apart,
  so how big they look and how fast they go by say how high you are and how
  fast you are coming down. On Google's ground they are stood on its surface,
  as the fences are. `?markers=0` leaves them out.
- **Grass under the wheels.** The ground is a photo at a few tens of
  centimetres to the pixel, so from a few feet up it is a blur with nothing
  for the eye to fix on. Out to about 45 m from the aircraft it now has a
  grain of grass-sized light and dark flecks laid over it, which only lighten
  and darken what is there. It fades out with distance and height and is gone
  by 200 ft. `?detail=0` leaves it off (`src/groundDetail.ts`).
- **The sun follows the runway in use.** The aircraft's shadow is the best
  height cue there is, but with the sun fixed in the south-west it was out of
  sight on most runways. The sun is now put behind and to the right of the
  approach to the runway the guidance is for, 18° up, so the shadow lies on
  the ground ahead and to the left all the way down final, growing as you
  come down and sliding in under the nose over the last few feet. Changing
  the guidance to another runway moves the sun. `?sun=fixed` puts it back.
  (The trees and buildings keep their own shading, lit from the south-west.)
- **Help with the hold-off.** In the real aircraft the bar gets heavy as it
  is pushed out at speed and you feel the aircraft start to rise, so a
  balloon is caught as it begins. A headset gives neither. So within a few
  feet of the ground with the throttle closed, lift to spare still stops the
  descent but mostly does not turn into a climb: the aircraft floats level
  and loses its speed there. It is at full strength below 1 m, has faded out
  by 6 m (20 ft), and any power above a slow idle turns it off, so a
  go-around climbs away. The tick box on the page (or `?flarehelp=0`) turns
  it off, which is the wing as it really behaves.

What the help does, from level at 2 ft and 58 mph with the bar pushed to the
strut at a steady rate (`test/flight.test.ts`):

| Bar to the strut over | Without the help | With it |
|---|---|---|
| 6 seconds | no balloon, down at 43 ft/min | the same |
| 4.5 seconds | up 4 ft, down at 384 ft/min (heavy) | no balloon, 223 ft/min (good) |
| 3 seconds | up 6 ft, down at 512 ft/min (damaging) | no balloon, 244 ft/min (firm) |

It does not help with rounding out too high: flare at 20 ft and it still runs
out of speed up there and drops.

### Low cloud

**Cloud** on the page puts patches of thin, hazy cloud at circuit height:
none, few, scattered or broken (`?cloud=scattered` in the address does the
same, and the choice is remembered). A microlight may not fly through cloud,
so this is for seeing what it is like to arrive at an airfield or fly its
circuit with scraps of cloud at the height you want to be: the airfield comes
and goes behind them, and the published circuit may not be flyable.

- The layer is centred on the circuit height of the runway the guidance is
  for, and runs from about 200 ft below it to 200 ft above.
- The clouds drift with the wind, at the wind's speed.
- Each cloud is a few hundred metres across. From outside it is a veil that
  thickens towards its middle; fly into one and the view whites out to less
  than a hundred metres, the sky and the guidance in it go too, and it clears
  as you come out.
- They fill a square 6 km across that follows the aircraft, so there is
  always cloud about but none far off, and the same setting always gives the
  same sky (`src/clouds.ts`).

Not modelled: cloud does nothing to the aircraft (no turbulence, no rain),
and nothing stops you flying into it.

### Weights on board

The page has three boxes under the callsign: the aircraft's empty weight, the
pilot (dressed to fly) and the petrol in litres. They default to the owner's
own figures, 235 kg, 90 kg and 30 litres, which come to 347 kg, and are
remembered. `?empty=235&pilot=90&fuel=30` in the address sets them too. The
total is shown beside them, in amber if it is over the 409 kg maximum.

The weight it flies at is the sum (petrol at 0.72 kg a litre), and it changes
as soon as a box does. A heavier load takes longer to leave the ground, climbs
less, and flies, stalls and lands faster; hands-off it trims faster too, as a
flexwing does. For example, bar fully out in a calm it is off in 3.7 s at
307 kg, 4.6 s at 347 kg and 5.7 s at 392 kg (`test/load.test.ts`). The fuel
gauge shows the petrol against a 65 litre tank (a figure to be checked).
`?crew=2` still flies at maximum weight.

Not modelled: fuel is not burnt, so the weight does not change in flight, and
where the weight sits (pilot, passenger, fuel) makes no difference to the trim.

The model's figures were fitted to the owner's flights, which were flown at
his weight, so 347 kg is the weight they are right at (`src/sim/aircraft.ts`
has the history).

### Radio calls

The call for each leg is prompted in two places.

- **In the sky**, each leg's sign has one small line under the leg's name with
  the key words of the call made there: "downwind, runway 29, to land", "base
  leg", "final, runway 29, to land". The station and the callsign are left
  out to keep it short. It is always there, so you can look across the
  circuit and see what is coming. The climb-out sign has no call: the one
  before take-off is made on the ground, and the plaque shows it there.
  Nothing is given for the turn crosswind after take-off, because nothing is
  said there.
- **On a plaque on the panel**, to the right of the radio, the call that is
  due is written out in full as it is said, callsign and all, under the name
  of the station being called and the aircraft's callsign. On the ground
  before take-off it is the departure call; in the air each leg's call comes
  up as the leg begins; after landing, once slowed down, "runway vacated"; and
  on the way in to an overhead join the first call comes up on coming within
  3 nm of the overhead. A leg counts as begun only when you are near its line
  and going roughly the way it goes (`LegTracker` in `src/circuit.ts`), and
  after a take-off the final does not count until another leg has been flown.
  Before that, taking off with the overhead join showing brought up "final,
  to land" at lift-off and "crosswind join" on the climb-out, since those
  pieces of the line were the nearest. A call stays on the plaque until the next one is due,
  and its heading is on a bright tab for the first 12 seconds
  (`src/radioPrompt.ts`). The radio beside it is tuned to the airfield's
  frequency.

(The full calls were first put on the signs in the sky, where they made the
signs big enough to get in the way of flying, and then at the foot of the
moving map, where they covered the map.)

The wording follows the UK Radiotelephony Manual (CAP 413) for the two kinds
of airfield a microlight mostly uses (`src/radio.ts`, `test/radio.test.ts`):

- **An air/ground station** ("East Fortune Radio"): the first call has the
  station's name and the full callsign; after that each call starts with the
  short callsign ("G-CD, downwind, runway 29, to land").
- **Nobody on the ground** ("Troutbeck Traffic"): every call is a broadcast to
  other aircraft and starts with the place and the full callsign.

A right-hand circuit is said ("downwind right-hand"); a left-hand one is not.
An airfield's station and frequency are the `radio` entry in
`airfields/<id>.json`, taken from its own published details. An airfield with
none recorded is taken as "<name> Traffic" on SafetyCom, 135.480. The radio on
the panel is tuned to the same frequency. The calls
are a prompt for practising, not the airfield's briefing: check the frequency
before going.

The callsign is typed into the **Callsign** box on the page, top right, and is
remembered for next time; it also goes on the placard on the instrument panel.
Until one is typed it is G-ABCD, the made-up callsign the manual uses in its
examples. `?callsign=G-MZZZ` in the address sets it too, and `?calls=0` leaves
the calls off.

### The instrument panel

`src/dashboard.ts` lays the panel out from a photo of the real one: the blue
panel with its stem, airspeed, vertical speed and altimeter along the top,
fuel and oil pressure at the sides, then coolant temperature, exhaust
temperature, the trim indicator, the Rotax rev counter and oil temperature,
with the switches, transponder head and handheld radio below.

- **Live:** airspeed (mph), vertical speed, altimeter (on QFE or QNH, see The altimeter) and rpm.
- **Plausible, not measured:** oil pressure and the temperatures follow how
  hard the engine is working. Fuel sits at three-quarters.
- **Not live:** the trim indicator and the switches.
- The radio's screen also shows what the sim is reading from the bar, since
  the headset shows that nowhere else.

## Tests

```bash
npm test
```

Checks the flight model's numbers: level flight at 3,300 rpm, settling hands-off,
the bar-forward take-off, climb, what the bar does on full throttle, glide, stall,
turning, and how a sloping runway changes the take-off and landing roll.
It also checks the airfield files: each airfield's own circuits, its places not
to fly over, and how its radio frequency is written.
And the smoothing of the ground under a runway, and the rule for hiding the
sim's buildings where Google's 3D ground has them already.
And that no building found for an airfield stands on one of its runways, and
what the dev server will take as a screenshot.
And the wind on the landing roll, which runway a landing was on, where a
practice approach starts, and which leg of the guidance is being flown.
And that every frame moves the flight on evenly at 60, 72, 90 and 120 a
second, that the view does not ride over roofs, and how the rings are joined.

## Layout

- `src/sim/` flight model, `src/sim/surface.ts` for what the wheels are on, and `src/sim/landing.ts` for grading landings. No graphics, so it can later run as its own program on the computer.
- `src/scenery.ts` loads a pack and answers "how high is the ground here?"
- `src/controls.ts` keyboard and VR controllers to bar, throttle, steering, brake.
- `src/bar.ts` hand positions to bar input, for the headset.
- `src/trike.ts` the aircraft you see from the seat: wing, control frame, pod, wheels, engine. `src/trikeParts.ts` has the shapes it is built from.
- `src/dashboard.ts` the instrument panel; `src/compass.ts` the compass on the front strut; `src/tablet.ts` the moving map on the dash; `src/shadow.ts` the aircraft's shadow.
- `src/circuit.ts` each runway's circuit and overhead join; `src/circuitMarkers.ts` draws them in the sky.
- `src/googleGround.ts` Google's 3D tiles as the ground you see (see below).
- `src/googleMatch.ts` whether Google has modelled the buildings of a square, so the sim's are hidden there.
- `src/screenshot.ts` takes a screenshot; `src/shots.ts` what goes with one and what the dev server will take.
- `src/vrGate.ts` when the Enter VR button may be pressed; `src/enterVr.ts` the button itself.
- `src/sim/pace.ts` how far the flight is moved on each frame; `src/ride.ts` how the view rides on Google's ground; `src/rings.ts` how the rings of ground are joined; `src/credit.ts` Google's credit.
- `src/runwayGround.ts` makes the ground under each runway smooth when a pack is loaded.
- `src/objects.ts` windsocks, walls, fences and hedges.
- `src/landscape.ts` trees and buildings; `src/features.ts` wind turbines and aircraft on show; `src/parked.ts` flexwings parked beside a strip.
- `src/main.ts` ties it together.
- `map.html`, `src/map.ts` the map page; `vite.config.ts` holds the small save endpoint it uses.
- `test/` flight model checks.
- `tools/add_airfield.py` starts a new airfield from OpenStreetMap; `tools/bake.py` builds its scenery pack; `tools/bake_objects.py` adds trees and buildings.
- `tools/google_3d_check.py` says whether Google has real 3D at a place (see below).
- `tools/ground_survey.js` checks an airfield on Google's ground from the browser's console (see below).

## Google's 3D tiles

Google publishes photographed 3D models of towns and cities ("Photorealistic 3D
Tiles"). The **Ground** list at the top of the panel, or **G**, changes what
you see between the sim's own scenery and Google's, streamed as you fly. The
choice is remembered (`?ground=google` or `?ground=own` also sets it). There
is no control for it inside the headset: choose it on the page before going
into VR.

- Only the look changes. The wheels, the altimeter and "above ground" still
  use the sim's own LIDAR heights. The sim's own ground stays on show until
  Google's has arrived.
- The sim's own trees and buildings stay, except where Google's ground
  already has them standing up from it. Each 512 m square of buildings is
  judged by its houses: at up to 24 of them, is Google's surface higher at
  the house than it is a few metres off on either side? Near to, on tiles
  under 400 m across, a quarter of them standing proud means Google has
  modelled the place, and the square is hidden with the trees of the same
  square. Far off, Google's tiles smooth half the houses away, so what has
  been settled near to says how to read the distant squares. Every square
  is checked, however far away, the nearest first; it takes about half a
  minute after Google's ground has loaded, and goes on being checked as
  finer tiles arrive. So open country and small airfields, where Google has
  only a flat photo, keep the sim's buildings and trees, and towns do not
  get two of everything. Wind turbines and aircraft on show always stay.
  On coarse tiles it takes two houses standing proud to hide a square: one
  in five was enough, and hid farms round Oxenhope that Google has only a
  photo of. A look is five soundings, at the house and on four sides of
  it, and a side that comes from a tile of another width is left out with
  the side opposite, since a finer tile lies a metre or more off the
  coarser one beside it and the step read as a house. (The whole look used
  to be thrown away, and where tiles of several widths meet in a patchwork
  a square was never judged at all.) The squares an airfield
  stands in (a runway within 400 m of the middle) are judged on fine tiles
  or not at all, so its hangars are not hidden on coarse tiles at the start
  of a flight, and they are judged before any other, so that is settled in
  the first seconds. (Google's 3D cover begins about a kilometre north of
  Oxenhope: the pack has both kinds of ground in it.)
  The trees of a square and its buildings are judged apart, each by its
  own, and the whole square is hidden if either shows Google has modelled
  it. (The trees used to go by the buildings. At Darley Moor, which Google
  has modelled, a square's few buildings said "photo" on thin evidence, so
  its trees stood doubled inside Google's own, and the sim's boxes showed
  where Google has silage bales.)
  A square with fewer than five buildings (the two or three hangars that
  are all an airfield in open country has) is not judged by its own
  readings, where one odd one would hide the lot: it goes by what the
  squares round about have turned out to be, and stays until that is known.
  "Round about" is within 1.6 km. It used to be the whole pack, 16 km
  across, so where the edge of what Google has flown runs through a pack the
  town on one side could hide the hangars in open country on the other.
  (`src/googleMatch.ts` has the rule and the measurements behind it: at
  Crosland Moor, on the edge of Huddersfield, three-quarters of the
  buildings Google had modelled used to show as boxes inside Google's own,
  because squares were judged by "most of five" against the sim's ground
  and only within 1.5 km. Comparing with the sim's ground also misfires on
  a hillside, where Google's coarse ground is metres off the survey.)
- Google's ground is placed by the airfield's latitude and longitude, turned
  to National Grid north, scaled to the grid, and then raised or lowered
  until it meets the sim's ground on the runways. Every piece of Google's
  ground that lies on a runway says how far it would need raising, and the
  finest tiles in view decide: coarse ones give a rough first fit, a coarser
  set never overrules a finer one, and once the tiles Google shows close to
  (under 60 m across) have agreed twice it is locked and never moved again.
  It used to be matched at one point, the middle of the first runway, and
  locked on any tile under 120 m. At Rufforth East the 90 m tiles lie up to
  2.5 m above the 45 m ones, so everything near the aircraft was left 2.4 m
  low, with a step across the runway where the sharp tiles met the blurred.
  Before that it followed whichever tile was showing, and the whole ground
  heaved up and down.
- Under every runway Google's ground is pressed flat onto the sim's own
  smoothed runway (`press` in `src/googleGround.ts`): fully on the runway and
  for a few metres either side and beyond each end, easing back to Google's
  own heights over the next 12 m. It is done to each tile as it arrives, to
  the corners of its triangles, so it holds for sharp tiles and blurred ones
  alike and the runway has no step where they meet. Only heights move: an
  aircraft that stood on the runway when Google photographed it is still
  painted there, flat. Nothing is stored; a tile is as Google sent it when
  next fetched. (Left alone, Google's runway had lumps where gliders stood
  and spikes where a single point of the drawn runway found no tile to stand
  on.)
  (A pack's `centreLatLon` is the position of its `airfield` point, not of
  its centre; treating it as the centre put Google's ground 270 m out at
  Troutbeck.)
- Google's ground is laid flat. It comes as a piece of the globe, which
  curves away from the airfield: 2 m lower than a flat map has it at 5 km,
  18 m at 15 km, 50 m at 25 km. The sim's world is a flat map (the National
  Grid, with heights above the sea), and the wheels and the altimeter go by
  it. So on a flight from Oxenhope to Leeds, 25 km off, the ground you saw
  was 50 m (164 ft) below the ground the aircraft met, and it crashed in
  mid-air above the rooftops. Now every point of Google's ground is drawn
  raised by what the curve has dropped it (`flat` and `flatten` in
  `src/googleGround.ts`). The soundings add the same, the tile library is
  shown each view lowered to match so it chooses the right tiles, and the
  ball three.js culls each piece by is moved with it. Over Leeds the two
  grounds now agree to within 4 m, which is the difference between the
  two surveys. Nothing changes at the airfield.
- A tall thing on the horizon to the east of Oxenhope is Leeds: its tallest
  buildings, 16 miles off, which Google's far tiles show as one or two
  spikes about 120 m high standing out of the haze. Close to they are
  ordinary tower blocks among many.
- A sounding of Google's ground tries every tile being shown when the tile
  library's own answer is missing or comes from a wide tile (`sound` in
  `src/googleGround.ts`). The library goes down its tree of tiles box by
  box, and Google's boxes do not always hold what is in them: at Oxenhope
  a strip 30 m wide runs north to south across both runways where a
  sounding met nothing, or met a tile 12 km wide that was 9 m out. The
  corners of the mown runway in that strip were stood on that, and showed
  as pale pyramids ten metres high. For a while nothing was stood on a
  tile wider than 800 m, and waited on the sim's own ground for a finer
  one. But a coarse tile is what is drawn, and from the downwind leg the
  windsock stood 13 m above a coarse airfield; so now everything stands on
  whatever is drawn, however coarse.
- On and near the ground the view rides on Google's surface. On a runway
  that is now the sim's own height. Off it, Google's ground still differs
  from the sim's by a metre or so here and there, which would bury the wheels
  or leave your eyes at grass level. So the view is raised or lowered by the
  difference under the aircraft, eased in over the last 200 ft of a descent.
  Only the view moves; the wheels, the altimeter and the world do not.
  A sounding straight down lands on whatever is there, and taking every one
  as ground carried the view up and over each roof and treetop on a low
  approach. So a sounding counts as ground only if it follows on from the
  last one that did, allowing for how far the aircraft has moved
  (`src/ride.ts`): the difference between the two grounds changes by a metre
  in a few hundred, a roof by several metres in a few.
- Tiles are chosen for each eye of the headset separately, and kept loaded
  for about 100° either side of where you are looking, out to 8 km and at
  half the detail, so that turning your head does not show them arriving.
  They still sharpen as you get closer.
- The tile library fetches tiles on the page's animation frames, and a page
  gets none while a headset session is running. So `GoogleGround.update`
  tells the library of the session (`Scheduler.setXRSession`) and it uses the
  headset's frames. Without that nothing arrived after "Enter VR": the
  ground stayed as coarse as it was when you pressed it, with steps where
  coarse tiles met fine ones. The sign of it is the read-out stuck at a few
  per cent loaded with the memory figure not moving.
- The Enter VR button waits for the ground (`src/vrGate.ts`). On Google's
  ground it reads "LOADING GROUND 63%" and cannot be pressed until the tiles
  for the view from the runway have all arrived and the ground has been
  matched to the runway's height; then it reads "ENTER VR". If the loading
  never settles it opens anyway after 45 seconds, since tiles go on loading
  once you are in. On the sim's own scenery it opens as soon as the sim has
  started. Getting out of VR is never held back. The button is the sim's own
  (`src/enterVr.ts`). three.js's also offered the session to the headset
  browser's own VR control as soon as the page loaded, which let you in
  round the wait.
- A tile that fails to load is asked for again: after 5 seconds, then at
  longer intervals up to a minute. The tile library never asks twice, so a
  moment without Wi-Fi left a patch of ground coarse for the rest of the
  flight with nothing said. The read-out and the moving map say how many are
  being tried again. Failing to get started at all is tried three times
  before going back to the sim's own scenery, and that no longer overwrites
  the ground you chose: next time it tries Google's again.
- Finding the height of Google's ground at a point is work, and a headset
  has a frame to draw every 11 to 14 ms. Standing fences and markers on it
  was two soundings a frame for the whole flight; it is now thirty a second,
  and a place read from a fine tile is left for five minutes. A look at a
  tree or a building is five soundings, which were made in one frame; they
  are now made one a frame, and a fifth as often once everything near is
  well known.
- In a headset new tiles simply appear; on the page they dissolve in
  (`?dissolve=1` or `0` forces either). The dissolve is a speckle that lets
  what is behind show through, and in the headset it shimmered and let the
  sky's haze show through the far ground.
- Google's name and the copyright line it sends stay on show in the headset
  on the moving map: the name by itself in letters that can be read from the
  seat, the line under it (`src/credit.ts`). It was one line 13 pixels high.
  With the map off (`?map=0`) it is on a small plate where the map would be;
  it used to be nowhere. It is the name in plain lettering, not Google's logo.
  Beside the name is the tile memory in use, for example "219/600 MB", since
  that is the only read-out you can see in the headset.
- A headset has little memory to spare, and running out crashes its browser.
  So there, with Google's ground chosen, the sim's own photos are loaded at
  half size (they are only wanted for the moving map) and let go once
  Google's ground has taken over; going back to the sim's own ground reloads
  the page. Changing airfield hands the graphics memory back first.
- The tiles may take 500 MB in a headset and 1,200 MB on the page
  (`?tilesmb=` changes it). The library's own 400 MB filled within half a
  minute, and once it is full nothing new sharpens: wherever you fly next
  stays blurred, with coarse ground that is metres out in height. If it does
  fill, the read-out says "MEMORY FULL" and so does the credit line on the
  moving map.
- Everything the sim adds stands on Google's ground as it is drawn now,
  and is stood on it again whenever a tile takes another's place under it
  (`takeChanges` in `src/googleGround.ts`, then `groundChanged` in
  `src/landscape.ts`, `src/objects.ts` and `src/features.ts`). Google's
  ground is not one surface: a coarse tile lies metres off the fine one it
  stands in for (5 m at Oxenhope's windsock, 21 m at Carlisle), and with a
  headset's tile memory full the coarse ones come back. Windsocks, fences,
  runway markers, turbines and aircraft on show used to keep the height of
  the finest tile they had ever been read from, and one read from a fine
  tile was left for five minutes: the windsock at Oxenhope hung 5 m in the
  air over coarse ground that had come back under it.
- But only where the spot itself is in view (`standsOn` in
  `src/googleMatch.ts`). Out of view, a thing is only ever moved onto finer
  ground than it stands on, never back onto coarser. Google keeps its fine
  ground for where you are looking, and what it draws out of view comes and
  goes. Behind you a sounding meets a stand-in kilometres wide and metres
  out (at Carradale, one 5.9 km across and 16 m low where the piece in view
  is 740 m across). To either side of the view the ground is a level or two
  coarser, and which pieces those are changes with the smallest movement of
  the head: a tile that just reaches into view has to be drawn fine, and
  then its neighbours out of view are drawn as fine themselves, where a
  moment before one coarse piece stood for them all. A head in a headset is
  never still. With the headset's settings and the view held as still as a
  head can be, 18 pieces a second came and went that way, and things out of
  view went up and down with them. A square of trees is half a kilometre
  wide and was moved as one, so the trees of it that were in view went up
  and down too: one square 1.2 m, fourteen times in 20 seconds. Now, in the
  same 20 seconds, nothing moves once it has settled. (This was taken at
  first for the flashing round the outlines of trees in the headset. It was
  not: see the next but one.)
- In view, a finer piece is taken to at once, and a coarser one only when
  it has been in view for a second and a half. As the view comes round to
  ground seen before, the coarse piece that stood for it is drawn for a few
  frames until the fine one is brought back, and everything there went down
  a metre and up again at the edge of the picture. Each piece of Google's
  ground has a number, and a piece that comes back into view moves nothing
  that already stands on it.
- These were found by running the page with the headset's settings
  (`?q=low&tilesmb=500&dissolve=0`, and the tile library's error target set
  to 24). With the page's own settings the tiles dissolve in and out, far
  fewer of them change, and none of it shows.
- A change reaches thousands of things at once, and each is sounded in its
  turn, a few a frame, windsocks and signs first. So each one sounded
  passes what it found on to the neighbours still waiting within 120 m, and
  the first soundings are spread across the airfield rather than taken from
  the nearest outwards. One never yet stood is put as high as its neighbour
  (`carriedOver` in `src/googleMatch.ts`). One that has been, and that stood
  on the same piece of ground as the neighbour, is moved by as much as the
  neighbour moved, and only for a step of 10 m or more (`carriedBy`), which
  is a whole tile lying far off the one it replaces. Neighbours are not as
  high as each other, least of all among trees, and do not move by as much
  as each other either: at Carradale one building of a farm went down 4.9 m
  for a finer tile and the next one up 4.9 m, and those between were sent
  down and up after them, in view, before their own soundings came.
  Rounding a fast circuit at Carlisle on the Mac, the worst fence post in
  view was 1.6 m out a second after turning final; without this the last of
  them hung 21 m up for ten seconds.
- A windsock's pole is 8 cm thick, thinner than a headset can draw beyond
  60 m, and a sock with no pole looks as if it hangs in the air. The pole
  is drawn wider with distance, up to six times (`Windsock.update` in
  `src/objects.ts`).
- Wind turbines stand by the ground 8 m to either side of them, not at
  their middle, where Google may have a mast of its own.
- The buildings and trees that stay are stood on Google's ground as it is
  drawn now, each building by itself (`keepLevel` in `src/landscape.ts`).
  Google's ground is not one surface: a coarse tile lies metres off the
  fine one it stands in for (15 m, measured west of Oxenhope), and with a
  headset's tile memory full the coarse ones come back as you fly on. A
  square used to be moved as one piece, by the finest tiles ever seen
  there, and kept: its buildings hung in the air once the fine ground had
  gone. Now when a tile takes another's place everything standing on it is
  sounded again at once, a few each frame; and a slow round of ten a second
  (twenty on the page) catches the rest. A building is stood by the ground
  6 m out from its long wall, not at its middle: in a town Google has half
  modelled, the middle is Google's own roof. Tried on the Mac
  with the tile memory squeezed to 350 MB at forty frames a second: flying
  out from Oxenhope, of 364 buildings within a kilometre ten stood more
  than 1.5 m high and one as far low, the worst 2.2 m out; before, half of
  them were out by up to 15 m.
- Trees are too many to sound the ground under each, so each 512 m square
  of them is sounded at the points of a 64 m grid, and every tree stands on
  the ground as it runs between the four points round it (`TREE_GRID` in
  `src/googleMatch.ts`, `standTrees` in `src/landscape.ts`). A square used
  to be raised as one piece, by the middle of five soundings, and trees hung
  in the air. Google's ground is off the sim's own by a different amount at
  every point: over woodland it is the tops of the real trees, in a clearing
  it is the ground, and on a hillside a coarse piece cuts the corners. Round
  Carradale the amount differed by 15 m across a typical square. Measured
  there on the Mac, at 3,800 trees within 2.6 km: 28% hung more than 2 m in
  the air and 14% more than 5 m, and 38% were sunk more than 2 m. On the
  grid, 1.3% are more than 2 m up, the worst 5.5 m, and 13% are sunk more
  than 2 m: a tree is put a little lower where the four soundings round it
  disagree (`TREE_DOUBT`), since one a metre short is not noticed and one
  in the air is. There are about 2,900 grid points round Carradale where
  there were 600 soundings before; they are sounded nearest first, at least
  one a frame, so on a headset the far squares take a minute to settle and
  until then go by the middle of what has been sounded, as before.
- In the headset the outlines of the sim's trees and buildings flashed, ten
  times a second, and so did the far ground. A picture that is redrawn has
  to be sent to the graphics chip again, and three.js sends it when the
  first thing wearing it is drawn, part-way through the frame. The Quest
  smooths edges by keeping four samples of every dot until the frame is
  finished, and sending a picture mid-frame makes it finish early: the
  samples of everything drawn so far are thrown away, and whatever is drawn
  afterwards no longer fits round those edges. The moving map redraws its
  lettering ten times a second, and its turn to be drawn came after the
  sim's trees and buildings and before Google's ground: for that one frame
  every tree and building had a rim of bright dots against the ground
  behind it. A recording from the headset shows it: one frame in three
  (recorded at 30 a second) has ten times the bright single dots of its
  neighbours, 9.3 times a second, all of them on the land and none on the
  sea or the sky. Now every picture a frame needs is sent before the frame
  is begun (`src/earlyTextures.ts`): the map's, the instruments', and each
  piece of Google's ground as it first shows. On the Mac, flying a circle,
  1,252 pictures were sent in 20 seconds and none of them inside a frame,
  where the map's two had been, 20 times a second. The Mac does not draw
  the way the Quest does and never showed the flashing: that it is gone,
  from the outlines and from the far ground, was seen in the headset.
- Where Google's ground has a wind turbine's mast in it, the sim's turbine
  is moved onto it and made as tall (`findMast` in `src/googleMatch.ts`).
  The map has the turbine a few metres from where Google's stands (3.8 m at
  the quarry north of Oxenhope), which showed as two masts side by side,
  one with blades. The ground is sounded on a 2 m grid 16 m each way round
  each turbine within a mile, once it stands on a tile under 100 m across.
- Fences, walls, hedges and windsocks placed on the map page are stood on
  Google's ground too, each metre or so of fence by itself, a few places a
  frame. (They were left on the sim's own heights at first, and floated up to
  3 m in the air at East Fortune where Google's ground is lower.)
- When Google refuses tiles for a while (error 429, too many requests in a
  minute, which four pages loading at once will do), they are asked for
  again a few seconds later. The tile library's own call for that stops with
  an error at the first tile it has not opened, every time, so the sim marks
  the failed tiles itself (`askAgain` in `src/googleGround.ts`).
- Google's world is a globe and the sim's is flat, so away from the airfield
  Google's ground falls away below where the wheels would touch: about 2 m at
  5 km, 8 m at 10 km and 30 m at 20 km. Fine for flying over; do not trust it
  for landing out.
- It needs a key in `.env.local` (`VITE_GOOGLE_TILES_KEY`, kept out of git),
  restricted in the Google Cloud console to the Map Tiles service only.
  Without one the choice is greyed out. Each time Google's ground is switched
  on, or the page reloads with it on, counts as one session; the first 1,000
  a month are free.
- Google's terms do not allow the tiles to be stored, so they are only ever
  streamed, never baked into a scenery pack, and Google's name and the
  copyright line it sends stay on show at the foot of the page and on the
  moving map.
- The key is sent to the browser, so anyone who can open the page can read
  it. That is fine on your own network; it would need locking to a web
  address before the sim is hosted anywhere public.
- `src/googleGround.ts` does this with the `3d-tiles-renderer` library; the
  decoder it needs is in `public/draco/`.

Coverage is patchy, so check a new airfield before counting on it:

```bash
python3 tools/google_3d_check.py "Oxenhope airfield" 53.8128 -1.932 300
```

The last figure is the ground's height above sea level in metres. Checked on
26 November 2026: Oxenhope airfield is bare ground with a photo on it (so the
LIDAR scenery here is better), while Haworth, Keighley and Leeds have real 3D.

### The airfields, one by one

Each of the 25 airfields was checked on Google's ground on 9 and 10 December
2026 with `tools/ground_survey.js` (below). Google adds to what it has flown,
so this is how things stood then, not a promise.

"Photo only" means Google has bare ground with a photo on it at the airfield,
so the sim's own buildings and trees stay. "3D" means Google has modelled the
place, so the sim's are hidden square by square (a square is 512 m; the
airfield squares are the ones with a runway within 400 m of the middle).
Nobody chose which: the sim judges it as the tiles arrive, by the rule above,
and this table is what it decided.

| Airfield | Google has | The sim's own buildings and trees | Notes |
| --- | --- | --- | --- |
| Balado | photo only | kept | Turbine 2 km off: Google has no mast, so it stays put |
| Balgone | photo only | kept | |
| Brook Farm (Pilling) | 3D: the farm and hangars | hidden in three airfield squares, kept in one | Google's own hangars seen in a screenshot. Turbine 3.5 km off: no mast in Google |
| Bute | photo only | kept | |
| Carlisle | photo only | kept | Coarse ground is over 20 m off the fine here: the hardest test of things following the ground |
| Carradale Bay | photo only | kept | Hilly: three buildings in view were a few metres out for about 3 s after turning final |
| Crosland Moor | 3D | hidden in all four airfield squares | On the edge of Huddersfield |
| Darley Moor | 3D: houses and trees | hidden in every airfield square | |
| East Fortune | photo only | kept | Turbine 400 m off: no mast in Google |
| East Fortune East | photo only | kept | |
| Fife (Glenrothes) | 3D | hidden in three airfield squares, kept in one | Google's 3D seen in a screenshot. Turbines 2.5 km off: no mast in Google |
| Gigha | photo only | kept | |
| Glassonby | photo only | kept | Slow to load: the first run ended with tiles still arriving, the second was clean |
| Glenforsa | photo only | kept | |
| Hoghton (Higher Barn Farm) | 3D: a town | hidden in all three airfield squares | Looked at by eye. Slow to load; tiles were still loading at the end of the run |
| Kingsmuir | photo only | kept | |
| Lempitlaw | photo only | kept | |
| Nairn's Mains | photo only | kept | |
| Oxenhope | photo only at the airfield; 3D from about 1 km north | kept at the airfield | Both nearby turbines are moved a few metres onto Google's own masts |
| Perth (Scone) | photo only | none: the sim has no buildings or trees here | Found with `tools/google_3d_check.py`, there being nothing for the sim to judge by |
| Pilling Sands / Knott End Sands | 3D | hidden in two airfield squares | Looked at by eye |
| Rufforth East | 3D | hidden in two airfield squares, kept in one | Looked at by eye |
| Sherburn-in-Elmet | photo only | kept | |
| St Michaels | photo only | kept | |
| Troutbeck | photo only | kept | |

At every one, each windsock stood on the ground as drawn at every step of the
run, and ten seconds after turning final nothing in view was off the ground,
except at Hoghton where tiles were still loading. "Looked at by
eye" means the sim's buildings were also switched back on over Google's and
the two compared in screenshots. All of it was on a Mac, at the pace of the
survey and not of a flight, and none of it in a headset.

### Checking an airfield yourself

With the dev server running and Google's ground available, open the airfield
as the headset would see it:

```
http://localhost:5173/?airfield=fife&ground=google&q=low&tilesmb=500
```

Then, in the browser's console:

```js
await import('/tools/ground_survey.js')
```

Two to three minutes later, `__report()` says what it found in words:
which airfield squares had their buildings hidden, and at each step how many
buildings, posts and windsocks were off the drawn ground and how many of
those were in view. `__brief()` gives the same as one terse line a step, for
comparing one run with another; the top of the script says how to read it.

It stops the flight, lets the ground settle, then moves the aircraft round a
circuit of the first runway in 80 m hops, about six times as fast as flying
it, and looks on the downwind leg and 1, 3 and 10 seconds after turning
final. Then it visits up to two wind turbines within 3.5 km. A reload puts
everything back. Run no more than two tabs at once: with four loading
together Google refuses tiles for a while and the survey says "not matched".
It counts as one session against the key each time, like any other load.

## Not done yet

- The flight model is a simple one: a point with a bank angle. The two-body weight-shift model is next.
- Trees and buildings are plain shapes: lumpy crowns and boxes. Walls, fences and hedges exist only where drawn by hand on the map page.
- Nothing stops you taxiing or flying through a wall, tree or building.
- A slope across the runway is not felt, only the slope along it.
- The aircraft has no pilot's body, casts no shadow, and its colours are a guess.
- Real bar and pedals, SkyDemon output, radio practice, multiplayer.

## Licence

The code is under the MIT licence: see `LICENSE`.

Not covered by it, and not in this repository:

- **Scenery.** The aerial photos, terrain and building data are fetched and
  baked on your own machine by `tools/bake.py` and stay there. Each source has
  its own terms (Esri World Imagery, the Environment Agency and Scottish
  Government LIDAR, Copernicus, OpenStreetMap); the sim shows their credits.
  Do not republish baked packs.
- **Google's 3D tiles** need your own key and are used under Google's terms.
- `public/draco/` is the Draco mesh decoder from three.js, under the Apache
  2.0 licence.

This is a practice aid for getting to know an airfield. It is not a source of
aeronautical information: check the airfield's own briefing, plates and
frequencies before flying.
