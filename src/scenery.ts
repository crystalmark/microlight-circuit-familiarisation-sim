import * as THREE from 'three'
import type { CircuitSetting, Pattern } from './circuit'
import type { SurfaceKind } from './sim/surface'

// A scenery pack is a set of nested square rings centred on the airfield (see
// tools/bake.py). Each ring is a grid of heights with one photo draped on it.
// World axes in the viewer: x = east, y = up, z = south, metres from the pack centre.

export type BarrierKind = 'wall' | 'fence' | 'hedge'

export interface PackRing {
  size: number
  grid: number
  heights: string
  heightMin: number
  heightScale: number
  photo: string
  photoHalf: string
}

export interface Pack {
  id: string
  name: string
  centreBng: [number, number]
  /**
   * Latitude and longitude, in degrees, of the point `airfield` below. Despite the name it is
   * NOT the pack centre: the centre is snapped to the tile grid and can be hundreds of metres away.
   */
  centreLatLon: [number, number]
  airfield: [number, number]
  /** Each runway is its two ends, metres east/north of the pack centre. */
  runways: { name: string; widthM: number; ends: [[number, number], [number, number]]; confirmed: boolean; surface?: SurfaceKind; circuit?: CircuitSetting; /** Drawn, but left out of the circuit guidance and the starting places. */ emergencyOnly?: boolean }[]
  start: { position: [number, number]; heading: number }
  /** Things placed by hand on the map page. */
  windsocks?: { position: [number, number]; heightM: number }[]
  barriers?: { kind: BarrierKind; heightM: number; points: [number, number][] }[]
  /** The height an overhead join arrives at, feet above the runway, where the airfield gives one (otherwise 1,000 ft above the circuit). */
  overheadJoinFt?: number
  /** How far out on the dead side the descent from an overhead join may go, metres, where something is in the way. */
  deadsideMaxM?: number
  /** The airfield's own circuits, where it publishes ones that are not plain rectangles. */
  patterns?: Pattern[]
  /** Who to call and on what frequency, where the airfield publishes it: "East Fortune Radio", "118.755". */
  radio?: { station: string; frequency: string }
  /**
   * Signs beside the taxiways. 'location' is a taxiway or holding point's name, yellow on
   * black ("C1"); 'report' is the black C on yellow that marks where to report on arrival.
   * `facing` is the way the front of the board faces, degrees clockwise from north.
   */
  signs?: { text: string; kind: 'location' | 'report'; position: [number, number]; facing: number }[]
  /** Files made by tools/bake_objects.py. */
  trees?: string
  buildings?: string
  /** One-off things worth modelling: wind turbines, aircraft on show. Made by tools/bake_objects.py. */
  features?: string
  rings: PackRing[]
  attribution: string
}

interface Ring {
  size: number
  half: number
  n: number
  cell: number
  /** n * n heights in metres, row 0 along the north edge. */
  h: Float32Array
}

export interface SceneryOptions {
  /** 1 = full grid, 2 = every other point (a quarter of the triangles). */
  decimate: number
  /** Use the half-size photos for the rings from this index outwards. */
  halfPhotosFrom: number
  anisotropy: number
}

const CHUNKS = 4

export class Scenery {
  readonly group = new THREE.Group()
  triangles = 0
  /** Each ring's aerial photo and how many metres across it is, finest first: for drawing maps. */
  readonly photos: { size: number; image: CanvasImageSource }[] = []
  /** True once the aerial photos have been let go; this ground can then no longer be shown. */
  photosReleased = false

  /**
   * Let go of the aerial photos, once something else is being drawn in place of this
   * ground. They are most of what the sim holds in memory (up to 85 MB each, four of
   * them), and a headset has little to spare. The heights stay: the wheels still need them.
   */
  releasePhotos() {
    if (this.photosReleased) return
    this.photosReleased = true
    this.group.visible = false
    this.group.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined
      if (!material?.map) return
      material.map.dispose()
      material.map = null
      material.needsUpdate = true
    })
    this.photos.length = 0
  }
  private rings: Ring[] = []

  private constructor(readonly pack: Pack) {}

  static async load(base: string, opts: SceneryOptions): Promise<Scenery> {
    const pack: Pack = await (await fetch(`${base}/pack.json`)).json()
    const s = new Scenery(pack)
    const raws = await Promise.all(
      pack.rings.map(async (r) => new Uint16Array(await (await fetch(`${base}/${r.heights}`)).arrayBuffer())),
    )
    pack.rings.forEach((r, i) => s.rings.push(makeRing(r, raws[i], opts.decimate)))

    // Make each ring's outer edge follow the coarser ring around it, so there are no cracks.
    for (let i = 0; i < s.rings.length - 1; i++) stitch(s.rings[i], s.rings[i + 1])

    const loader = new THREE.TextureLoader()
    await Promise.all(
      pack.rings.map(async (r, i) => {
        const file = i >= opts.halfPhotosFrom ? r.photoHalf : r.photo
        const tex = await loader.loadAsync(`${base}/${file}`)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = opts.anisotropy
        tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
        s.photos[i] = { size: r.size, image: tex.image as CanvasImageSource }
        const material = new THREE.MeshBasicMaterial({ map: tex })
        if (i === 0) addGroundDetail(material)
        const holeHalf = i > 0 ? s.rings[i - 1].half : 0
        for (const mesh of buildMeshes(s.rings[i], holeHalf, material)) {
          s.group.add(mesh)
          s.triangles += mesh.geometry.index!.count / 3
        }
      }),
    )
    return s
  }

  /** Ground height in metres above sea level at a point east/north of the pack centre. */
  groundHeight(e: number, n: number): number {
    for (const r of this.rings) {
      if (Math.abs(e) <= r.half && Math.abs(n) <= r.half) return sample(r, e, n)
    }
    const last = this.rings[this.rings.length - 1]
    return sample(last, e, n)
  }
}

function makeRing(r: PackRing, raw: Uint16Array, decimate: number): Ring {
  const n = (r.grid - 1) / decimate + 1
  const h = new Float32Array(n * n)
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      h[row * n + col] = r.heightMin + raw[row * decimate * r.grid + col * decimate] * r.heightScale
    }
  }
  return { size: r.size, half: r.size / 2, n, cell: r.size / (n - 1), h }
}

function sample(r: Ring, e: number, n: number): number {
  const max = r.n - 1
  const x = Math.min(max, Math.max(0, (e + r.half) / r.cell))
  const y = Math.min(max, Math.max(0, (r.half - n) / r.cell))
  const c = Math.min(max - 1, Math.floor(x))
  const w = Math.min(max - 1, Math.floor(y))
  const fx = x - c
  const fy = y - w
  const i = w * r.n + c
  const top = r.h[i] + (r.h[i + 1] - r.h[i]) * fx
  const bottom = r.h[i + r.n] + (r.h[i + r.n + 1] - r.h[i + r.n]) * fx
  return top + (bottom - top) * fy
}

function stitch(inner: Ring, outer: Ring) {
  const n = inner.n
  const at = (row: number, col: number) => {
    inner.h[row * n + col] = sample(outer, -inner.half + col * inner.cell, inner.half - row * inner.cell)
  }
  for (let k = 0; k < n; k++) {
    at(0, k)
    at(n - 1, k)
    at(k, 0)
    at(k, n - 1)
  }
}

function buildMeshes(r: Ring, holeHalf: number, material: THREE.Material): THREE.Mesh[] {
  const n = r.n
  const pos = new Float32Array(n * n * 3)
  const uv = new Float32Array(n * n * 2)
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col
      pos[i * 3] = -r.half + col * r.cell
      pos[i * 3 + 1] = r.h[i]
      pos[i * 3 + 2] = -r.half + row * r.cell // row 0 is north, and north is -z
      uv[i * 2] = col / (n - 1)
      uv[i * 2 + 1] = 1 - row / (n - 1)
    }
  }
  // All chunks of a ring share one set of vertices; each has its own triangles,
  // so the renderer can skip the chunks that are behind you.
  const posAttr = new THREE.BufferAttribute(pos, 3)
  const uvAttr = new THREE.BufferAttribute(uv, 2)
  const per = (n - 1) / CHUNKS
  const meshes: THREE.Mesh[] = []
  for (let cr = 0; cr < CHUNKS; cr++) {
    for (let cc = 0; cc < CHUNKS; cc++) {
      const idx: number[] = []
      const box = new THREE.Box3()
      for (let row = cr * per; row < (cr + 1) * per; row++) {
        for (let col = cc * per; col < (cc + 1) * per; col++) {
          const cx = -r.half + (col + 0.5) * r.cell
          const cz = -r.half + (row + 0.5) * r.cell
          if (Math.abs(cx) < holeHalf && Math.abs(cz) < holeHalf) continue
          const a = row * n + col
          const b = a + 1
          const c = a + n
          const d = c + 1
          idx.push(a, c, b, b, c, d)
          for (const v of [a, b, c, d]) box.expandByPoint(new THREE.Vector3(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]))
        }
      }
      if (!idx.length) continue
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', posAttr)
      geo.setAttribute('uv', uvAttr)
      geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1))
      geo.boundingBox = box
      geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
      const mesh = new THREE.Mesh(geo, material)
      mesh.matrixAutoUpdate = false
      meshes.push(mesh)
    }
  }
  return meshes
}

// The photos are about 25 cm a pixel, which is a blur from a seat 1.3 m up. Close
// to you, mix in a fine grass-like grain so speed and height are easier to judge.
function addGroundDetail(material: THREE.MeshBasicMaterial) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(size, size)
  let seed = 12345
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < size * size; i++) {
    const v = 96 + Math.floor(rand() * 160)
    img.data.set([v, v, v, 255], i * 4)
  }
  ctx.putImageData(img, 0, 0)
  const grain = new THREE.CanvasTexture(canvas)
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping
  grain.anisotropy = 4

  material.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D grain;\nvarying vec3 vGround;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float near = 1.0 - smoothstep(15.0, 160.0, distance(vGround, cameraPosition));
        float g = texture2D(grain, vGround.xz * 0.9).r * 0.6 + texture2D(grain, vGround.xz * 0.11).r * 0.4;
        diffuseColor.rgb *= mix(1.0, 0.72 + g * 0.56, near);`,
      )
  }
}
