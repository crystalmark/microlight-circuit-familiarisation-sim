import * as THREE from 'three'
import { DEFAULT_NEUTRAL, FRONT_STRUT } from './bar'
import { Compass } from './compass'
import { Dashboard } from './dashboard'
import type { Controls, FlightModel } from './sim/flightModel'
import { Kit, V, blob, box, piping, skin, strut, tube, wheel } from './trikeParts'

// The aircraft as seen from the seat: a P&M QuikR. A strutted wing with no kingpost,
// hung from the top of the mast; the control frame and its base bar; the pod, screen
// and instrument panel; wheels with spats; the engine and propeller behind.
//
// Positions are metres from the pilot's eye: x to the right, y up, -z forwards.
// The ground is 1.3 m below the eye when the wheels are on it.
//
// The wing, control frame and wing struts are one rigid piece that swings about the
// hang point, as on the real aircraft: pull the bar in and the whole wing noses down,
// move it left and the wing banks right.

const rad = (deg: number) => (deg * Math.PI) / 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Where the wing hangs from: the top of the mast, above and just behind the pilot's head. */
export const HANG = V(0, 1.0, 0.25)
/** Where the middle of the base bar sits hands-off. */
const BAR_HOME = V(DEFAULT_NEUTRAL.x, DEFAULT_NEUTRAL.y, DEFAULT_NEUTRAL.z)
/** The bar as seen from the hang point. */
const BAR_FROM_HANG = BAR_HOME.clone().sub(HANG)
const BAR_ANGLE = Math.atan2(BAR_FROM_HANG.z, -BAR_FROM_HANG.y)
const HALF_BAR = 0.68
/** How high on the front strut the compass is clamped, metres from the eyes (down is negative). */
const COMPASS_Y = -0.47
/** How far the keel points up at the front with the bar hands-off. */
const INCIDENCE = rad(10)

// ---- the wing

export const HALF_SPAN = 4.2
export const ROOT_CHORD = 2.0
export const TIP_CHORD = 0.55
/** The nose is this far ahead of the hang point, measured along the keel. */
export const NOSE = -1.25
export const SWEEP = Math.tan(rad(25))

/**
 * A point on the sail, in the wing's own axes (hang point at the origin, keel along z).
 * `eta` is 0 at the keel and 1 at the tip; `s` is 0 at the leading edge and 1 at the trailing edge.
 */
function sailPoint(eta: number, s: number, top: boolean): THREE.Vector3 {
  // the tip is rounded off rather than cut square
  const round = eta > 0.9 ? Math.sqrt(1 - 0.8 * ((eta - 0.9) / 0.1) ** 2) : 1
  const chord = (ROOT_CHORD + (TIP_CHORD - ROOT_CHORD) * eta) * round
  const leading = NOSE + SWEEP * HALF_SPAN * eta + (1 - round) * TIP_CHORD * 0.7
  const thickness = 0.12 - 0.05 * eta
  const shape = 5 * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4)
  const camber = 0.25 * s * (1 - s) * (0.75 - s) // a little reflex towards the trailing edge
  const height = (camber + (top ? 1 : -0.45) * thickness * shape) * chord
  // washout: the trailing edge rides higher towards the tips
  const twist = rad(9) * eta ** 1.5
  return V(HALF_SPAN * eta, -0.12 * eta + height + s * chord * Math.sin(twist), leading + s * chord * Math.cos(twist))
}

function sailGeometry(): THREE.BufferGeometry {
  const N = 18 // stations along each half
  const M = 9 // points across each surface
  const ring = 2 * M + 1
  const positions: number[] = []
  const uvs: number[] = []
  const index: number[] = []
  for (let i = -N; i <= N; i++) {
    for (let k = 0; k < ring; k++) {
      // round the section: trailing edge, over the top to the leading edge, back underneath
      const top = k <= M
      const f = top ? 1 - k / M : (k - M) / M
      const p = sailPoint(Math.abs(i) / N, 0.5 - 0.5 * Math.cos(Math.PI * f), top)
      positions.push(Math.sign(i) * p.x, p.y, p.z)
      uvs.push((i + N) / (2 * N), k / (2 * M))
    }
  }
  for (let i = 0; i < 2 * N; i++) {
    for (let k = 0; k < ring - 1; k++) {
      const a = i * ring + k
      index.push(a, a + ring, a + 1, a + 1, a + ring, a + ring + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** The sail's colours: across the picture is tip to tip; the lower half is the top surface, the upper half the underside. */
function sailTexture(anisotropy: number): THREE.CanvasTexture {
  const W = 2048
  const H = 512
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const c = canvas.getContext('2d')!
  const white = '#eef0f1'
  const blue = '#1b3f8f'
  // how far round a surface a given fraction of the chord comes (points bunch at the edges)
  const round = (s: number) => Math.acos(1 - 2 * s) / Math.PI
  const paint = (yLeading: number, yTrailing: number, band: number) => {
    const y = (f: number) => yLeading + (yTrailing - yLeading) * f
    const rect = (f0: number, f1: number, x0 = 0, x1 = W) => c.fillRect(x0, Math.min(y(f0), y(f1)), x1 - x0, Math.abs(y(f1) - y(f0)))
    c.fillStyle = white
    rect(0, 1)
    c.fillStyle = blue
    rect(0, round(band))
    // blue tips
    rect(0, 1, 0, W * 0.06)
    rect(0, 1, W * 0.94, W)
    c.fillStyle = '#7fa3e6'
    rect(round(band), round(band) + 0.012)
    // battens, the keel pocket and the hem of the trailing edge
    c.fillStyle = 'rgba(30, 40, 60, 0.2)'
    for (let b = 1; b <= 11; b++) {
      for (const side of [-1, 1]) rect(0.02, 0.985, W / 2 + side * (b / 11.6) * (W / 2) - 1.5, W / 2 + side * (b / 11.6) * (W / 2) + 1.5)
    }
    c.fillStyle = 'rgba(30, 40, 60, 0.12)'
    rect(0, 1, W / 2 - 7, W / 2 + 7)
    c.fillStyle = 'rgba(30, 40, 60, 0.25)'
    rect(0.975, 1)
  }
  paint(H / 2, H, 0.3) // top surface: v from 0.5 (leading edge) down to 0 (trailing edge)
  paint(H / 2, 0, 0.24) // underside: v from 0.5 up to 1
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return texture
}

// ---- the pod

const POD_NOSE = -1.78
/** The cockpit opening starts here, just in front of the top of the instrument panel. */
const POD_OPEN = -0.86
const SQUARENESS = 2.6

function podSection(z: number) {
  const s = clamp((z - POD_NOSE) / 1.0, 0, 1)
  const k = Math.sqrt(1 - (1 - s) ** 2) // rounds the nose
  const aft = smooth(0, 0.45, z)
  return { w: 0.4 * k * (1 - 0.1 * aft), h: 0.24 * k * (1 - 0.12 * aft), yc: -0.88 + 0.02 * s + 0.03 * aft }
}

/** Height of the pod's skin above a point, as if it had no opening. */
function podTop(x: number, z: number): number {
  const { w, h, yc } = podSection(z)
  return yc + h * Math.max(0, 1 - Math.abs(x / w) ** SQUARENESS) ** (1 / SQUARENESS)
}

function podShell() {
  const stations: number[] = []
  for (let i = 0; i <= 10; i++) stations.push(POD_NOSE + 0.002 + 0.88 * (1 - Math.cos((i / 10) * (Math.PI / 2))))
  stations.push(POD_OPEN, POD_OPEN + 0.001)
  for (let z = -0.8; z <= 0.451; z += 0.0625) stations.push(z)
  const around = 28
  const e = 2 / SQUARENESS
  const rows: THREE.Vector3[][] = []
  const sills: { left: THREE.Vector3; right: THREE.Vector3 }[] = []
  for (const z of stations) {
    const { w, h, yc } = podSection(z)
    // behind the opening the sides stop at the sill; in front the skin goes right over the top
    let reach = Math.PI
    if (z > POD_OPEN) {
      const sill = yc + h - (0.02 + 0.15 * smooth(POD_OPEN, POD_OPEN + 0.85, z))
      const q = (yc - sill) / h
      reach = Math.acos(Math.sign(q) * Math.abs(q) ** (1 / e))
    }
    const row: THREE.Vector3[] = []
    for (let j = 0; j <= around; j++) {
      const a = -reach + (2 * reach * j) / around // 0 = straight down
      row.push(V(w * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e, yc - h * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e, z))
    }
    rows.push(row)
    if (z > POD_OPEN) sills.push({ left: row[0], right: row[around] })
  }
  // the edge of the opening, from the back of one side round the front to the back of the other
  const front = V(0, podTop(0, POD_OPEN), POD_OPEN)
  const rim = [...sills.map((s) => s.left).reverse(), front, ...sills.map((s) => s.right)]
  return { geometry: skin(rows), rim }
}

function windscreen() {
  const R = 0.37
  const FRONT = -1.32
  const SIDE = rad(80)
  const rows: THREE.Vector3[][] = []
  const top: THREE.Vector3[] = []
  for (let i = 0; i <= 6; i++) {
    const t = i / 6
    const row: THREE.Vector3[] = []
    for (let j = 0; j <= 24; j++) {
      const a = -SIDE + (2 * SIDE * j) / 24
      const x = R * Math.sin(a)
      const z = FRONT + R * (1 - Math.cos(a))
      // tallest in the middle, sweeping down to nothing at the sides, and raked back
      const rise = 0.43 * Math.cos((a / SIDE) * (Math.PI / 2)) ** 0.45 * t
      const bulge = 0.03 * Math.sin(Math.PI * t)
      const p = V(x + bulge * Math.sin(a), podTop(x, z) - 0.004 + rise + bulge * 0.3, z + rise * 0.9 - bulge * Math.cos(a))
      row.push(p)
      if (i === 6) top.push(p)
    }
    rows.push(row)
  }
  return { geometry: skin(rows), top }
}

/** A see-through disc for the turning propeller: faint, with a darker ring towards the tips. */
function propDisc(radius: number): THREE.Mesh {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')!
  const g = c.createRadialGradient(128, 128, 8, 128, 128, 128)
  g.addColorStop(0, 'rgba(20, 22, 26, 0.0)')
  g.addColorStop(0.25, 'rgba(20, 22, 26, 0.10)')
  g.addColorStop(0.8, 'rgba(20, 22, 26, 0.16)')
  g.addColorStop(0.93, 'rgba(230, 200, 60, 0.20)')
  g.addColorStop(1, 'rgba(20, 22, 26, 0.0)')
  c.fillStyle = g
  c.fillRect(0, 0, 256, 256)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return new THREE.Mesh(
    new THREE.CircleGeometry(radius, 40),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  )
}

/** Sunlight and sky light for the aircraft's painted and metal parts. The scenery is not lit: its photos already are. */
export function cockpitLights(sun: THREE.Vector3): THREE.Object3D[] {
  const key = new THREE.DirectionalLight(0xfff4e2, 2.3)
  key.position.copy(sun).normalize().multiplyScalar(100)
  return [key, new THREE.HemisphereLight(0xd3e4ff, 0x737a5c, 1.5)]
}

export class Trike {
  readonly group = new THREE.Group()
  /** How many triangles the aircraft is drawn with. */
  triangles = 0
  private readonly wing = new THREE.Group()
  private readonly fork = new THREE.Group()
  private readonly prop = new THREE.Group()
  private readonly throttle = new THREE.Group()
  readonly dashboard: Dashboard
  readonly compass: Compass
  private readonly target = new THREE.Vector3()
  private readonly reach = new THREE.Vector3()

  constructor(anisotropy = 8) {
    const alloy = new THREE.MeshPhongMaterial({ color: 0xb4b9bf, specular: 0x777777, shininess: 70 })
    const black = new THREE.MeshLambertMaterial({ color: 0x17191c })
    const paint = new THREE.MeshPhongMaterial({ color: 0x1946c4, specular: 0x8fa6e0, shininess: 60 })
    const lining = new THREE.MeshLambertMaterial({ color: 0x24282d, side: THREE.BackSide })
    const fabric = new THREE.MeshLambertMaterial({ color: 0x22262b })
    const engine = new THREE.MeshPhongMaterial({ color: 0x3b3f45, specular: 0x333333, shininess: 30 })
    const tank = new THREE.MeshLambertMaterial({ color: 0xd8d5c6 })

    // ---- wing, control frame and struts: one piece, swinging about the hang point
    const frame = new THREE.Group()
    frame.rotation.x = INCIDENCE
    this.wing.rotation.order = 'ZXY'
    this.wing.add(frame)
    this.group.add(this.wing)

    const cloth = sailTexture(anisotropy)
    const sail = new THREE.Mesh(
      sailGeometry(),
      // the sail glows a little from the light coming through it, so the underside is never dull
      new THREE.MeshLambertMaterial({ map: cloth, emissive: 0xffffff, emissiveMap: cloth, emissiveIntensity: 0.42, side: THREE.DoubleSide }),
    )
    frame.add(sail)
    this.triangles += sail.geometry.index!.count / 3

    // points given in the aircraft's axes, turned into the wing's own
    const inWing = (p: THREE.Vector3) => p.applyAxisAngle(V(1, 0, 0), -INCIDENCE)
    const barEnd = (side: number) => inWing(BAR_FROM_HANG.clone().add(V(side * HALF_BAR, 0, 0)))
    const under = (side: number, eta: number, s: number) => {
      const p = sailPoint(eta, s, false)
      return V(side * p.x, p.y, p.z)
    }
    const w = new Kit()
    const apex = V(0, -0.04, -0.22)
    w.add(alloy, tube(V(0, 0, 0.55), V(0, 0, 1.05), 0.022)) // the keel, where it shows behind the sail
    w.add(paint, blob(V(0, 0.03, NOSE + 0.02), 0.1, 0.055, 0.13)) // nose cone
    w.add(black, box(V(0, -0.045, 0), 0.05, 0.09, 0.12)) // hang bracket
    w.add(alloy, tube(barEnd(-1), barEnd(1), 0.015, 12))
    // foam grips where the hands go; the middle is left bare so it hides less of the instruments
    w.add(black, tube(barEnd(-1).lerp(barEnd(1), 0.08), barEnd(-1).lerp(barEnd(1), 0.33), 0.021, 12))
    w.add(black, tube(barEnd(1).lerp(barEnd(-1), 0.08), barEnd(1).lerp(barEnd(-1), 0.33), 0.021, 12))
    for (const side of [-1, 1]) {
      const end = barEnd(side)
      w.add(black, blob(end, 0.032, 0.032, 0.032))
      w.add(alloy, strut(end, apex.clone().setX(side * 0.03), 0.065, 0.026)) // control frame upright
      w.add(alloy, strut(end.clone().add(V(side * 0.02, 0.02, 0)), under(side, 0.5, 0.3), 0.075, 0.028)) // wing strut
      // the wires that brace the frame fore and aft
      w.add(black, tube(end, V(0, -0.03, NOSE + 0.12), 0.003, 5), tube(end, V(0, -0.01, 0.95), 0.003, 5))
    }
    this.triangles += w.into(frame)

    // ---- the trike itself
    const t = new Kit()
    t.add(alloy, strut(V(0, -0.92, 0.88), HANG, 0.1, 0.05)) // mast
    // front strut, up through the cowl ahead of the panel; bar.ts has where it is, as the bar stops against it
    t.add(alloy, tube(V(0, FRONT_STRUT.foot.y, FRONT_STRUT.foot.z), HANG, 0.017, 12))
    t.add(black, box(HANG.clone().add(V(0, -0.05, 0)), 0.07, 0.1, 0.13))
    t.add(black, box(V(0, -1.0, -0.1), 0.06, 0.06, 2.1)) // the base tube, nose to tail

    const pod = podShell()
    t.add(paint, pod.geometry)
    t.add(lining, pod.geometry.clone())
    t.add(black, piping(pod.rim, 0.011))

    t.add(fabric, box(V(0, -0.8, 0.1), 0.42, 0.07, 0.44), box(V(0, -0.56, 0.4), 0.38, 0.42, 0.06, 0.3))
    t.add(fabric, box(V(0, -0.66, 0.62), 0.4, 0.07, 0.34), box(V(0, -0.38, 0.84), 0.36, 0.45, 0.06, 0.2))
    t.add(tank, box(V(0, -0.91, 0.35), 0.36, 0.13, 0.6))

    for (const side of [-1, 1]) {
      const centre = V(side * 0.825, -1.1, 0.55)
      const { tyre, hub } = wheel(centre, 0.2, 0.11)
      t.add(black, tyre)
      t.add(alloy, hub)
      t.add(paint, blob(centre.clone().add(V(0, 0.04, 0.03)), 0.085, 0.215, 0.42)) // spat
      t.add(alloy, strut(V(side * 0.03, -1.0, 0.4), V(side * 0.78, -1.08, 0.55), 0.1, 0.035))
      t.add(alloy, tube(V(side * 0.03, -1.0, -0.3), V(side * 0.76, -1.07, 0.5), 0.012))
      t.add(alloy, strut(V(side * 0.76, -1.0, 0.56), V(side * 0.1, -0.42, 0.86), 0.06, 0.028))
    }

    // engine: a flat four, with its silencer and radiator
    t.add(engine, box(V(0, -0.22, 1.28), 0.3, 0.26, 0.42), box(V(-0.27, -0.22, 1.26), 0.24, 0.16, 0.3), box(V(0.27, -0.22, 1.26), 0.24, 0.16, 0.3))
    t.add(engine, tube(V(0, -0.12, 1.46), V(0, -0.12, 1.68), 0.07, 14))
    t.add(black, box(V(-0.4, -0.22, 1.26), 0.04, 0.14, 0.28), box(V(0.4, -0.22, 1.26), 0.04, 0.14, 0.28), box(V(0, -0.04, 1.2), 0.34, 0.08, 0.2))
    t.add(black, box(V(0, -0.52, 1.1), 0.36, 0.22, 0.05, 0.3))
    t.add(alloy, tube(V(-0.28, -0.5, 1.42), V(0.28, -0.5, 1.42), 0.07, 14))
    t.add(alloy, tube(V(0, -0.92, 0.88), V(0, -0.38, 1.2), 0.02), tube(V(0, -0.2, 0.66), V(0, -0.1, 1.1), 0.018))
    t.add(black, blob(V(0, -0.12, 1.72), 0.07, 0.07, 0.1)) // spinner
    this.triangles += t.into(this.group)

    const screen = windscreen()
    const glass = new THREE.Mesh(
      screen.geometry,
      new THREE.MeshPhongMaterial({ color: 0xd5e6f2, specular: 0xffffff, shininess: 160, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }),
    )
    glass.renderOrder = 2
    this.group.add(glass)
    this.group.add(new THREE.Mesh(piping(screen.top, 0.0035), new THREE.MeshLambertMaterial({ color: 0xa9bac6 })))
    this.triangles += screen.geometry.index!.count / 3

    // nose wheel and fork, which turn with the steering; your feet rest on the bar across the top
    const f = new Kit()
    const front = wheel(V(0, -0.19, -0.13), 0.18, 0.1)
    f.add(black, front.tyre, tube(V(-0.3, 0, 0.02), V(-0.2, 0, 0.02), 0.02), tube(V(0.2, 0, 0.02), V(0.3, 0, 0.02), 0.02))
    f.add(alloy, front.hub, tube(V(-0.07, 0, 0), V(-0.07, -0.19, -0.13), 0.014), tube(V(0.07, 0, 0), V(0.07, -0.19, -0.13), 0.014), tube(V(-0.3, 0, 0.02), V(0.3, 0, 0.02), 0.013))
    f.add(paint, blob(V(0, -0.16, -0.13), 0.075, 0.19, 0.27))
    this.triangles += f.into(this.fork)
    this.fork.position.set(0, -0.93, -1.22)
    this.group.add(this.fork)

    // propeller: three blades, mostly a blur
    const blade = new THREE.MeshLambertMaterial({ color: 0x1b1d20, transparent: true, opacity: 0.3, depthWrite: false })
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.012).translate(0, 0.46, 0), blade)
      b.rotation.z = (i * Math.PI * 2) / 3
      this.prop.add(b)
    }
    const disc = propDisc(0.86)
    disc.renderOrder = 3
    this.prop.add(disc)
    this.prop.position.set(0, -0.12, 1.72)
    this.group.add(this.prop)

    // hand throttle, by the right hip
    const lever = new Kit()
    lever.add(alloy, tube(V(0, 0, 0), V(0, 0.15, 0), 0.008))
    lever.add(black, blob(V(0, 0.16, 0), 0.02, 0.02, 0.02))
    this.triangles += lever.into(this.throttle)
    this.throttle.position.set(0.31, -0.8, -0.02)
    this.group.add(this.throttle)

    // instrument panel: low between the knees, leaning back so it faces the pilot's eyes,
    // its top tucked under the pod's cowl just behind where the front strut comes up.
    // Drawn a quarter larger than life: the headset's screen is coarser than the eye, and
    // at true size the dials cannot be read without leaning in.
    this.dashboard = new Dashboard(anisotropy)
    this.dashboard.group.position.set(0, -0.87, -0.6)
    this.dashboard.group.rotation.x = -0.85
    this.dashboard.group.scale.setScalar(1.25)
    this.group.add(this.dashboard.group)

    // The compass, clamped to the front strut on the pilot's side of it. It sits below where
    // the bar comes to rest against the strut when pushed right out, and so below the view
    // ahead: level with the moving map, just to the left of it. Leaning back to face the eyes.
    this.compass = new Compass(anisotropy)
    const onStrut = V(0, COMPASS_Y, FRONT_STRUT.foot.z + ((COMPASS_Y - FRONT_STRUT.foot.y) / (FRONT_STRUT.top.y - FRONT_STRUT.foot.y)) * (FRONT_STRUT.top.z - FRONT_STRUT.foot.z))
    this.compass.group.position.copy(onStrut).add(V(0, -0.006, 0.084))
    this.compass.group.rotation.x = -0.5
    this.group.add(this.compass.group)
    const clamp = new Kit()
    clamp.add(new THREE.MeshLambertMaterial({ color: 0x17191c }), tube(onStrut, this.compass.group.position.clone().lerp(onStrut, 0.6), 0.012), blob(onStrut, 0.024, 0.022, 0.024))
    this.triangles += clamp.into(this.group)

    this.update(0, null, { pitch: 0, roll: 0, throttle: 0, steer: 0, brake: 0 })
  }

  /**
   * Fix a tablet to the dash: to the right of the front strut, above the dials and below the
   * line of sight over the nose, turned to face the pilot.
   */
  mountTablet(tablet: THREE.Object3D) {
    const at = V(0.24, -0.5, -0.8)
    const facing = at.clone().negate().normalize() // towards the pilot's eyes
    const right = V(0, 1, 0).cross(facing).normalize()
    tablet.position.copy(at)
    tablet.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, facing.clone().cross(right), facing))
    // a short arm from the cowl to the back of the tablet
    const arm = new Kit()
    const black = new THREE.MeshLambertMaterial({ color: 0x17191c })
    const back = at.clone().addScaledVector(facing, -0.022)
    const foot = V(0.2, podTop(0.2, -0.9), -0.9)
    arm.add(black, tube(foot, back, 0.008), blob(foot, 0.018, 0.012, 0.018), blob(back, 0.014, 0.014, 0.014))
    this.triangles += arm.into(this.group)
    this.group.add(tablet)
  }

  /**
   * @param barAt where the bar is in the headset (moving with the pilot's hands, or springing back), or null to place it from the input
   * @param barHome where the bar sits hands-off, if the pilot has moved that
   */
  update(dt: number, model: FlightModel | null, controls: Controls, barAt: THREE.Vector3 | null = null, barHome: THREE.Vector3 | null = null) {
    const home = barHome ?? BAR_HOME
    if (barAt) {
      this.target.copy(barAt)
    } else {
      // from the input: pulled in = towards you (and a little lower, as the bar swings), bar left = roll right
      const back = controls.pitch * 0.2
      this.target.set(home.x - controls.roll * 0.25, home.y + (back * BAR_FROM_HANG.z) / -BAR_FROM_HANG.y, home.z + back)
    }

    // Swing the wing about the hang point so the base bar comes to that place. If the pilot
    // has set their own hands-off place, the whole wing is shifted by the difference.
    const pivot = this.wing.position.copy(HANG).add(home).sub(BAR_HOME)
    const v = this.reach.copy(this.target).sub(pivot)
    this.wing.rotation.set(BAR_ANGLE - Math.atan2(v.z, -v.y), 0, Math.atan2(v.x, Math.hypot(v.y, v.z)))
    // take up the last few millimetres, so the bar is exactly where the hands are
    this.wing.position.copy(this.target).sub(this.reach.copy(BAR_FROM_HANG).applyEuler(this.wing.rotation))

    this.fork.rotation.y = -controls.steer * 0.4
    this.throttle.rotation.x = 0.45 - controls.throttle * 0.9
    if (model) {
      // the engine turns the propeller through a 2.43:1 gearbox
      this.prop.rotation.z += (model.rpm / 2.43 / 60) * Math.PI * 2 * dt
      this.dashboard.update(dt, model, controls)
      this.compass.update(dt, model.nose)
    }
  }
}
