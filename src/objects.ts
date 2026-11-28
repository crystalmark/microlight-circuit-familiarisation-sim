import * as THREE from 'three'
import type { BarrierKind, Pack } from './scenery'

// Things that stand up from the ground near the airfield: windsocks, walls,
// fences and hedges placed by hand on the map page. They give you something
// to judge height and speed against close to the ground.
// World axes: x = east, y = up, z = south.

type Point = [number, number]
type Ground = (e: number, n: number) => number
export type Placed = Pick<Pack, 'windsocks' | 'barriers'>

const KT = 0.514444

export class AirfieldObjects {
  readonly group = new THREE.Group()
  private socks: Windsock[] = []
  private readonly ground: Ground

  constructor(ground: Ground) {
    this.ground = ground
  }

  /** Replace everything with what the pack says. */
  set(placed: Placed) {
    for (const child of [...this.group.children]) {
      this.group.remove(child)
      child.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
      })
    }
    this.socks = (placed.windsocks ?? []).map((w) => {
      const [e, n] = w.position
      const sock = new Windsock(w.heightM)
      sock.group.position.set(e, this.ground(e, n), -n)
      this.group.add(sock.group)
      return sock
    })
    const barriers = placed.barriers ?? []
    if (barriers.length) this.group.add(buildBarriers(barriers, this.ground))
  }

  update(timeS: number, wind: { e: number; n: number }) {
    for (const sock of this.socks) sock.update(timeS, wind)
  }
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
  private heading = 0

  constructor(heightM: number) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, heightM, 10), new THREE.MeshBasicMaterial({ color: 0xcfd4d8 }))
    pole.position.y = heightM / 2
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

  update(t: number, wind: { e: number; n: number }) {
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

class Builder {
  positions: number[] = []
  colours: number[] = []
  indices: number[] = []

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: THREE.Color, shade: number) {
    const base = this.positions.length / 3
    for (const v of [a, b, c, d]) {
      this.positions.push(v.x, v.y, v.z)
      this.colours.push(colour.r * shade, colour.g * shade, colour.b * shade)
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
function ribbon(b: Builder, path: Point[], ground: Ground, style: Style, halfWidth: number, from: number, to: number, seed: number) {
  let rnd = seed
  const rand = () => ((rnd = (rnd * 1664525 + 1013904223) >>> 0) / 4294967296)
  const section = path.map((p, i) => {
    const prev = path[Math.max(0, i - 1)]
    const next = path[Math.min(path.length - 1, i + 1)]
    const len = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1
    const [ae, an] = [(-(next[1] - prev[1]) / len) * halfWidth, ((next[0] - prev[0]) / len) * halfWidth]
    const y = ground(p[0], p[1])
    const at = (side: number, h: number) => new THREE.Vector3(p[0] + ae * side, y + h, -(p[1] + an * side))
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

function buildBarriers(barriers: NonNullable<Pack['barriers']>, ground: Ground): THREE.Mesh {
  const b = new Builder()
  barriers.forEach((barrier, index) => {
    if (barrier.points.length < 2) return
    const style = STYLES[barrier.kind]
    const h = barrier.heightM
    if (barrier.kind === 'fence') {
      // posts every 2.5 m, with a top rail and a middle rail between them
      const posts = resample(barrier.points, 2.5)
      for (const [e, n] of posts) {
        ribbon(b, [[e - 0.045, n], [e + 0.045, n]], ground, style, 0.045, -0.3, h, index)
      }
      const path = resample(barrier.points, 2.5)
      ribbon(b, path, ground, style, style.halfWidth, h * 0.88, h * 0.88 + 0.07, index + 1)
      ribbon(b, path, ground, style, style.halfWidth, h * 0.45, h * 0.45 + 0.07, index + 2)
    } else {
      // sunk a little into the ground so there are no gaps on a slope
      ribbon(b, resample(barrier.points, 2), ground, style, style.halfWidth, -0.4, h, index * 7 + 1)
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colours, 3))
  geo.setIndex(b.indices)
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
}
