import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { box, Kit, strut, tube, V } from './trikeParts.ts'
import { HANG, sailPoint } from './wingShape.ts'

// Aircraft standing on the ground, for airfields where others are parked beside the strip.
// A flexwing is the sim's own wing and trike drawn plainly, about a thousand triangles, in
// one of a handful of colour schemes; a three-axis is a plain high-wing microlight. They are
// something to see from the circuit and to taxi past, not models to sit in. Every flexwing
// shares the same shapes: only the colours differ, whether a cover is over the trike, and
// whether the wing is level or parked with a tip on the ground.
// An airfield's file can say how each one looks (`look`), so that a line-up can be made to
// match the aircraft that really stood there.

/** How one parked aircraft looks. Colours are written "#rrggbb". Anything left out is taken from its colour scheme. */
export interface Look {
  /** The top of the sail (a three-axis: its wing and tail). */
  top?: string
  /** The leading edge of the sail. */
  edge?: string
  /** The underside of the sail. */
  under?: string
  /** The pod and the wheel spats (a three-axis: its body). */
  pod?: string
  /** A faired mast, as some trikes have, in this colour. Left out, the mast is a bare tube. */
  mast?: string
  /** Small fins standing on the wing tips, as some wings have, in this colour. */
  fins?: string
  /** A cover over the trike, in this colour. */
  cover?: string
  /** Parked with this wing tip resting on the ground, as flexwings are left in a wind. */
  tipDown?: 'left' | 'right'
}

/** How far the pilot's eyes, which the sim's own aircraft is measured from, are above the ground when it stands on its wheels, metres. */
const EYES_UP = 1.3
/** Stations along each half of the sail, and points across each surface: far fewer than the aircraft you fly. */
const ALONG = 8
const ACROSS = 4
/** Parked with the bar pulled in a little: the keel a couple of degrees nose-up, not the ten of level flight. */
const KEEL_UP = (2 * Math.PI) / 180
/** No two stand quite level: how far each leans to one side, degrees. */
const LEAN = [-3, 2, 0, 4, -2, 3, -4, 1]

/** A lowered wing tip stops this far above the ground, metres. */
const TIP_CLEAR = 0.12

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
 * The sail, in the wing's own axes, as three lots of triangles: the top surface behind the
 * leading edge, the leading edge, and the underside behind it, so that each can have its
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
  const edge = strips(ACROSS - 1, ACROSS + 1)
  g.addGroup(0, upper, 0)
  g.addGroup(upper, edge, 1)
  g.addGroup(upper + edge, strips(ACROSS + 1, ring - 1), 2)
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
  /** A cover fitted over the trike, from the nose of the pod to behind the seats. */
  cover: THREE.BufferGeometry
  /** A fairing round the mast, broad at the foot, in the trike's own axes. */
  fairing: THREE.BufferGeometry
  /** A fin on each wing tip, in the wing's own axes. */
  fins: THREE.BufferGeometry
  /** How far the wing rolls before a tip is on the ground, radians. */
  tipDown: number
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
  const cloth = sail()
  const cover = drape()
  // the fairing: a flattened cone from the foot of the mast to the hang point
  const foot = up(0, -0.92, 0.88)
  const along = hang.clone().sub(foot)
  const across = V(1, 0, 0)
  const fairing = new THREE.CylinderGeometry(0.22, 0.5, along.length(), 8, 1)
    .scale(0.09, 1, 0.5)
    .applyMatrix4(new THREE.Matrix4().makeBasis(across, along.clone().normalize(), across.clone().cross(along).normalize()).setPosition(foot.clone().add(hang).multiplyScalar(0.5)))
  // the fins: a thin upright plate just inboard of each tip, leaning back a little
  const tip = sailPoint(0.96, 0.5, true)
  const fins = mergeGeometries([-1, 1].map((side) => box(V(side * tip.x, tip.y + 0.24, tip.z + 0.08), 0.03, 0.52, 0.5, 0.3)))!
  return { sail: cloth, shade: outline(), cover, fairing, fins, tipDown: rollToGround(cloth), frame, trike }
}

/** How far the wing has to roll about the hang point for its tip to rest just clear of the ground, radians. */
function rollToGround(cloth: THREE.BufferGeometry): number {
  const at = cloth.attributes.position
  const hangUp = HANG.y + EYES_UP
  const lowest = (roll: number) => {
    let low = Infinity
    for (let i = 0; i < at.count; i++) {
      // the keel tipped up first, then the roll, as the wing itself is turned below
      const y = at.getY(i) * Math.cos(KEEL_UP) - at.getZ(i) * Math.sin(KEEL_UP)
      low = Math.min(low, hangUp + at.getX(i) * Math.sin(roll) + y * Math.cos(roll))
    }
    return low
  }
  let level = 0
  let over = Math.PI / 2
  for (let i = 0; i < 24; i++) {
    const mid = (level + over) / 2
    if (lowest(mid) > TIP_CLEAR) level = mid
    else over = mid
  }
  return level
}

/**
 * A fitted cover: cloth pulled over the pod and the seats, low over the nose and highest at
 * the seat backs, with its hem hanging at about axle height so the wheels show under it.
 * Each row is one hoop of the cloth: how far back it is, its half-width, and the height of
 * its top and of its hem, metres. The mast comes up through it.
 */
const HOOPS: [number, number, number, number][] = [
  [-1.9, 0.07, 0.6, 0.5],
  [-1.62, 0.32, 0.85, 0.32],
  [-1.1, 0.47, 0.98, 0.27],
  [-0.5, 0.5, 1.03, 0.26],
  [0.0, 0.5, 1.17, 0.26],
  [0.45, 0.5, 1.36, 0.26],
  [0.78, 0.47, 1.3, 0.28],
  [1.02, 0.4, 0.98, 0.33],
  [1.14, 0.1, 0.62, 0.48],
]
function drape(): THREE.BufferGeometry {
  const round = 10
  const positions: number[] = []
  for (const [z, half, top, hem] of HOOPS) {
    for (let k = 0; k <= round; k++) {
      // from the hem on one side, over the top, to the hem on the other: squarer than a half-circle,
      // as cloth hangs with nearly upright sides and rounded shoulders
      const t = (Math.PI * k) / round
      const c = Math.cos(t)
      positions.push(half * Math.sign(c) * Math.abs(c) ** 0.45, hem + (top - hem) * Math.sin(t) ** 0.55, z)
    }
  }
  const index: number[] = []
  for (let i = 0; i < HOOPS.length - 1; i++) {
    for (let k = 0; k < round; k++) {
      const a = i * (round + 1) + k
      index.push(a, a + 1, a + round + 1, a + 1, a + round + 2, a + round + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

const covers = new Map<number, THREE.Material>()
/** Plain cloth for a cover: seen from underneath too, where the hem lifts clear of the trike. */
function clothOf(hex: number): THREE.Material {
  let m = covers.get(hex)
  if (!m) covers.set(hex, (m = new THREE.MeshLambertMaterial({ color: hex, side: THREE.DoubleSide })))
  return m
}

/** A colour written "#rrggbb" as a number, or `otherwise` if it is not given or not one. */
function hue(written: string | undefined, otherwise: number): number {
  return written && /^#[0-9a-f]{6}$/i.test(written) ? parseInt(written.slice(1), 16) : otherwise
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
 * `look` overrides any of that for one aircraft.
 */
export function parkedFlexwing(which: number, look: Look = {}): THREE.Group {
  shapes ??= build()
  const [top, trim] = SCHEMES[((which % SCHEMES.length) + SCHEMES.length) % SCHEMES.length]
  const paint = colour(hue(look.pod, trim))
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
  // turning this way lowers the left tip: left and right are the pilot's own
  wing.rotation.z = look.tipDown ? (look.tipDown === 'left' ? 1 : -1) * shapes.tipDown : (LEAN[((which % LEAN.length) + LEAN.length) % LEAN.length] * Math.PI) / 180
  wing.add(new THREE.Mesh(shapes.sail, [colour(hue(look.top, top), true), colour(hue(look.edge, trim), true), colour(hue(look.under, trim), true)]))
  dressed(shapes.frame, wing)
  if (look.fins) wing.add(new THREE.Mesh(shapes.fins, colour(hue(look.fins, top))))
  craft.add(wing)
  if (look.mast) craft.add(new THREE.Mesh(shapes.fairing, colour(hue(look.mast, trim))))
  if (look.cover) craft.add(new THREE.Mesh(shapes.cover, clothOf(hue(look.cover, 0x8a8f96))))

  // the dark patch under the wing. The sim casts no shadows, and from the circuit it is the
  // shadow as much as the wing that says something is standing there.
  const shade = new THREE.Mesh(shapes.shade, SHADE)
  shade.position.set(HANG.x, 0.05, HANG.z)
  shade.renderOrder = 1
  craft.add(shade)
  return craft
}

/**
 * A parked three-axis microlight: a high wing on struts over a two-seat cabin, a tail on a
 * slim rear body, and three wheels in spats. It stands on its wheels at the group's origin
 * with its nose towards -z. `look.pod` is the colour of the body, `look.top` of the wing and tail.
 */
export function parkedThreeAxis(look: Look = {}): THREE.Group {
  const body = colour(hue(look.pod, 0xf1ead6))
  const wings = colour(hue(look.top, 0xf4f4f0))
  const glass = colour(0x2a3340)
  const k = new Kit()
  // cabin, and the body tapering back to the tail
  k.add(body, new THREE.SphereGeometry(1, 14, 10).scale(0.58, 0.62, 1.55).translate(0, 1.02, -0.35))
  k.add(body, new THREE.CylinderGeometry(0.44, 0.09, 3.7, 10).rotateX(Math.PI / 2).translate(0, 1.16, 2.25))
  k.add(glass, new THREE.SphereGeometry(1, 12, 8).scale(0.56, 0.4, 0.8).translate(0, 1.27, -0.82))
  // the wing and its struts
  const span = 9.4
  k.add(wings, box(V(0, 1.86, -0.25), span, 0.1, 1.3))
  for (const side of [-1, 1]) {
    k.add(ALLOY, strut(V(side * 0.5, 0.62, -0.55), V(side * 2.5, 1.82, -0.6), 0.09, 0.03, 6))
    k.add(ALLOY, strut(V(side * 0.5, 0.62, 0.1), V(side * 2.5, 1.82, 0.15), 0.09, 0.03, 6))
  }
  // tailplane, and a fin raked back
  k.add(wings, box(V(0, 1.22, 3.85), 2.9, 0.06, 0.85))
  const fin = new THREE.BoxGeometry(0.06, 1.15, 0.95)
  const at = fin.attributes.position
  for (let i = 0; i < at.count; i++) {
    const up = at.getY(i) + 0.575
    // narrower and further back towards the top
    at.setZ(i, at.getZ(i) * (1 - 0.35 * (up / 1.15)) + 0.45 * (up / 1.15))
  }
  fin.computeVertexNormals()
  k.add(wings, fin.translate(0, 1.22 + 0.575, 3.75))
  // wheels: one under the nose, two under the cabin
  const legs: [number, number][] = [[0, -1.45], [-0.82, 0.25], [0.82, 0.25]]
  for (const [x, z] of legs) {
    k.add(BLACK, wheel(V(x, 0.18, z), 0.18, 0.11))
    k.add(wings, new THREE.SphereGeometry(1, 8, 6).scale(0.085, 0.2, 0.4).translate(x, 0.22, z + 0.03))
    k.add(ALLOY, tube(V(x, 0.2, z), V(x * 0.45, 0.6, z === -1.45 ? -1.3 : 0.05), 0.03, 6))
  }
  // propeller on the nose, standing still
  for (let i = 0; i < 3; i++) k.add(BLACK, new THREE.BoxGeometry(0.1, 0.78, 0.012).translate(0, 0.44, 0).rotateZ(0.4 + (i * 2 * Math.PI) / 3).translate(0, 1.0, -1.93))
  k.add(BLACK, new THREE.SphereGeometry(1, 8, 6).scale(0.08, 0.08, 0.13).translate(0, 1.0, -1.9))
  const craft = new THREE.Group()
  k.into(craft)

  // the dark patch under the wing, as under a flexwing
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(span, 1.3).rotateX(-Math.PI / 2), SHADE)
  shade.position.set(0, 0.05, -0.25)
  shade.renderOrder = 1
  craft.add(shade)
  return craft
}
