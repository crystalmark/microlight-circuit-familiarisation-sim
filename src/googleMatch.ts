// With Google's 3D ground showing: has Google modelled the trees and buildings in a square
// of ground, or is it a flat photo there?
//
// Where Google has flown a place for 3D, everything is in its ground: every house and tree
// stands up from it, and the sim's own boxes and trees would stand inside them. Where it
// has not, the ground is a photo laid flat and the sim's own are all there is. The two do
// not mix much: it is one or the other over a wide area.
//
// The evidence is whether Google's surface stands proud at a building: higher there than
// its own surface a few metres off on either side. (Comparing it with the sim's ground does
// not do: on a hillside Google's coarse ground is several metres off the survey, and a
// quarter of the buildings of a moorland village then look as if they stand up.) Measured
// at Crosland Moor, where Google has everything, and at Oxenhope, where it has a photo:
//
//   on tiles under 400 m across   63% stand proud   against    0%
//   on coarser tiles, far off     28%               against    8%
//
// So near to, a quarter standing proud settles it. Far off the tiles smooth half the
// houses away and the two cases lie close together; there, what has been settled near to
// says how to read them, since it is one or the other over a wide area.

/** One look at Google's ground where a tree or a building stands. */
export interface Reading {
  /** Google's surface there less its own surface a little way off on either side, metres. */
  proud: number
  /** How tall the sim's tree or building is, metres. */
  height: number
  /** How wide the tile looked through is, metres: the narrower, the finer. */
  across: number
}

/** Tiles narrower than this show a house as a house, metres. */
export const FINE_ACROSS = 400
/** On fine tiles, a square is taken as modelled by Google when this share of its readings stand proud. */
export const MODELLED_SHARE = 0.25
/** Readings needed before a square is judged, or all of its members if it has fewer. */
export const ENOUGH = 5

/** Does Google's surface stand up here by enough to be the thing itself? */
export const standsProud = (r: Reading) => r.proud > Math.max(2.5, r.height * 0.5)

/** How far to each side to look, for a tile this wide: far enough to be off a house that a coarse tile has smeared, metres. */
export const beside = (across: number) => Math.min(40, Math.max(12, across * 0.06))

/**
 * The share of coarse readings standing proud that marks a far-off square as modelled,
 * given what the fine readings round about have shown: how many of them there are and how
 * many stand proud. Where the place is known to be modelled, a little is enough; where it
 * is known to be a photo, it takes a lot; with nothing known yet, something between.
 */
export function farShare(fineProud: number, fine: number): number {
  if (fine < 15) return 0.2
  const share = fineProud / fine
  return share >= 0.3 ? 0.12 : share < 0.1 ? 0.4 : 0.2
}

/**
 * What the fine readings round about say of the place as a whole: true where Google has
 * plainly modelled it, false where it is plainly a photo, null while too little is known.
 * (The same marks as `farShare`.)
 */
export function modelledRoundAbout(fineProud: number, fine: number): boolean | null {
  if (fine < 15) return null
  const share = fineProud / fine
  return share >= 0.3 ? true : share < 0.1 ? false : null
}

/** "Round about" a square is this far from its middle, metres: three squares each way. */
export const ROUND_ABOUT_M = 1600

/**
 * What the fine readings round about a place have shown: how many there are, and how many
 * stand proud. `squares` is every square with where its middle is and what has been seen
 * of it; only those within `within` metres of `at` count.
 *
 * It used to be every reading in the whole pack, which is 16 km across. That is right
 * where Google has modelled all of it or none of it. Where the edge of what Google has
 * flown runs through the pack, the town at one side said "modelled" for the hangars in
 * open country at the other, and they were hidden with nothing of Google's to stand in for them.
 */
export function fineRoundAbout(squares: { centre: [number, number]; seen: (Reading | undefined)[] }[], at: [number, number], within = ROUND_ABOUT_M): { fine: number; proud: number } {
  let fine = 0
  let proud = 0
  for (const sq of squares) {
    if (Math.hypot(sq.centre[0] - at[0], sq.centre[1] - at[1]) > within) continue
    for (const r of sq.seen) {
      if (!r || r.across >= FINE_ACROSS) continue
      fine++
      if (standsProud(r)) proud++
    }
  }
  return { fine, proud }
}

/**
 * Judge a square from what has been seen of it so far. `hidden` is how it stands now,
 * `members` how many trees or buildings it can be judged by, and `far` the share that
 * settles it on coarse tiles (see `farShare`). Returns whether to hide the sim's own trees
 * and buildings there. With too little to go on, nothing changes.
 *
 * `roundAbout` is for a square with only a few members, such as the two or three hangars
 * that are all an airfield in open country has: what the place as a whole has turned out to
 * be (see `modelledRoundAbout`). One odd reading out of three would otherwise hide them, and
 * beside a runway odd readings are to be had, since Google's ground is pressed flat there
 * and stands a little proud just beyond. Such a square goes by the place it is in, and
 * stays as it is until that is known. Left out, it is judged by its own readings like any other.
 *
 * On coarse tiles one reading standing proud is not enough, whatever share it makes: it
 * takes two. One in five was hiding farms round Oxenhope that Google has only a photo of.
 *
 * `fineOnly` is for the squares an airfield stands in. They are judged on fine tiles or
 * not at all: its hangars are what the place is known by, and coarse tiles hid them at
 * the start of a flight until finer ones came.
 */
export function judge(readings: Reading[], hidden: boolean, members = ENOUGH, far = 0.2, roundAbout?: boolean | null, fineOnly = false): { hide: boolean } {
  const enough = Math.max(1, Math.min(ENOUGH, members))
  if (readings.length < enough) return { hide: hidden }
  const fine = readings.filter((r) => r.across < FINE_ACROSS)
  // fine readings settle it by themselves when there are enough of them
  const byFine = fine.length >= enough
  if (fineOnly && !byFine) return { hide: hidden }
  if (roundAbout !== undefined) return { hide: roundAbout ?? hidden }
  const [by, mark] = byFine ? [fine, MODELLED_SHARE] : [readings, far]
  const proud = by.filter(standsProud).length
  const share = proud / by.length
  // once hidden, a square comes back only at half the mark, so it does not flicker at the margin
  return { hide: share >= (hidden ? mark / 2 : mark) && (byFine || proud >= Math.min(2, by.length)) }
}

/** Two soundings are of the same ground when the tiles they came from are as wide as each other. */
export const sameTiles = (a: number, b: number) => a <= b * 1.05 && b <= a * 1.05

/** A thing is never moved further than this from the sim's own ground to stand on Google's, metres. */
export const LIFT_LIMIT = 25

/**
 * How far to raise a building to stand it on Google's ground as it is drawn now: what was
 * last sounded there, less the sim's own ground.
 *
 * It used to be worked out for a whole square from the finest tiles ever seen there, and
 * kept. But Google's ground is not one surface. A coarse tile lies metres off the fine one
 * it stands in for (15 m, measured west of Oxenhope), and with the headset's tile memory
 * full the coarse ones come back as you fly on. The buildings stayed where the fine ground
 * had been, and hung in the air over the coarse.
 */
export const standAt = (above: number) => Math.max(-LIFT_LIMIT, Math.min(LIFT_LIMIT, above))

/**
 * Carrying a change over to the neighbours. When a tile takes another's place, everything on
 * it is off by much the same amount at once, and it is thousands of things: every fence
 * post and runway marker of an airfield, every house of a town. Each is sounded in its turn,
 * a few a frame, and at Carlisle, where a coarse tile lies 21 m off the fine one, the last
 * runway markers hung 21 m in the air for ten seconds waiting for theirs. So each one
 * sounded passes what it found on: neighbours still waiting are stood as high as it is
 * straight away, by the nearest one sounded so far, and each is then sounded for itself as
 * before. A difference smaller than `CARRY_OVER` is not worth passing on, and nothing is
 * passed further than `CARRY_WITHIN`, since Google's ground is off the sim's by different
 * amounts from one hillside to the next. Metres.
 *
 * (What was passed on at first was how far the one sounded had moved. But the ground changes
 * in steps as finer tiles come, a neighbour that had missed a step was moved by the wrong
 * amount, and posts in view were left 6 m out.)
 */
export const CARRY_OVER = 1
export const CARRY_WITHIN = 120
/** How far a thing still waiting is raised, given how far a neighbour just sounded is. */
export const carriedOver = (lift: number, neighbours: number) => (Math.abs(neighbours - lift) < CARRY_OVER ? lift : neighbours)

/** The same for the trees of a square, which move as one: the middle of what was sounded at some of them. */
export function middleLift(aboves: number[]): number {
  if (!aboves.length) return 0
  const sorted = [...aboves].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return standAt(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2)
}

/** How much sooner a square close by takes its turn than one far off: six times at 400 m, evenly from 2.4 km out. */
export const nearFirst = (away: number) => Math.max(1, Math.min(6, 2400 / Math.max(away, 1)))

/** A wind turbine is looked for in Google's ground this far each way from where the map has it, and this far apart, metres. */
export const MAST_REACH = 16
export const MAST_STEP = 2

/**
 * Where Google's ground has a wind turbine's mast of its own, from soundings on a square
 * grid round where the map has the turbine (`heights`, row by row from the south-west,
 * `side` to a row, `step` metres apart; null where nothing was met). Returns how far east
 * and north of the grid's middle the mast stands, the ground it stands on, and how tall it
 * is; or null where Google has none.
 *
 * Where Google has flown a place for 3D its mast is in the ground as a thin column, and
 * the map's turbine is a few metres to one side of it: two masts side by side, one with
 * blades. The sim's is moved onto Google's and made as tall.
 *
 * A mast is a few soundings standing more than half the hub's height above the rest. Many
 * such is a hillside, a wood or a building, not a mast.
 */
export function findMast(heights: (number | null)[], side: number, step: number, hub: number): { east: number; north: number; ground: number; tall: number } | null {
  const met = heights.filter((h): h is number => h !== null).sort((a, b) => a - b)
  if (met.length < heights.length * 0.8) return null
  const ground = met[met.length >> 1]
  let weight = 0
  let east = 0
  let north = 0
  let top = 0
  let count = 0
  heights.forEach((h, i) => {
    const up = h === null ? 0 : h - ground
    if (up < hub * 0.5) return
    count++
    weight += up
    east += up * ((i % side) - (side - 1) / 2) * step
    north += up * (Math.floor(i / side) - (side - 1) / 2) * step
    top = Math.max(top, up)
  })
  if (!count || count > Math.max(6, heights.length * 0.06)) return null
  return { east: east / weight, north: north / weight, ground, tall: top }
}
