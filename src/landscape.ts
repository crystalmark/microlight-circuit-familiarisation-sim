import * as THREE from 'three'
import type { Pack } from './scenery'

// Trees and buildings found automatically from LIDAR (see tools/bake_objects.py).
// Trees are simple lumpy crowns on a trunk; buildings are boxes, some with a
// pitched roof. Plain shapes, but they stand up from the ground, which is what
// lets you judge height and speed when you are low.
// World axes: x = east, y = up, z = south.

type Ground = (e: number, n: number) => number

export interface LandscapeOptions {
  /** 0 = simplest tree shape (for the headset), 1 = rounder. */
  detail: 0 | 1
}

const SUN = new THREE.Vector3(-0.4, 0.55, 0.5).normalize()
const TREE_CELL = 512 // metres: trees are grouped into squares this size so those behind you are skipped
const BUILDING_CELL = 512
/** With Google's ground showing, squares within this far of the aircraft are checked against it, metres. */
const CHECK_WITHIN = 1500

/** One square of trees or buildings, drawn as one piece, with a few of its members to judge it by: east, north, height. */
interface Patch {
  mesh: THREE.Object3D
  centre: [number, number]
  samples: [number, number, number][]
  /** When it was last checked against Google's ground, on this class's own clock. */
  checked: number
  /** The width of the finest tiles it has been judged and placed on, metres. */
  finest?: number
}
const few = <T>(list: T[], n: number): T[] => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]))

export class Landscape {
  readonly group = new THREE.Group()
  trees = 0
  buildings = 0
  triangles = 0
  private readonly patches: Patch[] = []
  private clock = 0
  private sinceCheck = 0

  /**
   * With Google's ground showing, hide the sim's own trees and buildings wherever Google's
   * ground already has them standing up from it, and keep them where it is bare, which is
   * most of the countryside. A square is judged by a few of its members: if Google's
   * surface is well above the sim's ground at most of them, Google has modelled them.
   * One square is checked every quarter of a second, nearest and longest-waiting first,
   * and only close by, where Google's tiles are detailed enough to tell.
   *
   * `surface` is the height of Google's ground at a point, or null where it is not loaded.
   */
  matchGoogle(dt: number, e: number, n: number, surface: (e: number, n: number) => { height: number; across: number } | null, ground: Ground) {
    this.clock += dt
    this.sinceCheck += dt
    if (this.sinceCheck < 0.25) return
    this.sinceCheck = 0
    let pick: Patch | null = null
    let most = -Infinity
    for (const p of this.patches) {
      const away = Math.hypot(p.centre[0] - e, p.centre[1] - n)
      if (away > CHECK_WITHIN) continue
      const waiting = Math.min(this.clock - p.checked, 600) - away / 50
      if (waiting > most) {
        most = waiting
        pick = p
      }
    }
    if (!pick) return
    pick.checked = this.clock
    let raised = 0
    let widest = 0
    const out: number[] = []
    for (const [se, sn, h] of pick.samples) {
      const top = surface(se, sn)
      if (top === null) continue
      widest = Math.max(widest, top.across)
      out.push(top.height - ground(se, sn))
      if (top.height - ground(se, sn) > Math.max(2.5, h * 0.5)) raised++
    }
    if (out.length < Math.min(3, pick.samples.length)) return
    // Coarse tiles are replaced by finer ones a metre or so different. A reading is used
    // only if its tiles are as fine as the finest yet seen here, so the square does not hop
    // when a coarser tile is swapped in for a moment.
    if (widest > (pick.finest ?? Infinity) * 1.05) return
    pick.finest = Math.min(pick.finest ?? Infinity, widest)
    pick.mesh.visible = raised < out.length / 2
    // Where they stay, stand them on Google's ground, which sits a few metres off the sim's
    // here and there: the least of the differences, as that is the one nearest bare ground.
    const lift = pick.mesh.visible ? Math.max(-15, Math.min(15, Math.min(...out))) : 0
    this.lift(pick, lift)
  }

  private lift(p: Patch, by: number) {
    if (p.mesh.position.y === by) return
    p.mesh.position.y = by
    p.mesh.updateMatrix()
  }

  /** Back to the sim's own ground: everything shows. */
  showAll() {
    for (const p of this.patches) {
      p.mesh.visible = true
      p.checked = -Infinity
      p.finest = Infinity
      this.lift(p, 0)
    }
  }

  static async load(base: string, pack: Pack, ground: Ground, opts: LandscapeOptions): Promise<Landscape> {
    const land = new Landscape()
    const [trees, buildings] = await Promise.all([
      pack.trees ? fetch(`${base}/${pack.trees}`).then((r) => r.arrayBuffer()) : null,
      pack.buildings ? fetch(`${base}/${pack.buildings}`).then((r) => r.json() as Promise<number[][]>) : null,
    ])
    if (trees) land.addTrees(new Float32Array(trees), ground, opts.detail)
    if (buildings) land.addBuildings(buildings, ground)
    return land
  }

  private addTrees(data: Float32Array, ground: Ground, detail: 0 | 1) {
    const FIELDS = 7 // east, north, height, crown radius, r, g, b
    const count = data.length / FIELDS
    // two shapes, shared by every tree: a broad crown and a taller, narrower one
    const shapes = [treeShape(detail, 1.05, 0.36, 0.63), treeShape(detail, 0.9, 0.42, 0.57)]
    const material = new THREE.MeshBasicMaterial({ vertexColors: true })

    const cells = new Map<string, number[]>()
    for (let i = 0; i < count; i++) {
      const e = data[i * FIELDS]
      const n = data[i * FIELDS + 1]
      const key = `${Math.floor(e / TREE_CELL)},${Math.floor(n / TREE_CELL)},${i % 2}`
      let list = cells.get(key)
      if (!list) cells.set(key, (list = []))
      list.push(i)
    }

    const m = new THREE.Matrix4()
    const colour = new THREE.Color()
    for (const [key, list] of cells) {
      const shape = shapes[Number(key.split(',')[2])]
      const mesh = new THREE.InstancedMesh(shape, material, list.length)
      list.forEach((i, k) => {
        const [e, n, h, r] = [data[i * FIELDS], data[i * FIELDS + 1], data[i * FIELDS + 2], data[i * FIELDS + 3]]
        m.makeScale(r, h, r).setPosition(e, ground(e, n) - 0.2, -n)
        mesh.setMatrixAt(k, m)
        mesh.setColorAt(k, colour.setRGB(data[i * FIELDS + 4], data[i * FIELDS + 5], data[i * FIELDS + 6], THREE.SRGBColorSpace))
      })
      mesh.computeBoundingSphere()
      mesh.matrixAutoUpdate = false
      this.group.add(mesh)
      const [ce, cn] = key.split(',').map(Number)
      this.patches.push({
        mesh,
        centre: [(ce + 0.5) * TREE_CELL, (cn + 0.5) * TREE_CELL],
        samples: few(list, 5).map((i) => [data[i * FIELDS], data[i * FIELDS + 1], data[i * FIELDS + 2]]),
        checked: -Infinity,
      })
      this.triangles += (shape.index!.count / 3) * list.length
    }
    this.trees = count
  }

  private addBuildings(list: number[][], ground: Ground) {
    const cells = new Map<string, Builder>()
    const members = new Map<string, [number, number, number][]>()
    const stone = new THREE.Color(0x6f6a60)
    const roof = new THREE.Color()
    const wall = new THREE.Color()
    for (const [e, n, de, dn, length, width, eaveH, ridgeH, r, g, b] of list) {
      const key = `${Math.floor(e / BUILDING_CELL)},${Math.floor(n / BUILDING_CELL)}`
      let out = cells.get(key)
      if (!out) cells.set(key, (out = new Builder()))
      members.set(key, [...(members.get(key) ?? []), [e, n, eaveH]])

      roof.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
      // walls: mostly local stone, pulled towards the roof colour so pale caravans stay pale
      wall.copy(stone).lerp(roof, 0.45)

      // corners, going round: along = the long side, across = the short side
      const [ae, an] = [(de * length) / 2, (dn * length) / 2]
      const [ce, cn] = [(-dn * width) / 2, (de * width) / 2]
      const flat: [number, number][] = [
        [e - ae - ce, n - an - cn],
        [e + ae - ce, n + an - cn],
        [e + ae + ce, n + an + cn],
        [e - ae + ce, n - an + cn],
      ]
      const heights = flat.map(([x, y]) => ground(x, y))
      const base = Math.min(...heights) - 0.4 // sunk in, so there is no gap on the downhill side
      const floor = heights.reduce((a, h) => a + h, 0) / 4
      const eave = floor + eaveH
      const ridge = floor + Math.max(ridgeH, eaveH)
      const low = flat.map(([x, y]) => new THREE.Vector3(x, base, -y))
      const top = flat.map(([x, y]) => new THREE.Vector3(x, eave, -y))

      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4
        out.quad(low[i], low[j], top[j], top[i], wall)
      }
      if (ridge - eave < 0.3) {
        out.quad(top[0], top[1], top[2], top[3], roof)
      } else {
        // ridge runs along the length, above the middle of the short sides
        const r0 = new THREE.Vector3(e - ae, ridge, -(n - an))
        const r1 = new THREE.Vector3(e + ae, ridge, -(n + an))
        out.quad(top[0], top[1], r1, r0, roof)
        out.quad(top[2], top[3], r0, r1, roof)
        out.triangle(top[3], top[0], r0, wall)
        out.triangle(top[1], top[2], r1, wall)
      }
    }
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
    for (const [key, b] of cells) {
      const mesh = new THREE.Mesh(b.geometry(), material)
      mesh.matrixAutoUpdate = false
      this.group.add(mesh)
      const [ce, cn] = key.split(',').map(Number)
      this.patches.push({ mesh, centre: [(ce + 0.5) * BUILDING_CELL, (cn + 0.5) * BUILDING_CELL], samples: few(members.get(key) ?? [], 5), checked: -Infinity })
      this.triangles += b.indices.length / 3
    }
    this.buildings = list.length
  }
}

/** Collects flat-shaded faces; each face is lit by how squarely it faces the sun. */
class Builder {
  positions: number[] = []
  colours: number[] = []
  indices: number[] = []

  private face(points: THREE.Vector3[], colour: THREE.Color) {
    const normal = new THREE.Vector3().crossVectors(points[1].clone().sub(points[0]), points[2].clone().sub(points[0])).normalize()
    // faces may be wound either way; light them as if seen from outside (the side facing up or outwards)
    const lit = Math.abs(normal.dot(SUN))
    const shade = 0.55 + 0.45 * lit + (Math.abs(normal.y) > 0.3 ? 0.08 : 0)
    const base = this.positions.length / 3
    for (const p of points) {
      this.positions.push(p.x, p.y, p.z)
      this.colours.push(colour.r * shade, colour.g * shade, colour.b * shade)
    }
    return base
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: THREE.Color) {
    const i = this.face([a, b, c, d], colour)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }

  triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, colour: THREE.Color) {
    const i = this.face([a, b, c], colour)
    this.indices.push(i, i + 1, i + 2)
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3))
    geo.setIndex(this.indices)
    geo.computeBoundingSphere()
    return geo
  }
}

/**
 * One tree, 1 unit tall with a crown 1 unit in radius; each tree scales it to its own size.
 * A lumpy ball on a short trunk, lighter on the sunny side and darker underneath.
 */
function treeShape(detail: 0 | 1, crownWidth: number, crownHalfHeight: number, crownCentre: number): THREE.BufferGeometry {
  const positions: number[] = []
  const colours: number[] = []
  const indices: number[] = []

  const ball = new THREE.IcosahedronGeometry(1, detail)
  const p = ball.getAttribute('position')
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    // the same point always gets the same bump, so shared corners stay joined
    const bump = 0.86 + 0.28 * Math.abs(Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719) * 43758.5453 % 1)
    const lit = 0.5 + 0.5 * Math.max(0, v.dot(SUN))
    const shade = (0.62 + 0.38 * lit) * (0.8 + 0.2 * (v.y * 0.5 + 0.5)) * 1.15
    positions.push(v.x * bump * crownWidth, crownCentre + v.y * bump * crownHalfHeight, v.z * bump * crownWidth)
    colours.push(shade, shade, shade)
    indices.push(i)
  }

  // trunk: a thin four-sided post up into the crown
  const top = crownCentre - crownHalfHeight * 0.5
  const w = 0.07
  const start = positions.length / 3
  const corners = [
    [-w, -w],
    [w, -w],
    [w, w],
    [-w, w],
  ]
  for (const [x, z] of corners) {
    positions.push(x, 0, z, x, top, z)
    colours.push(0.42, 0.34, 0.27, 0.42, 0.34, 0.27)
  }
  for (let i = 0; i < 4; i++) {
    const a = start + i * 2
    const b = start + ((i + 1) % 4) * 2
    indices.push(a, b, a + 1, b, b + 1, a + 1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  geo.setIndex(indices)
  return geo
}
