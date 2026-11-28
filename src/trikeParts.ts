import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

// Building blocks for the aircraft model: tubes, streamlined struts, wheels and
// smooth skins stretched over rows of points. Everything is collected by material
// and joined up at the end, so the whole aircraft is only a handful of objects to draw.

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const UP = V(0, 1, 0)
const BACK = V(0, 0, 1)
const ONE = V(1, 1, 1)

/** Collects shapes by material, then joins each material's shapes into one mesh. */
export class Kit {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>()

  add(material: THREE.Material, ...shapes: THREE.BufferGeometry[]) {
    const list = this.parts.get(material) ?? []
    for (const shape of shapes) {
      const plain = shape.index ? shape.toNonIndexed() : shape
      // joining needs every shape to carry the same things
      for (const name of Object.keys(plain.attributes)) if (!['position', 'normal', 'uv'].includes(name)) plain.deleteAttribute(name)
      if (!plain.attributes.uv) plain.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(plain.attributes.position.count * 2), 2))
      list.push(plain)
    }
    this.parts.set(material, list)
  }

  into(group: THREE.Object3D): number {
    let triangles = 0
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, material)
      triangles += mesh.geometry.attributes.position.count / 3
      group.add(mesh)
    }
    this.parts.clear()
    return triangles
  }
}

/** A round tube from a to b. */
export function tube(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 10): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), sides, 1)
  const q = new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize())
  return g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, ONE))
}

/** A streamlined strut from a to b: `chord` long in the direction of flight, `thick` across it. */
export function strut(a: THREE.Vector3, b: THREE.Vector3, chord: number, thick: number, sides = 14): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.5, 0.5, a.distanceTo(b), sides, 1)
  g.scale(thick, 1, chord)
  const y = b.clone().sub(a).normalize()
  const x = new THREE.Vector3().crossVectors(y, BACK).normalize()
  const z = new THREE.Vector3().crossVectors(x, y)
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(a.clone().add(b).multiplyScalar(0.5)))
}

/** A box, optionally leaning back (turned about the left-right axis). */
export function box(centre: THREE.Vector3, w: number, h: number, d: number, lean = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  return g.applyMatrix4(new THREE.Matrix4().compose(centre, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), lean), ONE))
}

/** A ball squashed to the given half-sizes. */
export function blob(centre: THREE.Vector3, rx: number, ry: number, rz: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 18, 12)
  g.scale(rx, ry, rz)
  return g.translate(centre.x, centre.y, centre.z)
}

/** A wheel on a left-right axle: returns the tyre and the hub separately, for their two materials. */
export function wheel(centre: THREE.Vector3, radius: number, width: number): { tyre: THREE.BufferGeometry; hub: THREE.BufferGeometry } {
  const place = (g: THREE.BufferGeometry) => g.rotateZ(Math.PI / 2).translate(centre.x, centre.y, centre.z)
  // a doughnut for the tyre, so it has rounded shoulders
  const tyre = new THREE.TorusGeometry(radius - width / 2, width / 2, 10, 22).rotateY(Math.PI / 2).translate(centre.x, centre.y, centre.z)
  const hub = place(new THREE.CylinderGeometry(radius - width * 0.8, radius - width * 0.8, width * 0.7, 16))
  return { tyre, hub }
}

/**
 * A smooth skin over rows of points (every row the same length). Points that coincide
 * are joined, so a skin that closes on itself has no visible seam.
 */
export function skin(rows: THREE.Vector3[][]): THREE.BufferGeometry {
  const n = rows[0].length
  const positions: number[] = []
  for (const row of rows) for (const p of row) positions.push(p.x, p.y, p.z)
  const index: number[] = []
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j
      const b = a + 1
      const c = a + n
      const d = c + 1
      index.push(a, b, c, b, d, c)
    }
  }
  let g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(index)
  g = mergeVertices(g, 1e-5)
  g.computeVertexNormals()
  return g
}

/** A thin tube following a path of points, for edge trims and wires that curve. */
export function piping(points: THREE.Vector3[], radius: number): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 3, radius, 6, false)
}
