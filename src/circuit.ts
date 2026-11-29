// The circuit for a runway, and the overhead join into it: where each goes over the ground
// and how high it is at each point. Kept free of graphics so it can be checked by the
// tests and shared by the sky markers, the moving map and the map page.
//
// Positions are metres east/north of the pack centre. Heights are metres above the runway.

export type Hand = 'left' | 'right'
export type Leg = 'overhead' | 'deadside' | 'join' | 'upwind' | 'crosswind' | 'downwind' | 'base' | 'final'
/** The kinds of guidance that can be shown for a runway direction. */
export type GuidanceKind = 'circuit' | 'overhead-join'
type Point = [number, number]

/** What is saved with a runway: the circuit height, and which way the turns go for each landing direction. */
export interface CircuitSetting {
  heightFt: number
  /** Keyed by runway number, for example { "06": "right", "24": "left" }. */
  hand: Record<string, Hand>
}

/**
 * A circuit that is not the plain rectangle: one an airfield publishes, drawn to keep clear
 * of houses and other places not to be flown over. It belongs to one landing direction.
 */
export interface Pattern {
  /** The runway number it is for, for example "29". */
  runway: string
  hand: Hand
  heightFt: number
  /**
   * The corners of the circuit over the ground, in the order flown, from after the far end
   * of the runway to the turn onto final: metres east and north of the pack centre.
   */
  corners: Point[]
  /** Not below this height above the runway at the turn onto final, feet. */
  finalTurnMinFt?: number
  /** False where the textbook overhead join should not be offered for this runway. */
  overheadJoin?: boolean
  /** Who or what it is for, for example "Flexwings". */
  note?: string
}

export interface RunwayLike {
  name: string
  ends: [Point, Point]
  circuit?: CircuitSetting
}

/** One way of using a runway: taking off and landing from `from` towards `to`. */
export interface Direction {
  /** The runway number flown, for example "29". */
  number: string
  from: Point
  to: Point
  /** Degrees true. */
  heading: number
  hand: Hand
  heightFt: number
  /** True when the hand or height was not given, and the usual left-hand at 1,000 ft is assumed. */
  assumed: boolean
  /** The airfield's own circuit for this direction, where it has one. */
  pattern?: Pattern
  /** The height an overhead join arrives at, feet above the runway, where the airfield gives one. */
  joinFt?: number
  /**
   * How far out on the dead side the descent from the overhead may go, metres from the
   * runway, where something is in the way (at East Fortune, the railway). The height is
   * then lost going round an oval inside that limit, as many times as it takes.
   */
  deadsideMaxM?: number
}

/** The height an overhead join arrives at for this direction: the airfield's own figure, or 1,000 ft above the circuit. */
export const overheadFt = (d: Direction) => (d.joinFt && d.joinFt > d.heightFt ? d.joinFt : d.heightFt + OVERHEAD_ABOVE_FT)

export interface CircuitPoint {
  e: number
  n: number
  /** Metres above the runway. */
  aal: number
  leg: Leg
  /** Metres flown from the start of the take-off roll. */
  along: number
}

/** Where nothing is published, circuits are left-hand; 1,000 ft is the commonest height. */
export const DEFAULT_HEIGHT_FT = 1000
const FT = 0.3048
/** How far the circuit reaches beyond each end of the runway, and how far out the downwind leg is, per foot of height. */
const REACH_PER_FT = 1.0
const WIDTH_PER_FT = 1.2
/** Climbing at about 950 ft/min at 65 mph; coming down at about 650 ft/min at 65 mph. */
const CLIMB = 0.12
const DESCENT = 0.11
/** An overhead join arrives this far above circuit height. */
export const OVERHEAD_ABOVE_FT = 1000
/** The overhead is flown as a circle of at least this radius: about 10° of bank at 65 mph. */
const ORBIT_RADIUS = 450
/** The descent on the dead side is planned a little gentler than the steepest the aircraft manages. */
const JOIN_DESCENT = 0.1
/** Be level at circuit height this far before crossing the upwind end of the runway. */
const LEVEL_BEFORE_CROSSING = 300

const LEG_NAMES: Record<Leg, string> = {
  overhead: 'OVERHEAD',
  deadside: 'DESCEND DEADSIDE',
  join: 'CROSSWIND JOIN',
  upwind: 'CLIMB OUT',
  crosswind: 'CROSSWIND',
  downwind: 'DOWNWIND',
  base: 'BASE',
  final: 'FINAL',
}
/** What a leg is called, in capitals as it is shown in the sky and on the map. */
export const legName = (leg: Leg) => LEG_NAMES[leg]

const heading = (from: Point, to: Point) => ((Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI + 360) % 360
const numberFor = (deg: number) => String(Math.round(deg / 10) % 36 || 36).padStart(2, '0')

/** The two directions a runway can be used in, each with its number and its circuit. `patterns` are the airfield's own circuits, if it has any. */
export function directions(runway: RunwayLike, patterns: Pattern[] = []): Direction[] {
  const named = runway.name.split('/').map((s) => s.trim())
  return [0, 1].map((end) => {
    const from = runway.ends[end]
    const to = runway.ends[1 - end]
    const h = heading(from, to)
    // use the runway's own number for this direction if it has one, else work it out
    const off = (name: string) => Math.abs(((Number.parseInt(name, 10) * 10 - h + 540) % 360) - 180)
    const own = named.length === 2 && named.every((s) => /^\d{1,2}[LRCG]?$/.test(s)) ? named.reduce((a, b) => (off(a) <= off(b) ? a : b)) : null
    const number = own ?? numberFor(h)
    const pattern = patterns.find((p) => Number.parseInt(p.runway, 10) === Number.parseInt(number, 10) && p.corners.length >= 2)
    if (pattern) return { number, from, to, heading: h, hand: pattern.hand, heightFt: pattern.heightFt, assumed: false, pattern }
    const hand = runway.circuit?.hand?.[number]
    const heightFt = runway.circuit?.heightFt
    return {
      number,
      from,
      to,
      heading: h,
      hand: hand ?? 'left',
      heightFt: heightFt && heightFt > 0 ? heightFt : DEFAULT_HEIGHT_FT,
      assumed: !hand || !(heightFt && heightFt > 0),
    }
  })
}

/** A corner of a pattern, and the leg that is flown from it. `sharp` leaves it uncut. */
interface Corner {
  p: Point
  leg: Leg
  sharp?: boolean
}

/** Walk the corners, cutting each one off with a curve. The first and last are left as they are. */
function rounded(corners: Corner[], radius: number): Corner[] {
  const line: Corner[] = [{ p: corners[0].p, leg: corners[0].leg }]
  for (let i = 1; i < corners.length - 1; i++) {
    const prev = corners[i - 1].p
    const here = corners[i].p
    const next = corners[i + 1].p
    const inLen = Math.hypot(here[0] - prev[0], here[1] - prev[1])
    const outLen = Math.hypot(next[0] - here[0], next[1] - here[1])
    if (corners[i].sharp) {
      line.push({ p: here, leg: corners[i].leg })
      continue
    }
    const r = Math.min(radius, inLen / 2, outLen / 2)
    const a: Point = [here[0] - ((here[0] - prev[0]) / inLen) * r, here[1] - ((here[1] - prev[1]) / inLen) * r]
    const b: Point = [here[0] + ((next[0] - here[0]) / outLen) * r, here[1] + ((next[1] - here[1]) / outLen) * r]
    line.push({ p: a, leg: corners[i - 1].leg })
    for (let k = 1; k < 8; k++) {
      const t = k / 8
      const w = (1 - t) * (1 - t)
      const m = 2 * (1 - t) * t
      line.push({ p: [w * a[0] + m * here[0] + t * t * b[0], w * a[1] + m * here[1] + t * t * b[1]], leg: t < 0.5 ? corners[i - 1].leg : corners[i].leg })
    }
    line.push({ p: b, leg: corners[i].leg })
  }
  const last = corners[corners.length - 1]
  line.push({ p: last.p, leg: last.leg })
  return line
}

/** Points about 15 m apart along a line, each with the distance flown to it. Heights are left at zero. */
function spaced(line: Corner[], startAlong: number): CircuitPoint[] {
  const points: CircuitPoint[] = []
  let along = startAlong
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]
    const b = line[i + 1]
    const seg = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1])
    // two curves that meet leave nothing between them
    if (seg < 1e-6) continue
    const steps = Math.max(1, Math.round(seg / 15))
    for (let k = 0; k < steps; k++) {
      const t = k / steps
      points.push({ e: a.p[0] + (b.p[0] - a.p[0]) * t, n: a.p[1] + (b.p[1] - a.p[1]) * t, aal: 0, leg: a.leg, along: along + seg * t })
    }
    along += seg
  }
  const end = line[line.length - 1]
  points.push({ e: end.p[0], n: end.p[1], aal: 0, leg: end.leg, along })
  return points
}

/**
 * The circuit as a line of points about 15 m apart: along the runway and straight
 * ahead, a turn across, back parallel to the runway, a turn in, and down the approach to
 * the start of the runway again. The corners are rounded.
 */
export function circuitPath(d: Direction): CircuitPoint[] {
  const length = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) || 1
  const u: Point = [(d.to[0] - d.from[0]) / length, (d.to[1] - d.from[1]) / length]
  // to the left of the way you are going; flipped for a right-hand circuit
  const side = d.hand === 'left' ? 1 : -1
  const v: Point = [-u[1] * side, u[0] * side]
  const reach = d.heightFt * REACH_PER_FT
  const width = d.heightFt * WIDTH_PER_FT
  const at = (alongRunway: number, out: number): Point => [d.from[0] + u[0] * alongRunway + v[0] * out, d.from[1] + u[1] * alongRunway + v[1] * out]

  const corners: Corner[] = d.pattern
    ? patternCorners(d)
    : [
        { p: at(0, 0), leg: 'upwind' },
        { p: at(length + reach, 0), leg: 'crosswind' },
        { p: at(length + reach, width), leg: 'downwind' },
        { p: at(-reach, width), leg: 'base' },
        { p: at(-reach, 0), leg: 'final' },
        { p: at(0, 0), leg: 'final' },
      ]

  const points = spaced(rounded(corners, d.pattern ? PATTERN_TURN : Math.min(width * 0.3, 260)), 0)
  const along = points[points.length - 1].along

  // Heights: off the ground part-way down the runway and climbing to circuit height;
  // level; then down the approach to touch down at the start of the runway.
  const liftOff = Math.min(length * 0.4, 120)
  const top = d.heightFt * FT
  for (const p of points) p.aal = Math.max(0, Math.min(top, (p.along - liftOff) * CLIMB, (along - p.along) * DESCENT))
  holdFinalTurn(points, d)
  return points
}

/** The turns of an airfield's own circuit are drawn this wide, metres: about 25° of bank at 65 mph. */
const PATTERN_TURN = 150

/**
 * The corners of an airfield's own circuit, with the legs named. Along the runway and
 * on beyond it is the climb-out; whatever then runs back the other way is downwind; what
 * comes between is crosswind, what follows is base, and the last run in is final.
 */
function patternCorners(d: Direction): Corner[] {
  const length = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) || 1
  const u: Point = [(d.to[0] - d.from[0]) / length, (d.to[1] - d.from[1]) / length]
  const way = [d.from, d.to, ...d.pattern!.corners, d.from]
  // how nearly each stretch runs along the runway (+1) or back along it (-1)
  const run = way.slice(0, -1).map((a, i) => {
    const b = way[i + 1]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return ((b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1]) / len
  })
  const last = run.length - 1
  let upwindTo = 0
  while (upwindTo + 1 < last && run[upwindTo + 1] > 0.7) upwindTo++
  let finalFrom = last
  while (finalFrom - 1 > upwindTo && run[finalFrom - 1] > 0.7) finalFrom--
  let firstDown = -1
  let lastDown = -1
  for (let i = upwindTo + 1; i < finalFrom; i++) {
    if (run[i] >= -0.7) continue
    if (firstDown < 0) firstDown = i
    lastDown = i
  }
  if (firstDown < 0) firstDown = lastDown = Math.floor((upwindTo + 1 + finalFrom) / 2)
  const legOf = (i: number): Leg => (i <= upwindTo ? 'upwind' : i >= finalFrom ? 'final' : i < firstDown ? 'crosswind' : i <= lastDown ? 'downwind' : 'base')
  return way.map((p, i) => ({ p, leg: legOf(Math.min(i, last)), sharp: i === 1 }))
}

/**
 * Where an airfield says the turn onto final must not be below a given height, keep the
 * circuit up until that turn is done and come down from there. If the final is too short
 * to lose that height at the usual rate, the touchdown moves down the runway, by up to half
 * its length, as it does in practice; past that the final is drawn as steep as it has to be.
 */
function holdFinalTurn(points: CircuitPoint[], d: Direction) {
  const least = (d.pattern?.finalTurnMinFt ?? 0) * FT
  const first = points.findIndex((p) => p.leg === 'final')
  if (!(least > 0) || first < 0 || points[first].aal >= least) return
  const turn = points[first].along
  const top = d.heightFt * FT
  const length = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) || 1
  const last = points[points.length - 1]
  const further = Math.min(length / 2, Math.max(0, least / DESCENT - (last.along - turn)))
  for (let run = 15; run < further + 15; run += 15) {
    const t = Math.min(run, further) / length
    points.push({ e: d.from[0] + (d.to[0] - d.from[0]) * t, n: d.from[1] + (d.to[1] - d.from[1]) * t, aal: 0, leg: 'final', along: last.along + Math.min(run, further) })
  }
  const end = points[points.length - 1].along
  for (const p of points) {
    const wanted = p.along >= turn ? (least * (end - p.along)) / (end - turn) : Math.min(top, least + (turn - p.along) * DESCENT)
    p.aal = Math.max(p.aal, Math.min(wanted, top))
  }
}

/** How steep the final of a circuit is, as a gradient (0.11 is about the most with the throttle closed at 65 mph). */
export function finalGradient(path: CircuitPoint[]): number {
  const first = path.findIndex((p) => p.leg === 'final')
  if (first < 0) return 0
  const end = path[path.length - 1]
  return path[first].aal / Math.max(1, end.along - path[first].along)
}

/**
 * The standard overhead join, as a line of points about 15 m apart.
 *
 * - Overhead: a circle over the airfield, 1,000 ft above circuit height, turning the same
 *   way as the circuit. It passes over the start of the runway heading for the dead side,
 *   so wherever you arrive from you can pick it up and follow it round.
 * - Dead side: from over the start of the runway, out on the side away from the circuit,
 *   round and back, coming down to circuit height.
 * - Crosswind join: level at circuit height across the far (upwind) end of the runway, and
 *   on to the downwind leg. Then downwind, base and final as in the circuit.
 */
export function overheadJoinPath(d: Direction): CircuitPoint[] {
  const length = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) || 1
  const u: Point = [(d.to[0] - d.from[0]) / length, (d.to[1] - d.from[1]) / length]
  // out towards the circuit; the dead side is the other way
  const side = d.hand === 'left' ? 1 : -1
  const v: Point = [-u[1] * side, u[0] * side]
  const reach = d.heightFt * REACH_PER_FT
  const width = d.heightFt * WIDTH_PER_FT
  const at = (alongRunway: number, out: number): Point => [d.from[0] + u[0] * alongRunway + v[0] * out, d.from[1] + u[1] * alongRunway + v[1] * out]
  const top = d.heightFt * FT
  const over = overheadFt(d) * FT

  // the overhead: once round a circle centred on the runway, starting and ending over its start
  const radius = Math.max(length / 2, ORBIT_RADIUS)
  const round = 2 * Math.PI * radius
  const steps = Math.ceil(round / 15)
  const points: CircuitPoint[] = []
  for (let i = 0; i < steps; i++) {
    const turn = (i / steps) * 2 * Math.PI
    const [e, n] = at(radius - radius * Math.cos(turn), -radius * Math.sin(turn))
    points.push({ e, n, aal: over, leg: 'overhead', along: (i / steps) * round })
  }

  // Far enough out on the dead side to lose the height on the way round. Where the airfield
  // limits how far out that may be, it goes out to the limit and then round an oval between
  // there and the runway, turning the same way as the circuit, until the height is lost.
  const need = (over - top) / JOIN_DESCENT
  const limited = d.deadsideMaxM !== undefined && d.deadsideMaxM >= 300
  const deep = limited ? d.deadsideMaxM! : Math.min(1500, Math.max(500, (need - length + LEVEL_BEFORE_CROSSING) / 2))
  const near = Math.min(150, deep * 0.25)
  const laps = limited ? Math.max(0, Math.ceil((need - (2 * deep + length - LEVEL_BEFORE_CROSSING)) / (2 * (deep - near) + 2 * length))) : 0
  const corners: Corner[] = [
    { p: at(0, 0), leg: 'deadside' },
    { p: at(0, -deep), leg: 'deadside' },
    { p: at(length, -deep), leg: 'deadside' },
  ]
  for (let lap = 0; lap < laps; lap++) {
    corners.push({ p: at(length, -near), leg: 'deadside' }, { p: at(0, -near), leg: 'deadside' }, { p: at(0, -deep), leg: 'deadside' }, { p: at(length, -deep), leg: 'deadside' })
  }
  const crossing = corners.length
  corners.push(
    { p: at(length, -Math.min(LEVEL_BEFORE_CROSSING, deep - 100)), leg: 'join' },
    { p: at(length, width), leg: 'downwind' },
    { p: at(-reach, width), leg: 'base' },
    { p: at(-reach, 0), leg: 'final' },
    { p: at(0, 0), leg: 'final' },
  )
  if (d.pattern) {
    // the airfield's own circuit from the start of its downwind leg, in place of the rectangle's
    const own = patternCorners(d)
    const from = own.findIndex((c) => c.leg === 'downwind')
    if (from > 0) corners.splice(crossing + 1, corners.length - crossing - 1, ...own.slice(from).map((c) => ({ p: c.p, leg: c.leg })))
  }
  const rest = spaced(rounded(corners, d.pattern ? PATTERN_TURN : Math.min(width * 0.3, 260)), round)
  const levelFrom = rest.find((p) => p.leg === 'join')!.along
  const end = rest[rest.length - 1].along
  for (const p of rest) {
    const down = Math.min(1, (p.along - round) / (levelFrom - round))
    p.aal = Math.max(0, Math.min(over - (over - top) * down, (end - p.along) * DESCENT))
  }
  holdFinalTurn(rest, d)
  return [...points, ...rest]
}

/** The point of a path nearest to a position, counting height as well as distance over the ground. */
export function nearestOnPath(path: CircuitPoint[], e: number, n: number, aal: number): { point: CircuitPoint; distance: number } | null {
  let best: CircuitPoint | null = null
  let least = Infinity
  for (const p of path) {
    const d = (p.e - e) ** 2 + (p.n - n) ** 2 + (p.aal - aal) ** 2
    if (d < least) {
      least = d
      best = p
    }
  }
  return best ? { point: best, distance: Math.sqrt(least) } : null
}

/** A line saying what an overhead join is, for the pilot. */
export function describeJoin(d: Direction): string {
  const ft = (n: number) => n.toLocaleString('en-GB')
  return `runway ${d.number}, overhead at ${ft(overheadFt(d))} ft, down on the dead side to a ${d.hand}-hand circuit at ${ft(d.heightFt)} ft${d.assumed ? ' (assumed)' : ''}`
}

/** A line saying what a circuit is, for the pilot. */
export function describeCircuit(d: Direction): string {
  const own = d.pattern ? `, the airfield's own circuit${d.pattern.note ? ` for ${d.pattern.note.toLowerCase()}` : ''}` : ''
  return `runway ${d.number}, ${d.hand}-hand at ${d.heightFt.toLocaleString('en-GB')} ft${own}${d.assumed ? ' (assumed)' : ''}`
}
