import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Pack } from './scenery'
import { findMast, MAST_REACH, MAST_STEP, type Sounded, standAgain, standAt, standsOn } from './googleMatch.ts'
import { type Look, parkedFlexwing, parkedThreeAxis } from './parked.ts'

// One-off things near an airfield that are worth having as landmarks: wind turbines, which
// also show the wind, and aircraft standing outside at a museum. tools/bake_objects.py finds
// them in OpenStreetMap and writes features.json. They are a few hundred triangles each.
// Aircraft parked beside a strip are here too: those come from the airfield's own file, by
// way of the pack (`parked`), and are drawn by src/parked.ts.

type Point = [number, number]

interface FeatureFile {
  turbines: { at: Point; hubM: number; rotorM: number; surveyed: boolean }[]
  aircraft: { name: string; model: string; outline: Point[] }[]
}

type Ground = (e: number, n: number) => number

/**
 * A turbine's blades are a metre or so wide, which a mile off is less than one pixel of the
 * headset: the eye picks out a real one turning at that distance, but a drawn one flickers
 * or is not there. So far-off blades are drawn wider than life, just enough to stay this
 * wide to the eye (radians), and never more than `WIDEST` times their true width. Close to,
 * they are their true shape.
 */
const BLADE_SEEN = 0.0012
const WIDEST = 4
/** A blade's width half-way along, as a share of its length (see `addTurbine`). */
const BLADE_WIDTH = 0.062

/** How many times wider than life to draw the blades of a rotor of this radius from this far away, metres. */
export function bladeWidening(distance: number, radius: number): number {
  return Math.min(WIDEST, Math.max(1, (BLADE_SEEN * distance) / (BLADE_WIDTH * radius)))
}

const TOWER = new THREE.MeshLambertMaterial({ color: 0xe9ecee })
const BLADE = new THREE.MeshLambertMaterial({ color: 0xf6f7f8 })
/** Roughly how each type on show is painted; anything else is pale grey. */
const PAINT: [RegExp, number, number][] = [
  [/vulcan/i, 0x6d7767, 0x596353],
  [/comet/i, 0xf0f0ee, 0xb5202a],
  [/concorde/i, 0xf4f4f2, 0x24346e],
]

/** Google's ground is searched for a turbine's own mast when the aircraft is within this far, on tiles no wider than this, metres. */
const HUNT_WITHIN = 1600
const HUNT_ACROSS = 100
/** A turbine on Google's own mast is stood by the ground this far either side of it, metres. */
const MAST_CLEAR = 8

type Sounding = (e: number, n: number) => Sounded | null

interface Standing {
  thing: THREE.Object3D
  e: number
  n: number
  own: number
  /** The width of the tile it was last stood on, metres. */
  across: number
  /** True when Google's ground has changed under it since it was stood. */
  urgent?: boolean
  /** Which piece of Google's ground it was last stood on. */
  on?: number
  /** For a turbine that has been moved onto Google's own mast: where that stands, east and north. */
  mast?: Point
  /** True for a turbine: it is stood by the ground either side of it, in case Google's own mast is where it stands. */
  slim?: boolean
}

interface Turbine {
  head: THREE.Group
  rotor: THREE.Group
  blades: THREE.Mesh
  at: THREE.Vector3
  radius: number
  whole: THREE.Group
  /** Where the map has it. */
  e: number
  n: number
  hub: number
  stands: Standing
  /** The width of the tile it stood on when Google's ground was last searched for its mast, metres. */
  hunted: number
}

export class Features {
  readonly group = new THREE.Group()
  triangles = 0
  private turbines: Turbine[] = []
  /** The turbine Google's ground is being searched round for a mast of its own, and what has been sounded so far. */
  private hunt: { of: Turbine; heights: (number | null)[]; across: number } | null = null
  private sinceHunt = 0
  /** Everything that stands on the ground, with where it stands, the sim's own height there, and the tile it was last stood on. */
  private standing: Standing[] = []
  private sinceStood = Infinity

  /**
   * Stand everything on another surface, such as Google's ground, whose height differs
   * from the sim's by a few metres here and there; or, with null, back on the sim's own.
   * Each stands on that surface as it is drawn now, and is stood again when it changes
   * there (`groundChanged`). `e` and `n` are where the aircraft is.
   */
  standOn(surface: Sounding | null, dt: number, e = 0, n = 0) {
    if (!surface) {
      for (const s of this.standing) {
        s.thing.position.y = s.own
        s.across = Infinity
        s.urgent = false
        s.mast = undefined
        s.on = undefined
      }
      for (const t of this.turbines) {
        t.whole.position.set(t.e, t.stands.own, -t.n)
        t.whole.scale.setScalar(1)
        t.hunted = Infinity
      }
      this.hunt = null
      this.sinceStood = Infinity
      return
    }
    if (!this.standing.length) return
    // Google's ground has changed under something: stand it again at once, the nearest first
    let next: Standing | null = null
    let least = Infinity
    for (const s of this.standing) {
      const away = s.urgent ? (s.e - e) ** 2 + (s.n - n) ** 2 : Infinity
      if (away < least) {
        least = away
        next = s
      }
    }
    if (next) return this.stand(next, surface)
    if (this.findMasts(surface, dt, e, n)) return
    // Otherwise one at a time, each of them every five seconds or so, in case a change was
    // missed. (All of them used to be read in the one frame: thirty soundings at once where
    // there is a wind farm.)
    this.sinceStood += dt
    if (this.sinceStood < Math.max(0.1, 5 / this.standing.length)) return
    this.sinceStood = 0
    this.nextStood = (this.nextStood + 1) % this.standing.length
    this.stand(this.standing[this.nextStood], surface)
  }

  /**
   * Google's ground has changed between these easts and northings: what stands there is
   * stood on it again. (Each used to be settled for good by its first reading from a fine
   * tile, and was left in the air or in the ground when a coarse one came back.)
   */
  groundChanged(e0: number, e1: number, n0: number, n1: number, piece: number, inView = true, across = 0, settled = true) {
    // (not what already stands on this piece, nor for a coarser piece out of view)
    for (const s of this.standing) if (s.e >= e0 && s.e <= e1 && s.n >= n0 && s.n <= n1 && standAgain(s.on, piece, inView, across, s.across, settled)) s.urgent = true
    // a search for a mast that the change runs through is begun again: half of it would be of
    // one tile and half of another, a mast in neither, and the turbine marked as searched
    const of = this.hunt?.of
    if (of && of.e + MAST_REACH >= e0 && of.e - MAST_REACH <= e1 && of.n + MAST_REACH >= n0 && of.n - MAST_REACH <= n1) this.hunt = null
  }

  /** Stand one thing on Google's ground as it is drawn now. */
  private stand(s: Standing, surface: Sounding) {
    s.urgent = false
    let there: Sounded | null
    if (s.slim) {
      // Not on top of Google's own mast, if it has one: the ground either side. (Sounded
      // where it stands, a turbine that Google has too was stood on the top of Google's.)
      const [e, n] = s.mast ?? [s.e, s.n]
      const sides = [surface(e + MAST_CLEAR, n), surface(e - MAST_CLEAR, n)].filter((r) => r !== null)
      there = sides.length ? { height: avg(sides.map((r) => r.height)), across: Math.min(...sides.map((r) => r.across)), shown: sides.every((r) => r.shown), settled: sides.every((r) => r.settled), piece: sides[0].piece } : null
    } else there = surface(s.e, s.n)
    // only on ground in view, or finer than it has, and not on a tile that has not loaded properly yet (`standsOn`)
    if (!standsOn(there, s.own, s.across)) return
    s.across = there.across
    s.on = there.piece
    s.thing.position.y = s.own + standAt(there.height - s.own)
  }
  private nextStood = 0

  /**
   * Where Google's ground has a turbine's mast in it, move the sim's turbine onto it (see
   * `findMast`). The nearest turbine within a mile that stands on a fine tile is searched
   * round, twenty soundings a second, each once for each fineness of tile. True if a
   * sounding was made, so that no other is made in the same frame.
   */
  private findMasts(surface: Sounding, dt: number, e: number, n: number): boolean {
    this.sinceHunt += dt
    if (this.sinceHunt < 0.05) return false
    const side = (2 * MAST_REACH) / MAST_STEP + 1
    if (!this.hunt) {
      let nearest = HUNT_WITHIN
      for (const t of this.turbines) {
        const away = Math.hypot(t.e - e, t.n - n)
        // (Google's tiles show a mast once they are down to a few tens of metres across)
        if (away > nearest || t.stands.mast || t.stands.across > HUNT_ACROSS || t.stands.across > t.hunted * 0.6) continue
        nearest = away
        this.hunt = { of: t, heights: [], across: t.stands.across }
      }
      if (!this.hunt) return false
    }
    this.sinceHunt = 0
    const { of, heights } = this.hunt
    const i = heights.length
    const there = surface(of.e + ((i % side) - (side - 1) / 2) * MAST_STEP, of.n + (Math.floor(i / side) - (side - 1) / 2) * MAST_STEP)
    heights.push(there ? there.height : null)
    if (heights.length < side * side) return true
    of.hunted = this.hunt.across
    this.hunt = null
    const mast = findMast(heights, side, MAST_STEP, of.hub)
    if (!mast) return true
    of.whole.position.set(of.e + mast.east, mast.ground, -(of.n + mast.north))
    // as tall as Google's, within reason: its top may be a blade caught pointing up
    of.whole.scale.setScalar(Math.max(0.75, Math.min(1.35, mast.tall / of.hub)))
    of.stands.mast = [of.e + mast.east, of.n + mast.north]
    return true
  }

  static async load(base: string, pack: Pack, ground: Ground): Promise<Features | null> {
    const parked = pack.parked ?? []
    const res = pack.features ? await fetch(`${base}/${pack.features}`) : null
    const file = res?.ok ? ((await res.json()) as FeatureFile) : null
    if (!file && !parked.length) return null
    const made = new Features()
    for (const t of file?.turbines ?? []) made.addTurbine(t.at, t.hubM, t.rotorM, ground)
    for (const a of file?.aircraft ?? []) made.addAircraft(a.name || a.model, a.outline, ground)
    parked.forEach((p, i) => made.addParked(p.position, p.heading, i, ground, p.kind, p.look))
    made.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry
      if (g) made.triangles += (g.index ? g.index.count : g.attributes.position.count) / 3
    })
    return made
  }

  /**
   * Turn each turbine into the wind and spin it. The wind is the way the air is moving, m/s.
   * `eye` is where it is seen from, in the world's own axes: far-off blades are drawn wider.
   */
  update(dt: number, wind: { e: number; n: number }, eye?: THREE.Vector3) {
    const speed = Math.hypot(wind.e, wind.n)
    for (const t of this.turbines) {
      if (eye) t.blades.morphTargetInfluences![0] = bladeWidening(eye.distanceTo(t.at), t.radius) - 1
      // the rotor is at the front of the head, and the front faces where the wind comes from
      if (speed > 0.3) t.head.rotation.y = Math.atan2(-wind.e, wind.n)
      // blade tips run at about six times the wind, up to 60 m/s; below a light breeze it stands still
      const tip = speed < 2 ? 0 : Math.min(6 * speed, 60)
      t.rotor.rotation.z += (tip / t.radius) * dt
    }
  }

  private addTurbine(at: Point, hub: number, rotor: number, ground: Ground) {
    const radius = rotor / 2
    const whole = new THREE.Group()
    whole.position.set(at[0], ground(at[0], at[1]), -at[1])
    const stands: Standing = { thing: whole, e: at[0], n: at[1], own: whole.position.y, across: Infinity, slim: true }
    this.standing.push(stands)
    const foot = Math.max(0.35, hub * 0.028)
    whole.add(new THREE.Mesh(new THREE.CylinderGeometry(foot * 0.55, foot, hub, 10).translate(0, hub / 2, 0), TOWER))

    const head = new THREE.Group()
    head.position.y = hub
    const long = Math.max(1.6, rotor * 0.13)
    head.add(new THREE.Mesh(new THREE.BoxGeometry(long * 0.42, long * 0.42, long).translate(0, 0, -long * 0.2), TOWER))
    const spin = new THREE.Group()
    spin.position.z = long * 0.36
    // The rotor twice over: as it is, and with blades twice as wide. Drawn somewhere between
    // (or beyond) the two according to how far off it is seen from: see `bladeWidening`.
    const rotorOf = (wider: number) => {
      const blade = new THREE.CylinderGeometry(radius * 0.012, radius * 0.05, radius, 5).scale(wider, 1, 0.3 * wider).translate(0, radius / 2, 0)
      const parts = [new THREE.SphereGeometry(long * 0.2, 10, 8).toNonIndexed() as THREE.BufferGeometry]
      for (let i = 0; i < 3; i++) parts.push(blade.clone().rotateZ((i * 2 * Math.PI) / 3).toNonIndexed())
      return mergeGeometries(parts)!
    }
    const shape = rotorOf(1)
    shape.morphAttributes.position = [rotorOf(2).attributes.position]
    const blades = new THREE.Mesh(shape, BLADE)
    blades.updateMorphTargets()
    spin.add(blades)
    head.add(spin)
    whole.add(head)
    this.group.add(whole)
    this.turbines.push({ head, rotor: spin, blades, at: whole.position, radius, whole, e: at[0], n: at[1], hub, stands, hunted: Infinity })
  }

  /**
   * An aircraft standing beside the strip, its nose pointing `heading` degrees from north.
   * `which` picks a flexwing's colours where its `look` does not say.
   */
  private addParked(at: Point, heading: number, which: number, ground: Ground, kind?: string, look?: Look) {
    const craft = kind === 'threeAxis' ? parkedThreeAxis(look) : parkedFlexwing(which, look)
    craft.position.set(at[0], ground(at[0], at[1]), -at[1])
    // the model's nose is towards -z, which is north
    craft.rotation.y = (-heading * Math.PI) / 180
    this.standing.push({ thing: craft, e: at[0], n: at[1], own: craft.position.y, across: Infinity })
    this.group.add(craft)
  }

  /**
   * An aircraft built from its outline as drawn on the map, seen from above: that outline as
   * a slab for the wings and tail, a body along the middle, a fin, and three legs. Enough
   * to tell a Vulcan from a Comet from the circuit; not a model to walk round.
   */
  private addAircraft(name: string, outline: Point[], ground: Ground) {
    const pts = outline.length > 3 && same(outline[0], outline[outline.length - 1]) ? outline.slice(0, -1) : outline
    if (pts.length < 5) return
    // the long axis of the outline is the body
    const mean: Point = [avg(pts.map((p) => p[0])), avg(pts.map((p) => p[1]))]
    let sxx = 0
    let sxy = 0
    let syy = 0
    for (const [e, n] of pts) {
      sxx += (e - mean[0]) ** 2
      sxy += (e - mean[0]) * (n - mean[1])
      syy += (n - mean[1]) ** 2
    }
    const lie = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    let ahead: Point = [Math.cos(lie), Math.sin(lie)]
    const alongOf = (p: Point) => (p[0] - mean[0]) * ahead[0] + (p[1] - mean[1]) * ahead[1]
    const lo = Math.min(...pts.map(alongOf))
    const hi = Math.max(...pts.map(alongOf))
    // Most of an aircraft's area (wings, tailplane) is behind its middle, so the nose is the
    // end further from the middle of the area.
    const [ce, cn] = areaCentre(pts)
    const centreAlong = alongOf([ce, cn])
    if (hi - centreAlong < centreAlong - lo) ahead = [-ahead[0], -ahead[1]]
    const left: Point = [-ahead[1], ahead[0]]
    const middle: Point = [mean[0] + (Math.cos(lie) * (lo + hi)) / 2, mean[1] + (Math.sin(lie) * (lo + hi)) / 2]
    const local = pts.map((p): Point => [(p[0] - middle[0]) * ahead[0] + (p[1] - middle[1]) * ahead[1], (p[0] - middle[0]) * left[0] + (p[1] - middle[1]) * left[1]])
    const length = hi - lo
    const span = Math.max(...local.map((p) => p[1])) - Math.min(...local.map((p) => p[1]))
    if (length < 6 || length > 90) return

    const known = PAINT.find(([re]) => re.test(name))
    const body = known?.[1] ?? 0xd9dcde
    const trim = known?.[2] ?? 0x8f979c
    const paint = new THREE.MeshLambertMaterial({ color: body, side: THREE.DoubleSide })
    const paintTrim = new THREE.MeshLambertMaterial({ color: trim, side: THREE.DoubleSide })
    const craft = new THREE.Group()
    const wingHeight = length * 0.085
    const thick = Math.max(0.3, length * 0.012)

    // wings and tailplane: the outline itself, laid flat
    const shape = new THREE.Shape(local.map((p) => new THREE.Vector2(p[0], p[1])))
    craft.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, wingHeight, 0), paint))
    // body: as wide as the outline is at the nose end, roughly a tenth of the length
    const r = length * 0.048
    craft.add(new THREE.Mesh(new THREE.CapsuleGeometry(r, length * 0.94 - 2 * r, 5, 12).rotateZ(Math.PI / 2).translate(0, wingHeight + r * 0.45, 0), paint))
    // fin, at the tail
    const fin = new THREE.Shape([new THREE.Vector2(-length * 0.49, 0), new THREE.Vector2(-length * 0.28, 0), new THREE.Vector2(-length * 0.43, length * 0.2), new THREE.Vector2(-length * 0.49, length * 0.2)])
    craft.add(new THREE.Mesh(new THREE.ExtrudeGeometry(fin, { depth: thick, bevelEnabled: false }).translate(0, wingHeight + r * 1.2, -thick / 2), paintTrim))
    // legs: one under the nose, one under each wing
    const leg = (x: number, z: number) => new THREE.CylinderGeometry(0.16, 0.16, wingHeight, 6).translate(x, wingHeight / 2, z).toNonIndexed()
    craft.add(new THREE.Mesh(mergeGeometries([leg(length * 0.36, 0), leg(-length * 0.04, span * 0.11), leg(-length * 0.04, -span * 0.11)])!, paintTrim))

    craft.position.set(middle[0], ground(middle[0], middle[1]), -middle[1])
    this.standing.push({ thing: craft, e: middle[0], n: middle[1], own: craft.position.y, across: Infinity })
    // local +x (the nose) to point the way the aircraft does
    craft.rotation.y = Math.atan2(ahead[1], ahead[0])
    this.group.add(craft)
  }
}

const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const same = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01

/** The middle of the area inside an outline. */
function areaCentre(pts: Point[]): Point {
  let area = 0
  let e = 0
  let n = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const cross = a[0] * b[1] - b[0] * a[1]
    area += cross
    e += (a[0] + b[0]) * cross
    n += (a[1] + b[1]) * cross
  }
  return Math.abs(area) < 1e-6 ? [avg(pts.map((p) => p[0])), avg(pts.map((p) => p[1]))] : [e / (3 * area), n / (3 * area)]
}
