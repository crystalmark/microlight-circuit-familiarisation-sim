# To do

## Requested

- [x] **Circuit indicators in the sky** (optional, can be switched off): a line, gates and leg names for the chosen runway direction; C or the left stick steps through them. Built 26 Nov 2026; not yet seen in the headset.
  - Still to do: the real circuit for each airfield. Only East Fortune East is set (24 left-hand / 06 right-hand at 1,000 ft, from the owner's SkyDemon chart); the rest assume left-hand at 1,000 ft. Set each on the map page.
  - Still to do: circuits that are not plain rectangles, drawn by hand on the map page, for fields like East Fortune whose circuits bend to avoid houses. The owner's chart showed those and the red areas to avoid; it was pasted into the chat, not saved here, so ask for it again.
- [x] **Overhead join, deadside descent and circuit join markers**, with the moving map saying which guidance is on and which leg you are flying. J or the right stick changes between circuit and overhead join. Built 27 Nov 2026; not yet seen in the headset.
  - Still to do: it is the textbook pattern for every airfield. Some fields do not allow overhead joins, or have their own; there is nowhere to say so yet.
- [x] **Google 3D tiles** as the ground you see, chosen from the Ground list or with G. Built 27 Nov 2026; seen on the Mac at Oxenhope only, not in the headset.
  - Fixed 27 Nov 2026 after the owner flew it in the Quest, neither yet seen there: tiles appearing late on the right (they were chosen for the left eye only), and the ground sitting a couple of hundred metres out at Troutbeck (placed by the pack centre, not the airfield).
  - Fixed 27 Nov 2026: with Google ground on there were no buildings or trees at all (the sim's were hidden everywhere, and Google has none of its own at places like East Fortune). They now stay except where Google has its own.
  - 27 Nov 2026, from the Quest: ground blurred from the East Fortune museum eastwards and the aircraft there buried to their fins. Google does have fine tiles there; the tile memory limit (400 MB) was full, so nothing new sharpened. Limit raised and things now stand on Google's ground. Not yet confirmed in the headset: if it still blurs, look for "TILE MEMORY FULL" on the moving map, and try `?tilesmb=1200`.
  - 27 Nov 2026, from the Quest: far scenery "a vibrating fog bank" from about 1 km out, fine on the Mac. Fixed, confirmed by the owner in the headset the same day. Changed for the headset: tiles no longer dissolve in (the speckle shimmers and shows the haze through), less is loaded to the sides, 600 MB allowed, the height match no longer waits for loading to finish, and the map shows the memory in use. Which of those did it is not known; the dissolve is the likeliest.
  - 27 Nov 2026: the Quest's browser crashed twice loading Gigha (once going into VR, once on take-off), then worked. Most likely out of memory. In a headset the sim's own photos are now loaded at half size when Google's ground is chosen and let go once it has taken over, the tiles get 500 MB, and the graphics memory is handed back before changing airfield. Not confirmed: if it crashes again, note when.
  - Still to do: a way to switch it from inside the headset; Google's ground falls away from the sim's flat ground with distance (8 m at 10 km); the sim's own windsocks and walls sit on the sim's heights, not Google's; check frame rate in the Quest.
- [ ] **Automatic walk-through flight of each overhead join and circuit:** the sim flies the drawn overhead join and the circuit for each runway direction by itself, so the pattern can be watched from the seat before flying it by hand. Asked for 9 Dec 2026.
- [ ] **Replay GPX files in the sim** and compare them with the overhead joins and circuit patterns: fly a recorded track back (watching from the seat), and show where it ran against the drawn guidance.
- [ ] **Sensitive areas:** highlight the places not to be flown over (in the sky, on the ground and on the moving map), and warn when one is being overflown low. East Fortune has one marked on the owner's aerial photo (west of the white posts at the road by the 11 threshold; reference/east-fortune-circuit-aerial.webp) and the hatched villages on Pooley's diagram.
- [ ] **Trim control:** the QuikR's trimmer sets the hands-off speed anywhere from 65 to 85 mph (the owner, 27 Nov 2026: 65 for fun, more in the circuit or going places). The sim is fixed at 75. Add a trim control, and make the panel's trim indicator show it. Asked for again 9 Dec 2026 as an adjustable hands-off trim speed.
- [ ] **Engine and wind noises:** the engine's note following the rpm, and the wind in the wires rising with airspeed. Asked for 9 Dec 2026.
- [x] **East Fortune, 27 Nov 2026:** flexwing circuits from Pooley's diagram at 500 ft (25/29 left, 07/11 right, all to the south); buildings from OpenStreetMap outlines, including the museum hangars; the wind turbine by the airfield and three others; the museum's Comet and Vulcan; and the cliff 2 km out gone. Not yet seen in the headset.
  - Still to do: how joining is done at East Fortune (the textbook overhead join is switched off there, as its dead side is over the village); where flexwings touch down on 11 given the 200 ft final turn; a drawing tool for circuit patterns on the map page; the BAC 1-11 and the other aircraft outside the museum, which OpenStreetMap does not have; OpenStreetMap buildings and turbines for the other airfields (rerun `tools/bake_objects.py` for each).
- [ ] **New airfields, 27 Nov 2026:** Glenforsa, Bute, Rufforth East, Pilling Sands and Carradale Bay (a beach used twice a year; position and photos from the Flexwing Adventurers' briefing sheet). OpenStreetMap was not answering, so the runways are placed from OurAirports and the aerial photos and need checking on the map page; no building outlines, turbines or the like from OpenStreetMap yet (rerun `tools/bake_objects.py` when it answers).
  - Pilling Sands was moved on 27 Nov 2026 to the fly-in landing area on the owner's plate (Knott End Sands, N53 56.01 W002 59.31), 3.5 km from where I had first put it by SkyDemon's marker at Fluke Hall. It has two unmarked 500 m sand strips (09/27, 18/36), 700 ft circuits with the plate's directions and a 1,200 ft overhead join. Its avoid areas (Knott End, Fleetwood, Cockerham drop zone) are written in the airfield file but not yet drawn.
  - Beaches: the landing strip is wherever the firm sand is at low tide. There is no tide in the sim; the sea is whatever the aerial photo shows.
- [ ] **Switch airfield in flight:** when the aircraft gets nearer another of the sim's airfields than the one it started from, swap to that airfield's ground, photos, trees and buildings, runways, circuits and joins, without stopping the flight. Things to settle: how near counts (nearest airfield, with a margin so it does not flip back and forth half-way); doing the swap in the air without a visible jump (the two packs' coarse outer ground overlaps, so swap out there); letting the old airfield's scenery go first, for the headset's memory; and the moving map's "home" following it. This is the main part of the next item.
- [ ] **Fly from one airfield to another:** St Michaels to Pilling Sands (Knott End Sands) and back, 16 km each way. At present each flight has only its starting airfield: you can fly to where the other one is, but it is on the coarsest ground and photo, with no runway, circuits, trees, buildings or landing grade there, and the map knows only the airfield you left. Needs: the destination's detailed scenery, runways and circuits loaded as you approach (and the departure's let go, for the headset's memory); a route on the moving map with distance, bearing and time to the destination; and the map's "home" switching to wherever you are going.
- [ ] **Clouds.**
- [ ] **Challenges:** navigation between airfields, and weather diversions.
- [ ] **Exit route indicators** (optional), in the sky and on the runway: show the departure routes that avoid sensitive areas and obstacles.
- [ ] **Other aircraft in the circuit, with radio calls:** traffic flying the circuit and making the calls you would hear, so you can practise fitting in and listening out.
- [x] **Moving map on an iPad mounted on the dash:** a tablet drawn inside the sim showing the aerial photo heading-up, runways, trail, line home and figures. Built 26 Nov 2026; not yet seen in the headset. Ideas for later: airspace and a proper chart (needs a licensed source), circuits and avoid areas once those exist, other traffic.
- [ ] **Moving map, outline view:** a drawn map (roads, towns, water, woods, airfields) as an alternative to the satellite photos.
- [x] **Moving map, circuit patterns:** the chosen circuit is drawn on the map as a dashed line with arrows. Built 26 Nov 2026.
- [ ] **Bonus areas to fly:** scenery for places worth a flight of their own, such as the Yorkshire Three Peaks, with landmarks like Ribblehead Viaduct modelled.
- [ ] **Bar back on the ground:** pulling the bar back while on the wheels should (1) slow the take-off and (2) help the braking. At present the bar changes the wing's lift on the ground, so it delays lifting off, but the brake is the same strength wherever the bar is.
- [x] **Braking on grass and on hard runways:** each runway now has a surface (hard, short grass, long grass), set on the map page, with `?wet=1` for wet. Built 26 Nov 2026 from the BMAA Strip Skills deck. Still to do: a way to choose wet or dry without editing the address; soft ground; grass length for the airfields other than Oxenhope and Darley Moor, which are assumed short.
- [ ] **Turbulence from ground features:** rough air downwind of trees, buildings, walls and hills, and rotor and curl-over on the approach. At present the air is perfectly smooth.
- [x] **Crosswind**, built 27 Nov 2026: the wind lifts the into-wind wing on the roll (hold it down), the nose swings into wind, it weathercocks at lift-off while the track carries on, and it lands crabbed and straightens with a side load. Not yet flown in the headset. Still to do: check the QuikR's crosswind limit (15 kt assumed); show the wing itself tilting on the ground (the cockpit leans instead); gusts.
- [ ] **Wind gradient:** the wind easing off close to the ground, so airspeed drops away in the last few feet of an approach. At present the wind is the same at every height.
- [ ] **Stall and recover:** make the stall behave like the real aircraft, so stalls and recoveries can be practised.

## From the full review, 27 Nov 2026

Flight model:
- [x] **Landings are graded** (gentle, good, firm, heavy, damaging, crash) with where on the runway and what was wrong, on the page and the moving map; and **ground effect** is in. Built 27 Nov 2026; not yet flown in the headset. The undercarriage now gives way at 590 ft/min (it was 690).
- [ ] **No limits.** Full roll held takes it to 80° of bank and 149 mph in a dive with no consequence; VNE is 120 mph and the placard limits are about 60° of bank. Warn, then break.
- [ ] **Power-on stall is wrong.** Full throttle with the bar right out hangs on the prop at 21 mph, nose 58° up, still climbing. (With "stall and recover" above.)
- [x] Crosswind on the ground: done, see above.
- [ ] The bar counts as let go whenever it is within 1 cm of neutral, held or not, and then answers five times more slowly. It should go by whether the hands are on it.
- [ ] No creep at idle on a hard surface; no trim control (see above).
- [ ] At height the engine loses only as much as the air thins; climb at 10,000 ft is still 840 ft/min, probably too good.

Airfields:
- [x] **English packs' ground rebuilt** on 27 Nov 2026 (Oxenhope, Troutbeck, Crosland Moor, Glassonby, Darley Moor, St Michaels, Carlisle): the rings now meet to within 1 cm, where there were steps of 13 to 26 m. Runways, objects and the ground away from the ring edges are unchanged. Not yet looked at in the sim.
- [ ] **Runways not yet checked by a pilot** at 15 of the 19 airfields (all but Oxenhope, East Fortune, Gigha and Carradale Bay).
- [ ] **Circuits are still the textbook left-hand at 1,000 ft** at 9 of the 19 (Oxenhope, Kingsmuir, Nairn's Mains, Lempitlaw, Balgone, Gigha, St Michaels, and Troutbeck's 09/27), nothing better having been published or supplied.
- [x] **Glassonby set from the owner's SkyDemon plate** (27 Nov 2026): 36/18 450 m and 23/05 350 m, both 12 m wide; circuits at 500 ft, 36 right-hand, 18 left-hand, 23 left-hand, 05 right-hand; a windsock by the crossing. The runway lines are still OpenStreetMap's, which agree with the plate's bearings and with the mown strips in the photo.
- [ ] **Troutbeck:** the runways from OpenStreetMap are 381 m and 373 m against 430 m on the plate, and its "09/27" (186 m, 5.7% slope) is the wide taxiway the briefing says not to land on. There are bumps of about 2 m in the ground along 18/36 and 09/27 that want looking at.
- [ ] **Bute and Glenforsa have no trees at all**, and their buildings are all at assumed heights: there is no surface survey there to measure from.
- [ ] **Carlisle's runways run out of the detailed 1 km square** (06/24 is 1.8 km long), so their ends are on the coarser photo and ground.
- [ ] **Windsocks** exist only at Gigha, **fences** only at East Fortune.
- [ ] Building outlines from OpenStreetMap are in only five packs (East Fortune, Rufforth East, Bute, Glenforsa, Pilling Sands). The other Scottish packs are likely missing their big sheds, as East Fortune was.
- [ ] St Michaels' 15/33 lies 16° off its name, which may mean it is drawn wrongly.

Rendering and the aircraft:
- [x] **Shadow under the aircraft**, built 27 Nov 2026 (`src/shadow.ts`): on the ground only, from a fixed sun. Not yet seen in the headset.
- [ ] **Frame rate in the headset has never been measured.** It draws at 1.2 times the screen's size with no foveation and full antialiasing, with up to 33,000 trees and 5,900 buildings (Crosland Moor).
- [ ] Nothing at a distance is checked for depth precision: the near limit of the view is 12 cm and the far 100 km.
- [ ] The base bar is drawn 1.36 m wide; check against the real one. Colours, pilot's body and shadow as already listed.

## From the cross-check against published procedures, 27 Nov 2026

Each airfield's file now has a `proceduresSource` note saying what was found and where. Circuits were set from it at Rufforth East, Darley Moor, Glenforsa, Bute, Carlisle and Crosland Moor. Still to put right, each needing the owner's eye or a decision:

- [x] **East Fortune's overhead join** is on (27 Nov 2026): overhead at 1,500 ft from the plate, then down on the dead side between 11/29 and the railway, as the owner described, kept within 600 m of the runway by going once round an oval there.
- [ ] **East Fortune, still to do:** runways published as 450 m and 250 m (the sim has 471 m and 271 m, as the owner saved them); the 150 m flexwing strip 03/21 by the windsock; departure rules (from 29 turn at the end of the grass; from 11 do not turn north); wire fences and barriers at the thresholds; model flying and racing at the east end.
- [ ] **Troutbeck:** both main runways are 450 m on the Pooleys plate; the sim has 381 m and 373 m. Lengthen them on the map page. 09/27 is 200 m, for gyrocopters and STOL only.
- [ ] **Rufforth East:** the hard runway is about 500 m; the sim has 652 m. Residents' strips 14/32 and 10/28 are not in the sim. Do not overfly Rufforth West (gliding) below 2,500 ft.
- [ ] **Darley Moor:** 01/19 is published as 650 m (the sim has 583 m, and may have the wrong strip); 17/35, 03/21 and 10/28 are not in the sim. A large area to the east is not to be overflown; wires along the A515.
- [ ] **Gigha:** the operator's page says the landing area is 400 x 15 m; the sim has 689 m. No circuit direction found.
- [ ] **Crosland Moor:** part asphalt, part grass (the sim has it all hard); 25 is preferred. Its circuit came from a third-party sheet only.
- [ ] **Bute:** circuit direction from a 2010 forum thread only; no height found. Trees and a road just before the 27 threshold.
- [ ] **St Michaels:** the strips may now be numbered 02/20, 17/35 and 13/31. Nothing found on circuits.
- [ ] **Nothing published at all** on circuits for Oxenhope, Kingsmuir, Nairn's Mains, Lempitlaw, Balgone, East Fortune East and Carradale Bay: these need asking.
- [ ] Sensitive areas and obstacles found in the research are in the notes but not drawn or used in the sim. (Radio stations and frequencies are now used: the call for each leg is on its sign, 28 Nov 2026.)
- [ ] Radio details still to check or find: Carlisle's station name (taken as "Carlisle Radio" on 123.605; it may be "Information"), Carradale Bay (taken as "Carradale Traffic" on the 129.835 in the fly-in notes), and the seven airfields with nothing recorded (Balgone, Bute, Crosland Moor, East Fortune East, Kingsmuir, Lempitlaw, Nairns Mains), which default to "<name> Traffic" on SafetyCom 135.480. Oxenhope and St Michaels are SafetyCom, confirmed by the owner on 28 Nov 2026.

## Waiting on real figures from the QuikR

- [x] Rpm on full throttle: 5,800, for take-off only; no more than 5,400 beyond that. The read-out goes amber above 5,400.
- [ ] Rpm on a normal approach and at idle (the sim assumes no push below 2,200, idle 1,800).
- [x] Why the GPS track put level cruise at about 68 mph against 75: the trimmer. The owner sets it anywhere from 65 to 85 mph, so 68 was simply where it was set that day. GPS-derived airspeeds are to be taken at face value, not as reading a tenth low.
- [ ] What the ASI and VSI read with the throttle closed and the bar pulled right back. From the owner on 27 Nov 2026: hands-off is a few mph under 75, pulling back rarely passes 80, and the sim was not coming down fast enough with the bar in to make East Fortune's runway 11 from 200 ft. The sim now gives 72 mph and about 600 ft/min hands-off, and 85 mph and about 1,230 ft/min with the bar on the chest. The 85 and the 1,230 are fitted to "it should make the runway", not to readings.
- [ ] What the VSI reads with the throttle closed at about 55, 45 and 40 mph, and how long the hold-off lasts from the round-out to the wheels touching with the bar fully forward (a video would do). The slow end of the glide is now fitted to the flare feeling right (27 Nov 2026): 520 ft/min at 52 mph, 690 at 42, about 1,050 in the mush, and a hold-off of three or four seconds from 58 mph down to 38. None of that is measured.
- [ ] Flat-out speed: full throttle with the bar right back is now about 95 mph and level (it was 105). A real figure, and the rpm it shows, would settle how hard the engine pulls at speed.
- [ ] Stall speed one up.

## Not yet tried or confirmed

- [ ] Headset: smoothness, scale and comfort.
- [ ] Headset: whether palm down / thumb up for holding and letting go of the bar works well, whether the bar springing back to its fixed neutral place feels right, and whether the instruments are now readable from the seat.
- [ ] Headset performance with trees and buildings on.
- [ ] Headset: is the moving map readable from the seat, and is it in a good place?
- [ ] Headset: can the overhead join sign be read from a few miles out, and is the guidance band on the map readable?
- [ ] Headset: Google 3D ground, for frame rate and how long it takes to sharpen.
- [ ] Headset: the new aircraft model. Does the wing, bar, pod and screen sit where they should around you, and does the bar hide the top row of dials?

## Known gaps

- [ ] Nowhere to mark aircraft parking or taxi routes. East Fortune East: parking is at the north end of the old north-south runway; the strip is a kart circuit, only occasionally used as an airfield.
- [ ] Darley Moor: the runway came from OpenStreetMap, where it is tagged as paved, but the strip in use is short grass. The position may be the old tarmac, not the grass strip; check it on the map page.
- [ ] New airfields (East Fortune, East Fortune East, Lempitlaw, Troutbeck, Nairn's Mains, Balgone, Crosland Moor, Gigha, St Michaels, Kingsmuir, Glassonby, Carlisle, Darley Moor): runways are from OpenStreetMap and not checked. Check each on the map page, and add windsocks and walls.
- [ ] Scottish airfields: beyond 2 km from the airfield the ground comes from a 30 m worldwide model, not LIDAR. Trees and buildings there are told apart by texture and want checking by eye.
- [ ] Aircraft model: real colours for the sail and pod (needs a photo of G-ABCD's wing from below and the trike from the side); the pilot's legs and arms; shadows; check sizes against the real aircraft.
- [ ] Instrument panel: make the trim indicator and switches work; fuel that burns down; real engine temperatures and pressures.
- [ ] Choosing which runway end to start from inside the headset.
- [ ] Trees, buildings and walls are not solid: you can fly or taxi through them.
- [ ] Walls further out, found automatically from the LIDAR.
- [ ] Hangars come out as one box; separate them and add the departure lounge caravan.
- [ ] The runways as mown strips, not just outlines.
- [ ] The flight model is still a point with a bank angle; the two-body weight-shift model is the next big step.
- [ ] A slope across the runway is not felt, only the slope along it.
- [ ] Aerial photos need a properly licensed source before the sim is hosted publicly.

## Later

- [ ] **Open it up to other people, with no laptop server.** Parked on 28 Nov 2026 until enough people want access. In order of preference: a Quest store app, a website, a script on a laptop. The website comes first, because the store app is that website packaged (Meta supports VR web apps in its store).
  - A build of the sim that needs no server behind it, hosted on GitHub's free hosting or on the owner's own site.
  - Host the open data ourselves: terrain, trees, buildings, runways and circuits are about 2.5 MB an airfield, from government LIDAR, Copernicus and OpenStreetMap, all of which may be re-hosted with credits (licences not re-read on the day).
  - Scenery from Google's 3D ground, streamed live with Google's logo and credits. Storing or pre-fetching it is not allowed. It is charged per session of up to three hours: 1,000 a month free, then about $6 per 1,000. Ten people flying ten airfields a day is about $12 a month as built (a new session for each airfield) or free if one session covers a whole sitting. Lock the key to the website and lower the daily quota as a spending cap.
  - The moving map needs a new source: it is drawn from the Esri photos now.
  - Esri's photos are a fallback only. A public app needs an Esri account and key and must show credits; tiles may not be exported in volume, so stitched photos cannot be hosted, and nothing found clearly allows keeping them in the browser. About 1,024 tiles an airfield: 2 million a month free, then $0.15 per 1,000, so the same ten people would cost about $160 a month at today's quality, or nothing at half resolution.
  - `tools/bake.py` downloads Esri tiles in bulk without a key, which Esri's terms restrict. Replace it with a keyed, limited fetch or another source before pointing other people at it.
  - The runway editor cannot save to files on a public site: published airfields only, with other people's edits kept in their own browser.
  - Then: make it installable (an icon on the Quest), and package it for Meta's store, which has its own review.
  - Imagery that may be stored and re-hosted, searched 28 Nov 2026. Only two sources allow it:
    - Environment Agency vertical aerial photography: Open Government Licence, 10 to 50 cm a pixel, but England only and flown project by project, mostly along rivers and coasts. Check each English airfield against its coverage index before counting on it.
    - Sentinel-2: about 10 m a pixel, free to re-host with credit. EOX's ready-made cloud-free mosaic is CC BY for its 2016 edition only; later years are non-commercial. Good enough for the wide surroundings and for the moving map zoomed out, not for the airfield itself.
    - Scotland has no open high-resolution aerial imagery; the 25 cm national set is licensed to the public sector only.
    - MapTiler, Mapbox and Azure all forbid storing or re-hosting tiles, and their terms are doubtful about using tiles as textures outside their own maps. No better than Esri for this.
    - So: Google's 3D ground for the scenery, Sentinel-2 hosted by us for the moving map and far distance, and Environment Agency photos as a sharper hosted layer where an English airfield happens to be covered.
- [ ] PeaBee as a second aircraft.
- [ ] A real bar and foot pedals.
- [ ] SkyDemon link.
- [ ] Radio practice.
- [ ] Multiplayer.
