import * as THREE from 'three'
import { buildRunwaySurface } from './runwaySurface.ts'
import type { BarrierKind, Pack } from './scenery'
import { CARRY_WITHIN, carriedBy, carriedOver, type Sounded, standAgain, standAt, standsOn } from './googleMatch.ts'

// Things that stand up from the ground near the airfield: windsocks, walls,
// fences and hedges placed by hand on the map page. They give you something
// to judge height and speed against close to the ground.
// World axes: x = east, y = up, z = south.

type Point = [number, number]
type Ground = (e: number, n: number) => number
/** Another surface to stand things on, such as Google's ground: its height at a point and how big the tile there is. */
type Surface = (e: number, n: number) => Sounded | null
/** What to stand on the ground. Giving the runways as well puts white markers down their edges. */
export type Placed = Pick<Pack, 'windsocks' | 'barriers' | 'signs'> & { runways?: Pack['runways'] }

/**
 * A place something stands, about a metre across. Everything built there shares it: the
 * sim's own ground height there, and how far it has since been raised or lowered to meet
 * another surface.
 */
interface Footing {
  e: number
  n: number
  own: number
  lift: number
  read: boolean
  /** True when the other surface has changed here since it was read: it is read again before its turn. */
  urgent: boolean
  /** Which piece of the other surface it was last stood on, and how wide that is, metres. */
  on?: number
  across?: number
  /** While it waits: the piece whose coming into view it waits on. */
  due?: number
  /** While it waits with a neighbour's reading carried over to it: how far it was raised before that. */
  before?: number
  /**
   * While it waits: how far off the neighbour was whose reading has been carried over to it
   * (`carriedOver`), metres squared. Infinity when none has been.
   */
  from: number
}

const KT = 0.514444
/** Once each place has been read, this many are read again each second, in case a change was missed. */
const LATER_A_SECOND = 10
/**
 * Places where the other surface has just changed are read up to this many a frame, the
 * nearest first, for no longer than this many milliseconds (a sounding takes a twentieth
 * of a millisecond on a laptop and several times that in a headset; a long runway has two
 * or three thousand places).
 */
const URGENT_A_FRAME = 8
const URGENT_MS = 0.8
/** A windsock's pole is drawn no thinner to the eye than this (radians), or it cannot be seen from the circuit: the sock hangs in the air. */
const POLE_SEEN = 0.0012
const POLE_WIDTH = 0.085

export class AirfieldObjects {
  readonly group = new THREE.Group()
  private socks: Windsock[] = []
  private readonly ground: Ground
  /** Where everything stands, and for walls and fences which footing each corner of the mesh belongs to. */
  private footings: Footing[] = []
  private sockFootings: Footing[] = []
  /** How many footings, the first ones, are a windsock's or a sign's. */
  private singles = 0
  /** Signs, each with the footing it stands on. */
  private signs: { board: THREE.Group; footing: Footing }[] = []
  /** Meshes that follow the ground: walls, fences and markers as one, and each runway's surface. */
  private standing: { mesh: THREE.Mesh; base: Float32Array; footing: Uint32Array }[] = []
  private next = 0
  private rounds = 0
  private owed = 0
  private middle: Point = [0, 0]
  /** The footings whose ground has changed since they were read. */
  private urgent: number[] = []
  /** The oblong on the map that holds every footing: east to east, north to north. */
  private reach = [0, 0, 0, 0]

  constructor(ground: Ground) {
    this.ground = ground
  }

  /**
   * Replace everything with what the pack says. `show` can leave out the markers down the
   * runways' edges, or the runways' own surfaces (so that they keep the photo's).
   */
  set(placed: Placed, show: { markers?: boolean; surfaces?: boolean } = {}) {
    for (const child of [...this.group.children]) {
      this.group.remove(child)
      child.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
      })
    }
    this.footings = []
    this.standing = []
    this.urgent = []
    this.next = 0
    this.rounds = 0
    const footingAt = (e: number, n: number): number => {
      this.footings.push({ e, n, own: this.ground(e, n), lift: 0, read: false, urgent: false, from: Infinity })
      return this.footings.length - 1
    }
    this.socks = (placed.windsocks ?? []).map((w) => {
      const [e, n] = w.position
      const sock = new Windsock(w.heightM)
      sock.group.position.set(e, this.ground(e, n), -n)
      this.group.add(sock.group)
      return sock
    })
    this.sockFootings = (placed.windsocks ?? []).map((w) => this.footings[footingAt(w.position[0], w.position[1])])
    this.signs = (placed.signs ?? []).map((s) => {
      const [e, n] = s.position
      const board = signBoard(s.text, s.kind)
      board.position.set(e, this.ground(e, n), -n)
      // the board is built facing south (+z): turn it to face the way it is given
      board.rotation.y = Math.PI - (s.facing * Math.PI) / 180
      this.group.add(board)
      return { board, footing: this.footings[footingAt(e, n)] }
    })
    this.singles = this.footings.length
    const barriers = placed.barriers ?? []
    const runways = placed.runways ?? []
    const marked = show.markers === false ? [] : runways
    if (barriers.length || marked.length) {
      // one footing for each metre or so of wall or fence
      const known = new Map<string, number>()
      const built = buildBarriers(barriers, marked, this.ground, (e, n) => {
        const key = `${Math.round(e)},${Math.round(n)}`
        let id = known.get(key)
        if (id === undefined) known.set(key, (id = footingAt(e, n)))
        return id
      })
      // they move up and down with the ground they are stood on, so do not judge what is in view by where they began
      built.mesh.frustumCulled = false
      this.standing.push({ mesh: built.mesh, base: (built.mesh.geometry.attributes.position.array as Float32Array).slice(), footing: built.footing })
      this.group.add(built.mesh)
    }
    // each runway's own surface, drawn over the photo; their footings come last, so that on
    // Google's ground the fences and markers are stood before the long job of the runways
    if (show.surfaces !== false) {
      for (const rw of runways) {
        const built = buildRunwaySurface(rw, this.ground, footingAt)
        if (!built) continue
        this.standing.push({ mesh: built.mesh, base: (built.mesh.geometry.attributes.position.array as Float32Array).slice(), footing: built.footing })
        this.group.add(built.mesh)
      }
    }
    if (this.footings.length) {
      this.middle = [this.footings.reduce((sum, f) => sum + f.e, 0) / this.footings.length, this.footings.reduce((sum, f) => sum + f.n, 0) / this.footings.length]
      this.reach = [Math.min(...this.footings.map((f) => f.e)), Math.max(...this.footings.map((f) => f.e)), Math.min(...this.footings.map((f) => f.n)), Math.max(...this.footings.map((f) => f.n))]
    }
  }

  /**
   * The other surface has changed between these easts and northings (on Google's ground, a
   * tile has taken another's place): whatever stands there is stood on it again before
   * anything else.
   */
  groundChanged(e0: number, e1: number, n0: number, n1: number, piece: number, inView = true, across = 0, settled = true) {
    if (!this.footings.length || e1 < this.reach[0] || e0 > this.reach[1] || n1 < this.reach[2] || n0 > this.reach[3]) return
    this.footings.forEach((f, i) => {
      if (f.e < e0 || f.e > e1 || f.n < n0 || f.n > n1) return
      // (not what already stands on this piece, nor for a coarser piece out of view)
      if (!standAgain(f.on, piece, inView, across, f.across, settled)) return
      // (one already waiting, that a neighbour's reading was carried over to, waits for the
      // next: what was carried was for ground that has now gone too. The ground changes in
      // steps as finer tiles come, and such a one kept the first step's correction only.)
      f.from = Infinity
      f.due = piece
      if (f.urgent) return
      f.urgent = true
      this.urgent.push(i)
    })
  }

  /**
   * Stand everything on another surface, such as Google's ground, whose height differs from
   * the sim's by a few metres here and there; or, with null, back on the sim's own. (Left on
   * the sim's own heights over Google's ground, fences floated in the air where Google's
   * was lower.) Finding the other surface's height is slow, so only a few places are read
   * each frame. `e` and `n` are where the aircraft is: far from the airfield nothing is read.
   *
   * Everything stands on that surface as it is drawn now. Google's ground is not one
   * surface: a coarse tile lies metres off the fine one it stands in for, and with a
   * headset's tile memory full the coarse ones come back. Each place used to keep the
   * height of the finest tile it had ever been read from, and a place read from a fine
   * tile was left for five minutes: the windsock at Oxenhope stood 5 m up in the air over
   * the coarse ground that had come back under it. Now a place is read again as soon as
   * the ground changes there (`groundChanged`), a few a frame, windsocks and signs first
   * and then the nearest; and a slow round, ten a second, catches anything missed. The first
   * time round is eight a frame. However coarse the tile, it is what is drawn, so it is
   * what things stand on: places on tiles wider than 800 m used to be left as they were,
   * and from the downwind leg the windsock stood 13 m above a coarse airfield.
   * `dt` is the frame's length.
   */
  standOn(surface: Surface | null, e = 0, n = 0, dt = 1 / 60) {
    if (!this.footings.length) return
    let moved = false
    if (!surface) {
      for (const f of this.footings) {
        moved ||= f.lift !== 0
        f.lift = 0
        f.read = false
        f.urgent = false
        f.from = Infinity
        f.on = undefined
        f.across = undefined
        f.due = undefined
        f.before = undefined
      }
      this.urgent = []
      this.rounds = 0
      this.owed = 0
    } else {
      if (Math.hypot(e - this.middle[0], n - this.middle[1]) > 4000) return
      /** Reads one. False if there was nothing to stand it on. */
      const read = (f: Footing): boolean => {
        f.urgent = false
        f.from = Infinity
        const carried = f.before
        f.before = undefined
        f.due = undefined
        const there = surface(f.e, f.n)
        if (there) f.read = true
        // Only on ground in view, or finer than it has, and not on a tile that has not loaded
        // properly yet (`standsOn`). Otherwise it is left as it was (and what a neighbour
        // passed on to it meanwhile is taken back), and is read when something comes into view there.
        if (!standsOn(there, f.own, f.across)) {
          if (carried !== undefined && carried !== f.lift) {
            f.lift = carried
            moved = true
          }
          return false
        }
        f.on = there.piece
        f.across = there.across
        const lift = standAt(there.height - f.own)
        if (Math.abs(lift - f.lift) > 0.02) {
          f.lift = lift
          moved = true
        }
        return true
      }
      const began = performance.now()
      for (let k = 0; k < URGENT_A_FRAME && this.urgent.length && (k === 0 || performance.now() - began < URGENT_MS); k++) {
        // Windsocks and signs have the first footings. After them, the nearest that no
        // neighbour's reading has been carried over to yet, which takes the readings across
        // the whole airfield in the first few frames; and then the nearest of the rest.
        let pick = 0
        let least = Infinity
        for (let i = 0; i < this.urgent.length && least > 0; i++) {
          const f = this.footings[this.urgent[i]]
          const away = this.urgent[i] < this.singles ? 0 : (f.e - e) ** 2 + (f.n - n) ** 2 + (f.from < Infinity ? 1e12 : 0)
          if (away < least) {
            least = away
            pick = i
          }
        }
        const f = this.footings[this.urgent[pick]]
        this.urgent[pick] = this.urgent[this.urgent.length - 1]
        this.urgent.pop()
        const stoodOn = f.on
        // (where it last stood for itself, not where a neighbour's reading has put it meanwhile)
        const was = f.before ?? f.lift
        if (!read(f)) continue
        // what it found is passed on to the neighbours still waiting that have had nothing from a nearer one (`carriedOver`)
        for (const i of this.urgent) {
          const g = this.footings[i]
          const off = (g.e - f.e) ** 2 + (g.n - f.n) ** 2
          if (off > CARRY_WITHIN ** 2 || off >= g.from) continue
          // (only to one never yet stood, or one that stood on the same piece as this did
          // and waits on the same piece: one that waits because the piece next door came
          // into view stands on other ground, and was moved by it for a moment, in plain sight)
          if (g.on !== undefined && (g.due !== f.on || g.on !== stoodOn)) continue
          g.from = off
          // one never stood goes as high as this one; one that has been is moved by as much as this was (`carriedBy`)
          const lift = g.on === undefined ? carriedOver(g.lift, f.lift) : carriedBy(g.before ?? g.lift, f.lift - was)
          if (lift === g.lift) continue
          g.before ??= g.lift
          g.lift = lift
          moved = true
        }
      }
      // the first time round, eight a frame; after that a few a second
      this.owed = this.rounds === 0 ? 8 : Math.min(1, this.owed + dt * LATER_A_SECOND)
      for (; this.owed >= 1; this.owed -= 1) {
        const f = this.footings[this.next]
        this.next = (this.next + 1) % this.footings.length
        if (this.next === 0) this.rounds++
        // (one waiting in the queue above is read from there)
        if (!f.urgent) read(f)
      }
    }
    if (!moved) return
    this.socks.forEach((sock, i) => (sock.group.position.y = this.sockFootings[i].own + this.sockFootings[i].lift))
    for (const { board, footing } of this.signs) board.position.y = footing.own + footing.lift
    for (const { mesh, base, footing } of this.standing) {
      const at = mesh.geometry.attributes.position as THREE.BufferAttribute
      for (let v = 0; v < footing.length; v++) at.setY(v, base[v * 3 + 1] + this.footings[footing[v]].lift)
      at.needsUpdate = true
    }
  }

  update(timeS: number, wind: { e: number; n: number }, eye?: THREE.Vector3) {
    for (const sock of this.socks) sock.update(timeS, wind, eye)
  }
}

// ----------------------------------------------------------------- signs

/**
 * A taxiway sign: a board on two short legs, the same both sides. A location sign is the
 * name in yellow on black with a yellow line round it; the reporting point is a black C on
 * yellow. Boards are a metre high, about twice life size, so that they can be read from a
 * taxying aircraft in the headset.
 */
function signBoard(text: string, kind: 'location' | 'report'): THREE.Group {
  const tall = 1.0
  const wide = kind === 'report' ? 1.0 : Math.max(1.0, 0.45 + text.length * 0.55)
  const clear = 0.35 // from the ground to the bottom of the board
  const px = 160
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(wide * px)
  canvas.height = Math.round(tall * px)
  const c = canvas.getContext('2d')!
  const yellow = '#ffd21f'
  const black = '#0b0b0c'
  c.fillStyle = kind === 'report' ? yellow : black
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.lineWidth = px * 0.07
  c.strokeStyle = kind === 'report' ? black : yellow
  c.strokeRect(px * 0.06, px * 0.06, canvas.width - px * 0.12, canvas.height - px * 0.12)
  c.fillStyle = kind === 'report' ? black : yellow
  c.font = `800 ${px * 0.66}px system-ui, sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, canvas.width / 2, canvas.height * 0.53, canvas.width - px * 0.3)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  const face = new THREE.MeshBasicMaterial({ map: texture })
  const dark = new THREE.MeshBasicMaterial({ color: 0x24262a })
  const group = new THREE.Group()
  // a thin box for the board's body, with the picture on its front and on its back
  const body = new THREE.Mesh(new THREE.BoxGeometry(wide, tall, 0.12), dark)
  body.position.y = clear + tall / 2
  const front = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), face)
  front.position.set(0, clear + tall / 2, 0.062)
  const back = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), face)
  back.position.set(0, clear + tall / 2, -0.062)
  back.rotation.y = Math.PI
  group.add(body, front, back)
  for (const x of [-wide * 0.32, wide * 0.32]) {
    // legs sunk a little into the ground so there is no gap on a slope
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, clear + 0.4, 0.07), dark)
    leg.position.set(x, (clear - 0.4) / 2, 0)
    group.add(leg)
  }
  return group
}

// ------------------------------------------------------------- windsock

const SEGMENTS = 5
const SEGMENT_LENGTH = 0.42
const MOUTH_RADIUS = 0.26
const TAIL_RADIUS = 0.11

class Windsock {
  readonly group = new THREE.Group()
  private readonly pivot = new THREE.Group()
  private readonly joints: THREE.Group[] = []
  private readonly pole: THREE.Mesh
  private heading = 0

  constructor(heightM: number) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, heightM, 10), new THREE.MeshBasicMaterial({ color: 0xcfd4d8 }))
    pole.position.y = heightM / 2
    this.pole = pole
    this.pivot.position.y = heightM
    this.group.add(pole, this.pivot)

    // the sock is a chain of tapering hoops; each hangs from the one before, so it can droop
    const orange = new THREE.MeshBasicMaterial({ color: 0xff6a13, side: THREE.DoubleSide })
    const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f0, side: THREE.DoubleSide })
    let parent: THREE.Object3D = this.pivot
    for (let i = 0; i < SEGMENTS; i++) {
      const near = MOUTH_RADIUS + ((TAIL_RADIUS - MOUTH_RADIUS) * i) / SEGMENTS
      const far = MOUTH_RADIUS + ((TAIL_RADIUS - MOUTH_RADIUS) * (i + 1)) / SEGMENTS
      const geo = new THREE.CylinderGeometry(far, near, SEGMENT_LENGTH, 14, 1, true)
      geo.rotateZ(-Math.PI / 2) // lie along +x, which the pivot turns downwind
      geo.translate(SEGMENT_LENGTH / 2, 0, 0)
      const joint = new THREE.Group()
      joint.position.x = i === 0 ? 0.05 : SEGMENT_LENGTH
      joint.add(new THREE.Mesh(geo, i % 2 === 0 ? orange : white))
      parent.add(joint)
      parent = joint
      this.joints.push(joint)
    }
  }

  update(t: number, wind: { e: number; n: number }, eye?: THREE.Vector3) {
    if (eye) {
      // from far off the pole is drawn wider than life, or it is thinner than a dot of the headset's screen
      const wider = Math.min(6, Math.max(1, (POLE_SEEN * eye.distanceTo(this.group.position)) / POLE_WIDTH))
      this.pole.scale.set(wider, 1, wider)
    }
    const speed = Math.hypot(wind.e, wind.n)
    const kt = speed / KT
    // fully out at 15 knots, hanging at nothing
    const fill = Math.min(1, kt / 15)
    if (speed > 0.2) this.heading = Math.atan2(wind.n, wind.e)
    const busy = 0.25 + fill // how lively the flapping is
    this.pivot.rotation.y = this.heading + Math.sin(t * 0.6) * 0.07 * busy + Math.sin(t * 1.7) * 0.04 * busy
    const droop = 1.4 - 1.33 * Math.pow(fill, 0.6)
    this.joints.forEach((joint, i) => {
      const flap = Math.sin(t * (3 + kt * 0.35) - i * 0.9) * 0.05 * busy
      joint.rotation.z = -(droop / SEGMENTS) - flap
      joint.rotation.y = Math.sin(t * (2.2 + kt * 0.25) - i * 1.1) * 0.04 * busy
    })
  }
}

// ---------------------------------------------- walls, fences and hedges

interface Style {
  halfWidth: number
  top: THREE.Color
  side: THREE.Color
}

const STYLES: Record<BarrierKind, Style> = {
  wall: { halfWidth: 0.28, top: new THREE.Color(0x8d8a82), side: new THREE.Color(0x6a6862) },
  hedge: { halfWidth: 0.7, top: new THREE.Color(0x4f7a35), side: new THREE.Color(0x35572a) },
  fence: { halfWidth: 0.025, top: new THREE.Color(0x7a6a55), side: new THREE.Color(0x5d5142) },
}

/** A corner of the mesh, and the footing it stands on. */
type Corner = THREE.Vector3 & { footing: number }

class Builder {
  positions: number[] = []
  colours: number[] = []
  indices: number[] = []
  footings: number[] = []

  quad(a: Corner, b: Corner, c: Corner, d: Corner, colour: THREE.Color, shade: number) {
    const base = this.positions.length / 3
    for (const v of [a, b, c, d]) {
      this.positions.push(v.x, v.y, v.z)
      this.colours.push(colour.r * shade, colour.g * shade, colour.b * shade)
      this.footings.push(v.footing)
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
}

/** Break a line into short steps so it can follow the ground. */
function resample(points: Point[], step: number): Point[] {
  const out: Point[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]]
    const pieces = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 0; k < pieces; k++) out.push([a[0] + ((b[0] - a[0]) * k) / pieces, a[1] + ((b[1] - a[1]) * k) / pieces])
  }
  out.push(points[points.length - 1])
  return out
}

/** A long box following the ground: from `from` to `to` metres above it, `halfWidth` either side of the line. */
function ribbon(b: Builder, path: Point[], ground: Ground, footingAt: (e: number, n: number) => number, style: Style, halfWidth: number, from: number, to: number, seed: number) {
  let rnd = seed
  const rand = () => ((rnd = (rnd * 1664525 + 1013904223) >>> 0) / 4294967296)
  const section = path.map((p, i) => {
    const prev = path[Math.max(0, i - 1)]
    const next = path[Math.min(path.length - 1, i + 1)]
    const len = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1
    const [ae, an] = [(-(next[1] - prev[1]) / len) * halfWidth, ((next[0] - prev[0]) / len) * halfWidth]
    const y = ground(p[0], p[1])
    const footing = footingAt(p[0], p[1])
    const at = (side: number, h: number): Corner => Object.assign(new THREE.Vector3(p[0] + ae * side, y + h, -(p[1] + an * side)), { footing })
    return { lb: at(1, from), lt: at(1, to), rt: at(-1, to), rb: at(-1, from) }
  })
  for (let i = 0; i < section.length - 1; i++) {
    const [s, e] = [section[i], section[i + 1]]
    const vary = 0.9 + rand() * 0.2 // slight change of tone from one stretch to the next
    b.quad(s.lb, s.lt, e.lt, e.lb, style.side, vary * 1.08)
    b.quad(s.lt, s.rt, e.rt, e.lt, style.top, vary)
    b.quad(s.rt, s.rb, e.rb, e.rt, style.side, vary * 0.85)
  }
  const [first, last] = [section[0], section[section.length - 1]]
  b.quad(first.lb, first.lt, first.rt, first.rb, style.side, 0.95)
  b.quad(last.lb, last.lt, last.rt, last.rb, style.side, 0.95)
}

/** How far apart the white markers down a runway's edges are, metres, and how far outside the edge they sit. */
export const MARKER_EVERY_M = 20
const MARKER_OUTSIDE_M = 0.5
const MARKER: Style = { halfWidth: 0.2, top: new THREE.Color(0xf6f6f2), side: new THREE.Color(0xd9d9d2) }

/**
 * White markers down both edges of each runway: low boxes a metre long, 40 cm wide and 30 cm
 * high, like the tent markers many grass strips have. They are the same size and the same
 * distance apart everywhere, so how big they look, how far apart they seem and how fast they
 * go by say how high you are and how fast you are coming down, right to the ground.
 */
function edgeMarkers(b: Builder, runways: NonNullable<Pack['runways']>, ground: Ground, footingAt: (e: number, n: number) => number) {
  runways.forEach((rw, index) => {
    const [a, z] = rw.ends
    const length = Math.hypot(z[0] - a[0], z[1] - a[1])
    if (length < 1) return
    const along: Point = [(z[0] - a[0]) / length, (z[1] - a[1]) / length]
    const out = rw.widthM / 2 + MARKER_OUTSIDE_M
    // evenly spaced, with one at each end
    const gaps = Math.max(1, Math.round(length / MARKER_EVERY_M))
    for (let i = 0; i <= gaps; i++) {
      const d = (i / gaps) * length
      for (const side of [-1, 1]) {
        const e = a[0] + along[0] * d + along[1] * out * side
        const n = a[1] + along[1] * d - along[0] * out * side
        ribbon(b, [[e - along[0] * 0.5, n - along[1] * 0.5], [e + along[0] * 0.5, n + along[1] * 0.5]], ground, footingAt, MARKER, MARKER.halfWidth, -0.15, 0.3, index * 131 + i * 2 + side)
      }
    }
  })
}

function buildBarriers(
  barriers: NonNullable<Pack['barriers']>,
  runways: NonNullable<Pack['runways']>,
  ground: Ground,
  footingAt: (e: number, n: number) => number,
): { mesh: THREE.Mesh; footing: Uint32Array } {
  const b = new Builder()
  edgeMarkers(b, runways, ground, footingAt)
  barriers.forEach((barrier, index) => {
    if (barrier.points.length < 2) return
    const style = STYLES[barrier.kind]
    const h = barrier.heightM
    if (barrier.kind === 'fence') {
      // posts every 2.5 m, with a top rail and a middle rail between them
      const posts = resample(barrier.points, 2.5)
      for (const [e, n] of posts) {
        ribbon(b, [[e - 0.045, n], [e + 0.045, n]], ground, footingAt, style, 0.045, -0.3, h, index)
      }
      const path = resample(barrier.points, 2.5)
      ribbon(b, path, ground, footingAt, style, style.halfWidth, h * 0.88, h * 0.88 + 0.07, index + 1)
      ribbon(b, path, ground, footingAt, style, style.halfWidth, h * 0.45, h * 0.45 + 0.07, index + 2)
    } else {
      // sunk a little into the ground so there are no gaps on a slope
      ribbon(b, resample(barrier.points, 2), ground, footingAt, style, style.halfWidth, -0.4, h, index * 7 + 1)
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colours, 3))
  geo.setIndex(b.indices)
  return { mesh: new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })), footing: Uint32Array.from(b.footings) }
}
