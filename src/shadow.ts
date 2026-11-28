import * as THREE from 'three'
import { HALF_SPAN, HANG, NOSE, ROOT_CHORD, SWEEP, TIP_CHORD } from './trike'
import type { FlightModel } from './sim/flightModel'

// The aircraft's shadow on the ground. It is the best cue there is for height in the last
// few feet: the shadow comes in from the side and meets the wheels as they touch.
//
// It is a flat, dark shape of the wing and trike seen from above, laid on the ground where
// the sun would put it, turned with the aircraft and tilted to the slope. It is not a real
// cast shadow: it falls on the ground only, not on trees or buildings, and nothing else in
// the sim casts one.

type Ground = (e: number, n: number) => number

/** Darkness of the shadow with the wheels on the ground, and the height by which it has faded away, metres. */
const DARKEST = 0.5
const GONE_BY = 320

function outline(): THREE.BufferGeometry {
  // the wing from above, in the aircraft's own axes: x to the right, -z forwards
  const edge: [number, number][] = []
  const steps = 8
  const chord = (eta: number) => ROOT_CHORD + (TIP_CHORD - ROOT_CHORD) * eta
  const leading = (eta: number) => HANG.z + NOSE + SWEEP * HALF_SPAN * eta
  for (let i = -steps; i <= steps; i++) edge.push([(i / steps) * HALF_SPAN, leading(Math.abs(i) / steps)])
  for (let i = steps; i >= -steps; i--) edge.push([(i / steps) * HALF_SPAN, leading(Math.abs(i) / steps) + chord(Math.abs(i) / steps)])
  const positions: number[] = []
  const fan = (points: [number, number][], centre: [number, number]) => {
    for (let i = 0; i < points.length; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      positions.push(centre[0], 0, centre[1], b[0], 0, b[1], a[0], 0, a[1])
    }
  }
  fan(edge, [0, HANG.z + NOSE + ROOT_CHORD * 0.6])
  // the trike under it: pod, seat and engine as one long oval, with the back wheels
  const oval = (cx: number, cz: number, rx: number, rz: number) => {
    const ring: [number, number][] = []
    for (let i = 0; i < 12; i++) ring.push([cx + Math.cos((i / 12) * 2 * Math.PI) * rx, cz + Math.sin((i / 12) * 2 * Math.PI) * rz])
    fan(ring, [cx, cz])
  }
  oval(0, -0.3, 0.45, 1.55)
  oval(-0.78, 0.55, 0.14, 0.24)
  oval(0.78, 0.55, 0.14, 0.24)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  return geometry
}

export class AircraftShadow {
  readonly mesh: THREE.Mesh
  private readonly material = new THREE.MeshBasicMaterial({
    color: 0x05080a,
    transparent: true,
    opacity: DARKEST,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    // drawn a hair nearer than the ground it lies on, so the two do not fight
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
  })
  private readonly towards: THREE.Vector3
  private readonly up = new THREE.Vector3(0, 1, 0)
  private readonly normal = new THREE.Vector3()
  private readonly tilt = new THREE.Quaternion()
  private readonly turn = new THREE.Quaternion()

  /** `sun` points from the ground towards the sun. */
  constructor(sun: THREE.Vector3) {
    this.towards = sun.clone().normalize()
    this.mesh = new THREE.Mesh(outline(), this.material)
    this.mesh.renderOrder = 1
    this.mesh.frustumCulled = false
  }

  /** Move the sun: `sun` points from the ground towards it. */
  setSun(sun: THREE.Vector3) {
    this.towards.copy(sun).normalize()
  }

  /**
   * Put the shadow where the sun throws it. `ground` is the height of the ground the wheels
   * use; `lift` is how far the ground you see sits above that (Google's ground, a metre or
   * so off here and there; otherwise nothing).
   */
  update(model: FlightModel, ground: Ground, lift = 0) {
    // where a ray from the aircraft away from the sun meets the ground: two goes get close enough
    let e = model.e
    let n = model.n
    let height = 0
    for (let pass = 0; pass < 2; pass++) {
      height = Math.max(0, model.u - ground(e, n))
      const along = height / this.towards.y
      e = model.e - this.towards.x * along
      n = model.n + this.towards.z * along
    }
    const here = ground(e, n)
    const fade = 1 - Math.min(1, height / GONE_BY)
    this.mesh.visible = fade > 0.02 && !model.crashed
    if (!this.mesh.visible) return
    this.material.opacity = DARKEST * fade * fade

    // lying on the slope, turned the way the aircraft points
    const d = 3
    this.normal.set(ground(e - d, n) - ground(e + d, n), 2 * d, ground(e, n - d) - ground(e, n + d)).normalize()
    // (z is south, so north of here is at -z: the slope to the north tips the normal towards +z)
    this.normal.z = -this.normal.z
    this.tilt.setFromUnitVectors(this.up, this.normal)
    this.turn.setFromAxisAngle(this.up, -model.nose)
    this.mesh.quaternion.copy(this.tilt).multiply(this.turn)
    // banked, the wing looks narrower from above; higher up, the edges soften and it spreads a little
    const spread = 1 + height / 400
    this.mesh.scale.set(Math.max(0.25, Math.abs(Math.cos(model.bank))) * spread, 1, spread)
    this.mesh.position.set(e, here + lift + 0.06, -n)
  }
}
