import * as THREE from 'three'

// The shape of the wing, shared by the aircraft you fly (src/trike.ts) and the ones parked
// beside a strip (src/parked.ts). Positions are metres from the pilot's eye in the first and
// from the hang point in the wing's own axes: x to the right, y up, -z forwards.

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const rad = (deg: number) => (deg * Math.PI) / 180

/** Where the wing hangs from: the top of the mast, above and just behind the pilot's head. */
export const HANG = V(0, 1.0, 0.25)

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
export function sailPoint(eta: number, s: number, top: boolean): THREE.Vector3 {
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
