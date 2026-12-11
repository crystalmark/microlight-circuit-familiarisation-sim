import * as THREE from 'three'
import type { Pack } from './scenery'
import { beside, between, CARRY_WITHIN, carriedBy, carriedOver, doubtOf, ENOUGH, farShare, fineRoundAbout, judge, LIFT_LIMIT, middleLift, modelledRoundAbout, nearFirst, nearLift, sameTiles, type Sounded, standAgain, standAt, standsOn, TREE_GRID, type Reading } from './googleMatch'

// Trees and buildings found automatically from LIDAR (see tools/bake_objects.py).
// Trees are simple lumpy crowns on a trunk; buildings are boxes, some with a
// pitched roof. Plain shapes, but they stand up from the ground, which is what
// lets you judge height and speed when you are low.
// World axes: x = east, y = up, z = south.

type Ground = (e: number, n: number) => number

export interface LandscapeOptions {
  /** 0 = simplest tree shape (for the headset), 1 = rounder. */
  detail: 0 | 1
}

const SUN = new THREE.Vector3(-0.4, 0.55, 0.5).normalize()
const TREE_CELL = 512 // metres: trees are grouped into squares this size so those behind you are skipped
const BUILDING_CELL = 512
/** How many grid squares across a square of trees is, and how far a tree's foot is sunk in the ground, metres. */
const GRID_ACROSS = TREE_CELL / TREE_GRID
const TREE_SUNK = 0.2
/**
 * With Google's ground showing, a look at one member of one square is begun this often, seconds.
 * Each look is five soundings of Google's ground, one a frame, which is work: a headset gets fewer.
 */
const CHECK_EVERY = [0.08, 0.04]
/** How many of a square's members it can be judged by, taken evenly from all of them. */
const JUDGED_BY = 24
/** With this many of them looked at, a square is known well enough to take its turn with the rest. */
const WELL_KNOWN = 12
/** A building with eaves this high or higher is a house, not a shed or a caravan, metres. */
const HOUSE_M = 3.5
/**
 * With Google's ground showing, this many buildings or trees a second are stood on it afresh,
 * one sounding each: fewer on a headset. Those within `LEVEL_WITHIN` metres, the nearest
 * soonest, and none sooner than every five seconds. That is the slow round, which catches
 * what was missed. What Google's ground has just changed under is stood again at once,
 * one each frame there is free (`groundChanged`).
 */
const LEVELS_A_SECOND = [10, 20]
const LEVEL_WITHIN = 3000
const LEVEL_WAIT = 30
/** A square is one an airfield stands in when a runway comes within this far of its middle, metres. */
const AIRFIELD_WITHIN = 400
/** A building is stood by Google's ground this far out from its wall, metres. */
const STAND_CLEAR = 6
/** Where Google's ground has just changed, up to this many buildings are stood on it again in a frame, for this many milliseconds at most. */
const URGENT_A_FRAME = 6
const URGENT_MS = 0.5

/** Google's ground at a point, or null where nothing is loaded. */
type Surface = (e: number, n: number) => Sounded | null

/** One building, or one point of the grid a square of trees is sounded at: where it is, the sim's ground there, and how it stands on Google's. */
interface Stood {
  e: number
  n: number
  own: number
  /** For a building: which of the square's corners are its own. */
  start: number
  count: number
  /** How far it is raised now, metres. */
  lift: number
  /** When it was last sounded, on this class's clock, and whether anything was met. */
  at: number
  has: boolean
  /** True while it waits in its square's `urgent` line. */
  urgent: boolean
  /** Which piece of Google's ground it was last stood on, and how wide that is, metres. */
  on?: number
  across?: number
  /** While it waits: the piece of ground whose coming into view it waits on. */
  due?: number
  /** While it waits with a neighbour's sounding carried over to it: how far it was raised before that. */
  before?: number
  /** While it waits there: how far off the neighbour was whose sounding has been carried over to it (`carriedOver`), metres squared. */
  from?: number
  /** For a point of a square of trees' grid: which point, counting along each row from the south-west. */
  spot?: number
}

/**
 * How the trees of one piece of a square stand on its grid of soundings. The trees are kept
 * in the order of the grid squares they stand in, so that those round one point are a few
 * runs of them.
 */
interface TreeStand {
  /** The grid's points that have trees by them, and where each point of the whole grid is among those (-1: not there). */
  points: Stood[]
  spots: Int16Array
  /** Where each grid square's trees begin, with the end of the last. */
  runs: Int32Array
  /** Each tree's foot on the sim's own ground, and how far across and up its grid square it stands (0 to 1). */
  own: Float32Array
  frac: Float32Array
}

/** One square of trees or buildings, drawn as one piece, with some of its members to judge it by: east, north, height. */
interface Patch {
  mesh: THREE.Object3D
  centre: [number, number]
  samples: [number, number, number][]
  /** What Google's ground showed at each of those members when last looked at. */
  seen: (Reading | undefined)[]
  /** Which member is looked at next. */
  next: number
  /** True once every member has been looked at: what has been seen by then is all there is to judge by. */
  round?: boolean
  /** How many times it has been looked at. */
  tries?: number
  /** When it was last checked against Google's ground, on this class's own clock. */
  checked: number
  /** Which 512 m square it is. */
  cell: string
  /** The other pieces of the same square: its trees (drawn as two pieces) and its buildings. */
  mates?: Patch[]
  /**
   * The piece of the same square that this one goes by: for the lesser piece of trees, the
   * greater; and for one with too few of its own to judge by, the other kind, where there
   * are enough of those. Two hangars go by the trees round them.
   */
  follows?: Patch
  /** What its own members have shown: true where Google's ground has them standing up from it. */
  modelled?: boolean
  /** True where an airfield's runway runs through the square or close by: judged on fine tiles only. */
  airfield?: boolean
  /** Looks still to be made in a hurry, because finer tiles have come than it was judged by. */
  hurry?: number
  /** What is stood on Google's ground: each building by itself, or for trees the points of the square's grid (held by the greater of its two pieces). */
  stood: Stood[]
  /** Which of those is sounded next. */
  level: number
  /** Those to be stood again at once, because Google's ground has changed under them, or never yet stood. */
  urgent: number[]
  /** How many of those no neighbour's sounding has been carried over to yet: squares with any go first. */
  fresh?: number
  /** For buildings: every corner as it was on the sim's own ground. */
  base?: Float32Array
  /** For trees: how they stand on the square's grid of soundings. */
  trees?: TreeStand
  /** For the piece of trees that holds the grid (`stood`): every piece of the square, and the middle of what has been sounded. */
  drawn?: Patch[]
  rough?: number
}
const few = <T>(list: T[], n: number): T[] => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]))

export class Landscape {
  readonly group = new THREE.Group()
  trees = 0
  buildings = 0
  triangles = 0
  private readonly patches: Patch[] = []
  private clock = 0
  private sinceCheck = 0
  private checkEvery = CHECK_EVERY[1]
  /** How many times longer than that to wait, while everything near is settled. */
  private ease = 1
  private sinceLevel = 0
  private levelsASecond = LEVELS_A_SECOND[1]

  /**
   * With Google's ground showing, hide the sim's own trees and buildings wherever Google's
   * ground already has them standing up from it, and keep them where it is a flat photo,
   * which is most of the countryside. Each square is judged by what Google's surface does at
   * some of its members (`googleMatch.ts` has the rule). Every square is checked, however far
   * off, since a town a mile away is just where the sim's boxes would show inside Google's
   * buildings: the nearest and longest-waiting first, a few members at a time, round and
   * round, so a square is judged again as finer tiles arrive.
   *
   * `surface` is the height of Google's ground at a point, or null where it is not loaded.
   *
   * Beside the looks, what stays is stood on Google's ground as it is drawn now (`keepLevel`).
   * Each makes one sounding a frame at most. (They shared one at first, and at a headset's
   * forty frames a second the looks, which follow straight on from one another, took every
   * frame: nothing was stood on the ground at all.)
   */
  matchGoogle(dt: number, e: number, n: number, surface: Surface) {
    this.clock += dt
    this.sinceCheck += dt
    this.sinceLevel += dt
    // (several in a frame where Google's ground has just changed, for half a millisecond at most)
    const began = performance.now()
    for (let k = 0; k < URGENT_A_FRAME && this.keepLevel(e, n, surface) && performance.now() - began < URGENT_MS; k++);
    // a look that has been begun goes on, one sounding a frame
    if (this.look) this.carryOn(surface)
    else if (this.sinceCheck >= this.checkEvery * this.ease) this.beginLook(e, n, surface)
  }

  /** Begin a look at the square whose turn it is. False if there is none to look at. */
  private beginLook(e: number, n: number, surface: Surface): boolean {
    this.sinceCheck = 0
    let pick: Patch | null = null
    let most = -Infinity
    let keenest = 1
    for (const p of this.patches) {
      if (p.follows || !p.samples.length) continue
      const away = Math.hypot(p.centre[0] - e, p.centre[1] - n)
      // The longest-waiting goes first, and the nearest of those that have waited alike. A
      // square not yet judged counts its wait twentyfold, and one judged on only a few looks
      // fourfold, so they come round sooner; but each still goes to the back when it has been
      // looked at, or one square that Google never loads would be looked at for ever.
      const looked = p.seen.filter((r) => r !== undefined).length
      // (and one that finer tiles have come for since it was judged is as keen as one never judged)
      const keen = (p.hurry ?? 0) > 0 ? 20 : looked >= Math.min(ENOUGH, p.samples.length) ? (looked >= Math.min(WELL_KNOWN, p.samples.length) ? 1 : 4) : 20
      // and a square that has been begun is finished before another is started, so the ones
      // close by are settled in the first seconds (unless Google has nothing loaded there)
      const begun = looked > 0 && keen === 20 && (p.tries ?? 0) < 2 * ENOUGH ? 10000 : 0
      // Those close by come round several times as often as those far off. (They took turns
      // alike, and with two hundred squares a turn was minutes coming: the ground under a
      // farm changed as it came near and the farm was not looked at again until it was past.)
      // and the squares an airfield stands in before any other, so that its hangars are settled in the first seconds
      const first = p.airfield && keen === 20 && (p.tries ?? 0) < 4 * ENOUGH ? 20000 : 0
      const waiting = Math.min((this.clock - p.checked) * keen, 6000) * nearFirst(away) - away / 50 + begun + first
      if (waiting > most) {
        most = waiting
        pick = p
        keenest = keen
      }
    }
    if (!pick) return false
    // When the square whose turn it is is already well known, so are those round about, and
    // there is no hurry: a fifth as often. (It went on at the full rate for the whole flight.)
    this.ease = keenest === 1 ? 5 : 1
    pick.checked = this.clock
    pick.tries = (pick.tries ?? 0) + 1
    if (pick.hurry) pick.hurry--
    this.look = { pick, i: pick.next % pick.samples.length, top: null, d: 0, sides: [] }
    this.carryOn(surface)
    return true
  }

  /**
   * Stand one building, or the trees round one point of a square's grid, on Google's ground
   * as it is drawn now: the one that has waited longest for how near it is. One sounding.
   *
   * Each building stands by itself. A square used to be moved as one piece by the lowest
   * reading in it, and on a hillside, where Google's ground is off the survey by different
   * amounts across a field, that left some sheds buried and others a metre in the air. The
   * trees of a square were moved as one piece for longer, and hung in the air the same way
   * (`TREE_GRID`).
   */
  /**
   * Google's ground has changed between these easts and northings (a tile has taken
   * another's place): what stands there is stood on it again before anything else. Waiting
   * for its turn took a minute, and for that minute a farm hung over ground that had dropped away.
   */
  groundChanged(e0: number, e1: number, n0: number, n1: number, piece: number, inView = true, across = 0, settled = true) {
    const reach = BUILDING_CELL / 2
    for (const p of this.patches) {
      if (!p.stood.length || p.centre[0] < e0 - reach || p.centre[0] > e1 + reach || p.centre[1] < n0 - reach || p.centre[1] > n1 + reach) continue
      p.stood.forEach((s, i) => {
        if (s.e < e0 || s.e > e1 || s.n < n0 || s.n > n1) return
        // (not what already stands on this piece, nor for a coarser piece out of view)
        if (!standAgain(s.on, piece, inView, across, s.across, settled)) return
        // (one already waiting, that a neighbour's sounding was carried over to, waits for the next)
        if (!s.urgent || s.from !== undefined) p.fresh = (p.fresh ?? 0) + 1
        s.from = undefined
        s.due = piece
        if (s.urgent) return
        s.urgent = true
        p.urgent.push(i)
      })
    }
  }

  /** Stands one building or tree on Google's ground. True if it was one whose ground had changed: there may be more. */
  private keepLevel(e: number, n: number, surface: Surface): boolean {
    // First, whatever Google's ground has changed under: the nearest square that has any
    // which no neighbour's sounding has been carried over to yet (so that every square the
    // change reached has one sounding in the first frames), and then the nearest with any.
    let pick: Patch | null = null
    let nearest = 2 * LEVEL_WITHIN
    for (const p of this.patches) {
      if (!p.mesh.visible || !p.urgent.length) continue
      const away = Math.hypot(p.centre[0] - e, p.centre[1] - n)
      if (away >= LEVEL_WITHIN) continue
      const turn = away + (p.fresh ? 0 : LEVEL_WITHIN)
      if (turn < nearest) {
        nearest = turn
        pick = p
      }
    }
    let s: Stood
    const changed = pick !== null
    if (pick) {
      const stood = pick.stood
      let at = pick.fresh ? pick.urgent.findIndex((i) => stood[i].from === undefined) : 0
      if (at < 0) {
        at = 0
        pick.fresh = 0
      }
      s = stood[pick.urgent.splice(at, 1)[0]]
      s.urgent = false
      if (s.from === undefined && pick.fresh) pick.fresh--
      s.from = undefined
    } else {
      // then the rest in turn, a few a second
      if (this.sinceLevel < 1 / this.levelsASecond) return false
      let most = LEVEL_WAIT
      for (const p of this.patches) {
        if (!p.mesh.visible || !p.stood.length) continue
        const away = Math.hypot(p.centre[0] - e, p.centre[1] - n)
        if (away > LEVEL_WITHIN) continue
        const waited = Math.min(this.clock - p.stood[p.level].at, 600) * nearFirst(away)
        if (waited > most) {
          most = waited
          pick = p
        }
      }
      if (!pick) return false
      s = pick.stood[pick.level]
      pick.level = (pick.level + 1) % pick.stood.length
    }
    this.sinceLevel = 0
    s.at = this.clock
    const there = surface(s.e, s.n)
    const raise = (t: Stood) => {
      const base = pick.base
      if (!base) return
      const at = (pick.mesh as THREE.Mesh).geometry.attributes.position as THREE.BufferAttribute
      for (let v = t.start; v < t.start + t.count; v++) at.setY(v, base[v * 3 + 1] + t.lift)
      at.addUpdateRange(t.start * 3, t.count * 3)
      at.needsUpdate = true
    }
    const carried = s.before
    s.before = undefined
    s.due = undefined
    // only on ground in view, or finer than it has, and not on a tile that has not loaded properly yet (`standsOn`)
    if (!standsOn(there, s.own, s.across)) {
      // (and what a neighbour passed on to it meanwhile is taken back)
      if (carried !== undefined && carried !== s.lift) {
        s.lift = carried
        raise(s)
      }
      return changed
    }
    const stoodOn = s.on
    s.on = there.piece
    s.across = there.across
    // finer tiles here than the square was judged by: judge it again soon
    const judged = pick.follows ?? pick
    let finest = Infinity
    for (const r of judged.seen) if (r && r.across < finest) finest = r.across
    if (there.across < finest * 0.5 && !judged.hurry) judged.hurry = ENOUGH
    const lift = standAt(there.height - s.own)
    const change = lift - s.lift
    // how far it has moved from where it last stood for itself
    const moved = lift - (carried ?? s.lift)
    const had = s.has
    s.has = true
    const base = pick.base
    if (!base) {
      // a point of a square of trees' grid: the trees round it are stood again
      if (had && Math.abs(change) < 0.05) return changed
      s.lift = lift
      this.standTrees(pick, s)
      return changed
    }
    if (Math.abs(change) >= 0.05) {
      s.lift = lift
      raise(s)
    }
    // what this one found is passed on to its neighbours still waiting that have had nothing from a nearer one (`carriedOver`)
    if (changed)
      for (const i of pick.urgent) {
        const t = pick.stood[i]
        const off = (t.e - s.e) ** 2 + (t.n - s.n) ** 2
        if (off > CARRY_WITHIN ** 2 || off >= (t.from ?? Infinity)) continue
        // (only to one never yet stood, or one that stood on the same piece as this did and
        // waits on the same piece: one that waits because the piece next door came into
        // view stands on other ground, and was moved by it for a moment, in plain sight)
        if (t.on !== undefined && (t.due !== there.piece || t.on !== stoodOn)) continue
        if (t.from === undefined && pick.fresh) pick.fresh--
        t.from = off
        // one never stood goes as high as this one; one that has been is moved by as much as this was (`carriedBy`)
        const theirs = t.on === undefined ? carriedOver(t.lift, lift) : carriedBy(t.before ?? t.lift, moved)
        if (theirs === t.lift) continue
        t.before ??= t.lift
        t.lift = theirs
        raise(t)
      }
    return changed
  }

  /**
   * One look at one member of a square is five soundings of Google's ground: at the member,
   * and a little way off on each side. They used to be made all at once, which on a headset
   * is several milliseconds out of one frame, a dozen times a second. Now it is one sounding
   * a frame, and the square is judged when the fifth is in.
   */
  private look: { pick: Patch; i: number; top: { height: number; across: number } | null; d: number; sides: (number | null)[] } | null = null

  private carryOn(surface: Surface) {
    const look = this.look!
    const { pick, i } = look
    const [se, sn, h] = pick.samples[i]
    if (!look.top) {
      const top = surface(se, sn)
      // Coarse tiles smooth a house away and are replaced by finer ones as you come near. A
      // look is kept unless it is through coarser tiles than the last look at the same member.
      const before = pick.seen[i]
      if (top === null || (before && top.across > before.across * 1.05)) return this.judgeLooked()
      look.top = top
      look.d = beside(top.across)
      return
    }
    // Google's own ground a little way off on each side: east, west, north, south. On a slope
    // the two sides of a pair average to the height between them, so a hillside does not read
    // as a house; and of the two pairs the lower is taken, in case one of them lands on the
    // house next door.
    const [de, dn] = [[1, 0], [-1, 0], [0, 1], [0, -1]][look.sides.length]
    const side = surface(se + de * look.d, sn + dn * look.d)
    // A tile lies a metre or more off its neighbour when one is finer than the other, and a
    // look across the join read that step as a house. So a side on another width of tile
    // does not count, nor the side opposite it. (The whole look was thrown away at first.
    // In a town Google's tiles are a patchwork of two widths, most looks cross a join, and
    // a square by Crosland Moor's runway went a minute and a half with nothing to judge it
    // by: the sim's houses stood among Google's own.)
    look.sides.push(side && sameTiles(side.across, look.top.across) ? side.height : null)
    if (look.sides.length < 4) return
    const [east, west, north, south] = look.sides
    const pairs = [east !== null && west !== null ? (east + west) / 2 : null, north !== null && south !== null ? (north + south) / 2 : null].filter((v) => v !== null)
    if (pairs.length) pick.seen[i] = { proud: look.top.height - Math.min(...pairs), height: h, across: look.top.across }
    this.judgeLooked()
  }

  /** The look is over, whatever it found: move on to the square's next member and judge the square by all that has been seen of it. */
  private judgeLooked() {
    const pick = this.look!.pick
    this.look = null
    if (pick.next + 1 >= pick.samples.length) pick.round = true
    pick.next = (pick.next + 1) % pick.samples.length

    // what the fine tiles have shown so far round about this square: that says how to read the coarse ones
    const { fine, proud: fineProud } = fineRoundAbout(this.patches, pick.centre)
    const seen = pick.seen.filter((r) => r !== undefined)
    // a square with few members, or with some that Google never loads, is judged by those there are
    // a square of only a few (an airfield's hangars, a lone farm) goes by the place it is in, not by its own two or three readings
    const few = pick.samples.length < ENOUGH ? modelledRoundAbout(fineProud, fine) : undefined
    pick.modelled = judge(seen, pick.modelled ?? false, pick.round ? seen.length : pick.samples.length, farShare(fineProud, fine), few, pick.airfield).hide
    // The trees and the buildings of a square are judged apart, and the square is Google's
    // if either says so. A house shows it plainly and a tree in a wood, with more wood on
    // every side, does not; but the sim has buildings that are not there (a stack of
    // silage bales, a shed since pulled down), and Google's ground is flat at those. At
    // Darley Moor, which Google has modelled, half the trees of a square stood proud and
    // none of its six buildings: the trees went by the buildings, so both stayed, the
    // sim's trees in among Google's own.
    const square = [pick, ...(pick.mates ?? [])]
    const hide = square.some((p) => p.modelled)
    for (const p of square) {
      // what comes back is stood on Google's ground before anything else
      if (!p.mesh.visible && !hide) all(p)
      p.mesh.visible = !hide
    }
  }

  /**
   * One point of a square of trees' grid has been sounded: stand the trees round it on
   * Google's ground. A tree with all four points round it sounded stands on the ground as it
   * runs between them; until then it is raised from the sim's own ground by what the points
   * sounded so far say, or with none of them by the middle of the whole square.
   */
  private standTrees(lead: Patch, point?: Stood) {
    const points = lead.stood
    const sounded = points.filter((t) => t.has)
    const rough = sounded.length === points.length ? (lead.rough ?? 0) : middleLift(sounded.map((t) => t.lift))
    // (the middle only matters to trees not yet reached: when it shifts, they are all moved)
    const whole = point === undefined || Math.abs(rough - (lead.rough ?? 0)) >= 0.5
    if (whole) lead.rough = rough
    const across = GRID_ACROSS + 1
    const i = (point?.spot ?? 0) % across
    const j = Math.floor((point?.spot ?? 0) / across)
    for (const p of lead.drawn ?? []) {
      const t = p.trees!
      const at = (p.mesh as THREE.InstancedMesh).instanceMatrix
      const array = at.array as Float32Array
      const square = (gi: number, gj: number) => {
        if (gi < 0 || gj < 0 || gi >= GRID_ACROSS || gj >= GRID_ACROSS) return
        const from = t.runs[gi + gj * GRID_ACROSS]
        const to = t.runs[gi + gj * GRID_ACROSS + 1]
        if (from === to) return
        const [a, b, c, d] = [gi + gj * across, gi + 1 + gj * across, gi + (gj + 1) * across, gi + 1 + (gj + 1) * across].map((spot) => t.points[t.spots[spot]])
        if (a.has && b.has && c.has && d.has) {
          const [ha, hb, hc, hd] = [a, b, c, d].map((corner) => corner.own + corner.lift)
          // (a little lower where the four disagree: see `TREE_DOUBT`)
          const sunk = TREE_SUNK + doubtOf([a.lift, b.lift, c.lift, d.lift])
          for (let v = from; v < to; v++) array[v * 16 + 13] = between(ha, hb, hc, hd, t.frac[v * 2], t.frac[v * 2 + 1]) - sunk
        } else {
          const by = nearLift([a, b, c, d].map((corner) => (corner.has ? corner.lift : null)), lead.rough ?? 0)
          for (let v = from; v < to; v++) array[v * 16 + 13] = t.own[v] + by
        }
        if (!whole) at.addUpdateRange(from * 16, (to - from) * 16)
      }
      if (whole) {
        for (let gj = 0; gj < GRID_ACROSS; gj++) for (let gi = 0; gi < GRID_ACROSS; gi++) square(gi, gj)
        at.clearUpdateRanges()
      } else {
        // the four grid squares that meet at the point
        square(i - 1, j - 1)
        square(i, j - 1)
        square(i - 1, j)
        square(i, j)
      }
      at.needsUpdate = true
    }
  }

  /** Back to the sim's own ground: everything shows. */
  showAll() {
    this.look = null
    for (const p of this.patches) {
      p.mesh.visible = true
      p.checked = -Infinity
      p.seen = []
      p.next = 0
      p.round = false
      p.modelled = false
      p.tries = 0
      p.hurry = 0
      p.level = 0
      for (const s of p.stood) Object.assign(s, { lift: 0, at: -Infinity, has: false, on: undefined, across: undefined, due: undefined, before: undefined })
      all(p)
      if (p.drawn) {
        p.rough = 0
        this.standTrees(p)
      }
      if (p.base) {
        const at = (p.mesh as THREE.Mesh).geometry.attributes.position as THREE.BufferAttribute
        ;(at.array as Float32Array).set(p.base)
        at.clearUpdateRanges()
        at.needsUpdate = true
      }
    }
  }

  static async load(base: string, pack: Pack, ground: Ground, opts: LandscapeOptions): Promise<Landscape> {
    const land = new Landscape()
    land.checkEvery = CHECK_EVERY[opts.detail]
    land.levelsASecond = LEVELS_A_SECOND[opts.detail]
    const [trees, buildings] = await Promise.all([
      pack.trees ? fetch(`${base}/${pack.trees}`).then((r) => r.arrayBuffer()) : null,
      pack.buildings ? fetch(`${base}/${pack.buildings}`).then((r) => r.json() as Promise<number[][]>) : null,
    ])
    if (trees) land.addTrees(new Float32Array(trees), ground, opts.detail)
    if (buildings) land.addBuildings(buildings, ground)
    // The pieces of a square: of each kind the one with the most to judge by is judged, and
    // the rest go by it; a kind with too few goes by the other kind (see Patch.follows).
    const squares = new Map<string, Patch[]>()
    for (const p of land.patches) squares.set(p.cell, [...(squares.get(p.cell) ?? []), p])
    for (const square of squares.values()) {
      const most = (kind: Patch[]) => kind.reduce<Patch | undefined>((best, p) => (best && best.samples.length >= p.samples.length ? best : p), undefined)
      const leads = [most(square.filter((p) => !p.base)), most(square.filter((p) => p.base))].map((p) => (p && p.samples.length >= ENOUGH ? p : undefined))
      for (const p of square) {
        p.mates = square.filter((q) => q !== p)
        const [own, other] = p.base ? [leads[1], leads[0]] : leads
        if (p !== own) p.follows = own ?? other
      }
    }
    for (const p of land.patches) {
      p.airfield = pack.runways.some((rw) => toRunway(p.centre, rw.ends) < AIRFIELD_WITHIN)
      all(p)
    }
    return land
  }

  private addTrees(data: Float32Array, ground: Ground, detail: 0 | 1) {
    const FIELDS = 7 // east, north, height, crown radius, r, g, b
    const count = data.length / FIELDS
    // two shapes, shared by every tree: a broad crown and a taller, narrower one
    const shapes = [treeShape(detail, 1.05, 0.36, 0.63), treeShape(detail, 0.9, 0.42, 0.57)]
    const material = new THREE.MeshBasicMaterial({ vertexColors: true })

    // each 512 m square's trees, as two pieces: one of each shape
    const cells = new Map<string, [number[], number[]]>()
    for (let i = 0; i < count; i++) {
      const key = `${Math.floor(data[i * FIELDS] / TREE_CELL)},${Math.floor(data[i * FIELDS + 1] / TREE_CELL)}`
      let pieces = cells.get(key)
      if (!pieces) cells.set(key, (pieces = [[], []]))
      pieces[i % 2].push(i)
    }

    const m = new THREE.Matrix4()
    const colour = new THREE.Color()
    const across = GRID_ACROSS + 1
    for (const [key, pieces] of cells) {
      const [ce, cn] = key.split(',').map(Number)
      const [e0, n0] = [ce * TREE_CELL, cn * TREE_CELL]
      // which grid square a tree stands in, counting along each row from the south-west
      const gridOf = (i: number) => {
        const gi = Math.min(GRID_ACROSS - 1, Math.max(0, Math.floor((data[i * FIELDS] - e0) / TREE_GRID)))
        const gj = Math.min(GRID_ACROSS - 1, Math.max(0, Math.floor((data[i * FIELDS + 1] - n0) / TREE_GRID)))
        return gi + gj * GRID_ACROSS
      }
      // The square's grid of soundings: only the points that have trees by them. The greater
      // piece holds them, and both pieces stand by them.
      const spots = new Int16Array(across * across).fill(-1)
      const points: Stood[] = []
      for (const list of pieces)
        for (const i of list) {
          const g = gridOf(i)
          const [gi, gj] = [g % GRID_ACROSS, Math.floor(g / GRID_ACROSS)]
          for (const spot of [gi + gj * across, gi + 1 + gj * across, gi + (gj + 1) * across, gi + 1 + (gj + 1) * across]) {
            if (spots[spot] >= 0) continue
            spots[spot] = points.length
            points.push({ ...stoodAt(e0 + (spot % across) * TREE_GRID, n0 + Math.floor(spot / across) * TREE_GRID, ground), spot })
          }
        }
      const made: Patch[] = []
      pieces.forEach((unsorted, which) => {
        if (!unsorted.length) return
        const list = [...unsorted].sort((a, b) => gridOf(a) - gridOf(b))
        const shape = shapes[which]
        const mesh = new THREE.InstancedMesh(shape, material, list.length)
        const runs = new Int32Array(GRID_ACROSS * GRID_ACROSS + 1)
        const own = new Float32Array(list.length)
        const frac = new Float32Array(list.length * 2)
        list.forEach((i, k) => {
          const [e, n, h, r] = [data[i * FIELDS], data[i * FIELDS + 1], data[i * FIELDS + 2], data[i * FIELDS + 3]]
          const g = gridOf(i)
          runs[g + 1] = k + 1
          own[k] = ground(e, n) - TREE_SUNK
          frac[k * 2] = Math.min(1, Math.max(0, (e - e0) / TREE_GRID - (g % GRID_ACROSS)))
          frac[k * 2 + 1] = Math.min(1, Math.max(0, (n - n0) / TREE_GRID - Math.floor(g / GRID_ACROSS)))
          m.makeScale(r, h, r).setPosition(e, own[k], -n)
          mesh.setMatrixAt(k, m)
          mesh.setColorAt(k, colour.setRGB(data[i * FIELDS + 4], data[i * FIELDS + 5], data[i * FIELDS + 6], THREE.SRGBColorSpace))
        })
        // (a grid square with no trees begins where the one before it ended)
        for (let g = 1; g < runs.length; g++) runs[g] = Math.max(runs[g], runs[g - 1])
        mesh.computeBoundingSphere()
        // each tree goes up or down to stand on Google's ground: allow for that in what counts as in view
        mesh.boundingSphere!.radius += LIFT_LIMIT
        mesh.matrixAutoUpdate = false
        this.group.add(mesh)
        made.push({
          mesh,
          centre: [(ce + 0.5) * TREE_CELL, (cn + 0.5) * TREE_CELL],
          samples: few(list, JUDGED_BY).map((i) => [data[i * FIELDS], data[i * FIELDS + 1], data[i * FIELDS + 2]]),
          seen: [],
          next: 0,
          checked: -Infinity,
          cell: key,
          stood: [],
          level: 0,
          urgent: [],
          trees: { points, spots, runs, own, frac },
        })
        this.triangles += (shape.index!.count / 3) * list.length
      })
      const lead = made.reduce((best, p) => ((best.mesh as THREE.InstancedMesh).count >= (p.mesh as THREE.InstancedMesh).count ? best : p))
      lead.stood = points
      lead.drawn = made
      lead.rough = 0
      this.patches.push(...made)
    }
    this.trees = count
  }

  private addBuildings(list: number[][], ground: Ground) {
    const cells = new Map<string, Builder>()
    const members = new Map<string, [number, number, number][]>()
    const stood = new Map<string, Stood[]>()
    const stone = new THREE.Color(0x6f6a60)
    const roof = new THREE.Color()
    const wall = new THREE.Color()
    for (const [e, n, de, dn, length, width, eaveH, ridgeH, r, g, b] of list) {
      const key = `${Math.floor(e / BUILDING_CELL)},${Math.floor(n / BUILDING_CELL)}`
      let out = cells.get(key)
      if (!out) cells.set(key, (out = new Builder()))
      members.set(key, [...(members.get(key) ?? []), [e, n, eaveH]])
      // Stood by the ground a little way out from its long wall, not under its middle: where
      // Google's ground has the house in it too, as a lump or as a house, the middle is its
      // roof, and the sim's house was put on top of Google's (a quarter of Crosland Moor's).
      const out2 = width / 2 + STAND_CLEAR
      const mine = stoodAt(e - dn * out2, n + de * out2, ground)
      mine.start = out.positions.length / 3
      stood.set(key, [...(stood.get(key) ?? []), mine])

      roof.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
      // walls: mostly local stone, pulled towards the roof colour so pale caravans stay pale
      wall.copy(stone).lerp(roof, 0.45)

      // corners, going round: along = the long side, across = the short side
      const [ae, an] = [(de * length) / 2, (dn * length) / 2]
      const [ce, cn] = [(-dn * width) / 2, (de * width) / 2]
      const flat: [number, number][] = [
        [e - ae - ce, n - an - cn],
        [e + ae - ce, n + an - cn],
        [e + ae + ce, n + an + cn],
        [e - ae + ce, n - an + cn],
      ]
      const heights = flat.map(([x, y]) => ground(x, y))
      const base = Math.min(...heights) - 0.4 // sunk in, so there is no gap on the downhill side
      const floor = heights.reduce((a, h) => a + h, 0) / 4
      const eave = floor + eaveH
      const ridge = floor + Math.max(ridgeH, eaveH)
      const low = flat.map(([x, y]) => new THREE.Vector3(x, base, -y))
      const top = flat.map(([x, y]) => new THREE.Vector3(x, eave, -y))

      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4
        out.quad(low[i], low[j], top[j], top[i], wall)
      }
      if (ridge - eave < 0.3) {
        out.quad(top[0], top[1], top[2], top[3], roof)
      } else {
        // ridge runs along the length, above the middle of the short sides
        const r0 = new THREE.Vector3(e - ae, ridge, -(n - an))
        const r1 = new THREE.Vector3(e + ae, ridge, -(n + an))
        out.quad(top[0], top[1], r1, r0, roof)
        out.quad(top[2], top[3], r0, r1, roof)
        out.triangle(top[3], top[0], r0, wall)
        out.triangle(top[1], top[2], r1, wall)
      }
      mine.count = out.positions.length / 3 - mine.start
    }
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
    for (const [key, b] of cells) {
      const mesh = new THREE.Mesh(b.geometry(), material)
      // each building goes up or down to stand on Google's ground: allow for that in what counts as in view
      mesh.geometry.boundingSphere!.radius += LIFT_LIMIT
      mesh.matrixAutoUpdate = false
      this.group.add(mesh)
      const [ce, cn] = key.split(',').map(Number)
      // judged by its houses, not its sheds: a shed is too low to say whether Google's ground stands up at it
      const all = members.get(key) ?? []
      const houses = all.filter((m) => m[2] >= HOUSE_M)
      this.patches.push({
        mesh,
        centre: [(ce + 0.5) * BUILDING_CELL, (cn + 0.5) * BUILDING_CELL],
        samples: few(houses.length >= ENOUGH ? houses : all, JUDGED_BY),
        seen: [],
        next: 0,
        checked: -Infinity,
        cell: key,
        stood: stood.get(key) ?? [],
        level: 0,
        urgent: [],
        base: (mesh.geometry.attributes.position.array as Float32Array).slice(),
      })
      this.triangles += b.indices.length / 3
    }
    this.buildings = list.length
  }
}

const stoodAt = (e: number, n: number, ground: Ground): Stood => ({ e, n, own: ground(e, n), start: 0, count: 0, lift: 0, at: -Infinity, has: false, urgent: false })

/** Everything in a square is to be stood on Google's ground at once. */
function all(p: Patch) {
  p.urgent = p.stood.map((_, i) => i)
  p.fresh = p.stood.length
  for (const s of p.stood) {
    s.urgent = true
    s.from = undefined
  }
}

/** How far a point is from a runway, metres: from the nearest point of the line between its ends. */
function toRunway(at: [number, number], ends: [number, number][] | number[][]): number {
  const [a, z] = ends
  const [de, dn] = [z[0] - a[0], z[1] - a[1]]
  const along = Math.max(0, Math.min(1, ((at[0] - a[0]) * de + (at[1] - a[1]) * dn) / Math.max(1e-6, de * de + dn * dn)))
  return Math.hypot(at[0] - (a[0] + de * along), at[1] - (a[1] + dn * along))
}

/** Collects flat-shaded faces; each face is lit by how squarely it faces the sun. */
class Builder {
  positions: number[] = []
  colours: number[] = []
  indices: number[] = []

  private face(points: THREE.Vector3[], colour: THREE.Color) {
    const normal = new THREE.Vector3().crossVectors(points[1].clone().sub(points[0]), points[2].clone().sub(points[0])).normalize()
    // faces may be wound either way; light them as if seen from outside (the side facing up or outwards)
    const lit = Math.abs(normal.dot(SUN))
    const shade = 0.55 + 0.45 * lit + (Math.abs(normal.y) > 0.3 ? 0.08 : 0)
    const base = this.positions.length / 3
    for (const p of points) {
      this.positions.push(p.x, p.y, p.z)
      this.colours.push(colour.r * shade, colour.g * shade, colour.b * shade)
    }
    return base
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: THREE.Color) {
    const i = this.face([a, b, c, d], colour)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }

  triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, colour: THREE.Color) {
    const i = this.face([a, b, c], colour)
    this.indices.push(i, i + 1, i + 2)
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3))
    geo.setIndex(this.indices)
    geo.computeBoundingSphere()
    return geo
  }
}

/**
 * One tree, 1 unit tall with a crown 1 unit in radius; each tree scales it to its own size.
 * A lumpy ball on a short trunk, lighter on the sunny side and darker underneath.
 */
function treeShape(detail: 0 | 1, crownWidth: number, crownHalfHeight: number, crownCentre: number): THREE.BufferGeometry {
  const positions: number[] = []
  const colours: number[] = []
  const indices: number[] = []

  const ball = new THREE.IcosahedronGeometry(1, detail)
  const p = ball.getAttribute('position')
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    // the same point always gets the same bump, so shared corners stay joined
    const bump = 0.86 + 0.28 * Math.abs(Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719) * 43758.5453 % 1)
    const lit = 0.5 + 0.5 * Math.max(0, v.dot(SUN))
    const shade = (0.62 + 0.38 * lit) * (0.8 + 0.2 * (v.y * 0.5 + 0.5)) * 1.15
    positions.push(v.x * bump * crownWidth, crownCentre + v.y * bump * crownHalfHeight, v.z * bump * crownWidth)
    colours.push(shade, shade, shade)
    indices.push(i)
  }

  // trunk: a thin four-sided post up into the crown
  const top = crownCentre - crownHalfHeight * 0.5
  const w = 0.07
  const start = positions.length / 3
  const corners = [
    [-w, -w],
    [w, -w],
    [w, w],
    [-w, w],
  ]
  for (const [x, z] of corners) {
    positions.push(x, 0, z, x, top, z)
    colours.push(0.42, 0.34, 0.27, 0.42, 0.34, 0.27)
  }
  for (let i = 0; i < 4; i++) {
    const a = start + i * 2
    const b = start + ((i + 1) % 4) * 2
    indices.push(a, b, a + 1, b, b + 1, a + 1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  geo.setIndex(indices)
  return geo
}
