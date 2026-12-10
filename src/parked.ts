import * as THREE from 'three'
import { box, Kit, strut, tube, V } from './trikeParts.ts'
import { HANG, sailPoint } from './wingShape.ts'

// A flexwing standing on the ground, for airfields where others are parked beside the strip:
// the sim's own wing and trike drawn plainly, a few hundred triangles, in one of a handful of
// colour schemes. Something to see from the circuit and to taxi past, not a model to sit in.
// Every one shares the same shapes; only the colours of the sail and the pod differ.

/** How far the pilot's eyes, which the sim's own aircraft is measured from, are above the ground when it stands on its wheels, metres. */
const EYES_UP = 1.3
/** Stations along each half of the sail, and points across each surface: far fewer than the aircraft you fly. */
const ALONG = 8
const ACROSS = 4
/** Parked with the bar pulled in a little: the keel a couple of degrees nose-up, not the ten of level flight. */
const KEEL_UP = (2 * Math.PI) / 180
/** No two stand quite level: how far each leans to one side, degrees. */
const LEAN = [-3, 2, 0, 4, -2, 3, -4, 1]

/** Each scheme: the top of the sail, and the colour of its leading edge, its underside, the pod and the spats. */
const SCHEMES: [number, number][] = [
  [0xf4f4f0, 0x1946c4],
  [0xf4f4f0, 0xc0262d],
  [0xf2f2ee, 0xe8b417],
  [0xf4f4f0, 0x2f8f4e],
  [0xf0f0ec, 0xe0661c],
  [0xf4f4f0, 0x5b3a9c],
  [0xf2f2ee, 0x1f8fa8],
  [0x2b3038, 0xc0262d],
]

const ALLOY = new THREE.MeshLambertMaterial({ color: 0xb4b9bf })
const BLACK = new THREE.MeshLambertMaterial({ color: 0x17191c })
const FABRIC = new THREE.MeshLambertMaterial({ color: 0x22262b })
const ENGINE = new THREE.MeshLambertMaterial({ color: 0x3b3f45 })
/** Stands for the scheme's own colour until an aircraft is made. */
const PAINT = new THREE.MeshLambertMaterial()
const SHADE = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })

/**
 * The sail, in the wing's own axes, as two lots of triangles: the top surface behind the
 * leading edge, and the leading edge with the whole underside, so that each can have its
 * own colour.
 */
function sail(): THREE.BufferGeometry {
  const ring = 2 * ACROSS + 1
  const positions: number[] = []
  for (let i = -ALONG; i <= ALONG; i++) {
    for (let k = 0; k < ring; k++) {
      // round the section: trailing edge, over the top to the leading edge, back underneath
      const top = k <= ACROSS
      const f = top ? 1 - k / ACROSS : (k - ACROSS) / ACROSS
      const p = sailPoint(Math.abs(i) / ALONG, 0.5 - 0.5 * Math.cos(Math.PI * f), top)
      positions.push(Math.sign(i) * p.x, p.y, p.z)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  const index: number[] = []
  const strips = (from: number, to: number) => {
    const start = index.length
    for (let i = 0; i < 2 * ALONG; i++) {
      for (let k = from; k < to; k++) {
        const a = i * ring + k
        index.push(a, a + ring, a + 1, a + 1, a + ring, a + ring + 1)
      }
    }
    return index.length - start
  }
  const upper = strips(0, ACROSS - 1)
  g.addGroup(0, upper, 0)
  g.addGroup(upper, strips(ACROSS - 1, ring - 1), 1)
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** The wing's outline laid flat, for the dark patch on the ground under it. */
function outline(): THREE.BufferGeometry {
  const positions: number[] = []
  const index: number[] = []
  for (let i = -ALONG; i <= ALONG; i++) {
    const eta = Math.abs(i) / ALONG
    const lead = sailPoint(eta, 0, true)
    const trail = sailPoint(eta, 1, true)
    positions.push(Math.sign(i) * lead.x, 0, lead.z, Math.sign(i) * trail.x, 0, trail.z)
  }
  for (let i = 0; i < 2 * ALONG; i++) index.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(index)
  return g
}

/** A plain wheel on a left-right axle. */
const wheel = (centre: THREE.Vector3, radius: number, width: number) => new THREE.CylinderGeometry(radius, radius, width, 14).rotateZ(Math.PI / 2).translate(centre.x, centre.y, centre.z)

interface Shapes {
  sail: THREE.BufferGeometry
  shade: THREE.BufferGeometry
  /** What hangs with the wing, and the trike under it, each as a few meshes joined up by material. */
  frame: THREE.Group
  trike: THREE.Group
}

let shapes: Shapes | null = null

function build(): Shapes {
  // the control frame, in the wing's own axes (the hang point at the origin, the keel along z)
  const w = new Kit()
  const apex = V(0, -0.04, -0.22)
  const barEnd = (side: number) => V(side * 0.68, -1.3, -0.5)
  w.add(ALLOY, tube(V(0, 0, 0.55), V(0, 0, 1.05), 0.022, 6)) // the keel, where it shows behind the sail
  w.add(ALLOY, tube(barEnd(-1), barEnd(1), 0.018, 6))
  for (const side of [-1, 1]) {
    w.add(ALLOY, tube(barEnd(side), apex, 0.022, 6))
    const under = sailPoint(0.5, 0.3, false)
    w.add(ALLOY, tube(barEnd(side), V(side * under.x, under.y, under.z), 0.024, 6)) // wing strut
  }
  const frame = new THREE.Group()
  w.into(frame)

  // the trike, measured from the ground under the middle of it; the nose is towards -z
  const up = (x: number, y: number, z: number) => V(x, y + EYES_UP, z)
  const hang = up(HANG.x, HANG.y, HANG.z)
  const t = new Kit()
  t.add(ALLOY, strut(up(0, -0.92, 0.88), hang, 0.1, 0.05, 6)) // mast
  t.add(ALLOY, tube(up(0, -0.85, -1.25), hang, 0.02, 6)) // front strut
  t.add(BLACK, box(up(0, -1.0, -0.1), 0.06, 0.06, 2.1)) // the base tube, nose to tail
  t.add(PAINT, new THREE.SphereGeometry(1, 12, 8).scale(0.42, 0.34, 1.0).translate(0, EYES_UP - 0.72, -0.8)) // pod
  t.add(FABRIC, box(up(0, -0.62, 0.35), 0.42, 0.5, 0.75, 0.25)) // seats
  t.add(ENGINE, box(up(0, -0.22, 1.28), 0.62, 0.28, 0.42))
  for (const side of [-1, 1]) {
    const centre = up(side * 0.825, -1.1, 0.55)
    t.add(BLACK, wheel(centre, 0.2, 0.11))
    t.add(PAINT, new THREE.SphereGeometry(1, 8, 6).scale(0.085, 0.215, 0.42).translate(centre.x, centre.y + 0.04, centre.z + 0.03)) // spat
    t.add(ALLOY, strut(up(side * 0.03, -1.0, 0.4), up(side * 0.78, -1.08, 0.55), 0.1, 0.035, 6))
  }
  t.add(BLACK, wheel(up(0, -1.12, -1.35), 0.18, 0.1))
  t.add(ALLOY, tube(up(0, -1.12, -1.35), up(0, -0.93, -1.22), 0.03, 6)) // fork
  // propeller: three blades, standing still
  for (let i = 0; i < 3; i++) t.add(BLACK, new THREE.BoxGeometry(0.1, 0.8, 0.012).translate(0, 0.46, 0).rotateZ(0.5 + (i * 2 * Math.PI) / 3).translate(0, EYES_UP - 0.12, 1.72))
  t.add(BLACK, new THREE.SphereGeometry(1, 8, 6).scale(0.07, 0.07, 0.1).translate(0, EYES_UP - 0.12, 1.72)) // spinner
  const trike = new THREE.Group()
  t.into(trike)
  return { sail: sail(), shade: outline(), frame, trike }
}

const cloth = new Map<number, THREE.Material>()
/** One material for each colour, shared by every aircraft that wears it. */
function colour(hex: number, bothSides = false): THREE.Material {
  const key = hex * 2 + (bothSides ? 1 : 0)
  let m = cloth.get(key)
  if (!m) {
    // a sail glows a little from the light coming through it, so its underside is never dull
    m = new THREE.MeshLambertMaterial({ color: hex, ...(bothSides ? { side: THREE.DoubleSide, emissive: hex, emissiveIntensity: 0.3 } : {}) })
    cloth.set(key, m)
  }
  return m
}

/**
 * A parked flexwing, standing on its wheels at the group's origin with its nose towards -z.
 * `which` picks its colours and how it leans: the same number gives the same aircraft.
 */
export function parkedFlexwing(which: number): THREE.Group {
  shapes ??= build()
  const [top, trim] = SCHEMES[((which % SCHEMES.length) + SCHEMES.length) % SCHEMES.length]
  const paint = colour(trim)
  const dressed = (from: THREE.Group, into: THREE.Object3D) => {
    for (const part of from.children as THREE.Mesh[]) into.add(new THREE.Mesh(part.geometry, part.material === PAINT ? paint : part.material))
  }
  const craft = new THREE.Group()
  dressed(shapes.trike, craft)

  // the wing and its control frame, swung about the hang point
  const wing = new THREE.Group()
  wing.position.set(HANG.x, HANG.y + EYES_UP, HANG.z)
  wing.rotation.order = 'ZXY'
  wing.rotation.x = KEEL_UP
  wing.rotation.z = (LEAN[((which % LEAN.length) + LEAN.length) % LEAN.length] * Math.PI) / 180
  wing.add(new THREE.Mesh(shapes.sail, [colour(top, true), colour(trim, true)]))
  dressed(shapes.frame, wing)
  craft.add(wing)

  // the dark patch under the wing. The sim casts no shadows, and from the circuit it is the
  // shadow as much as the wing that says something is standing there.
  const shade = new THREE.Mesh(shapes.shade, SHADE)
  shade.position.set(HANG.x, 0.05, HANG.z)
  shade.renderOrder = 1
  craft.add(shade)
  return craft
}
