import * as THREE from 'three'

// Fine detail on the ground close to the aircraft. The ground is an aerial photo at a few
// tens of centimetres to the pixel (or Google's, no finer), so from a few feet up it is a
// smooth blur with nothing for the eye to fix on, and the last few feet of a landing cannot
// be judged from it. This lays a grain of grass-sized light and dark flecks over whatever
// ground is there, out to about 45 m, which the eye can see rushing past and coming closer.
//
// It is a sheet that follows the aircraft, shaped to the ground, and it only lightens and
// darkens what is under it: the photo's own colours show through. It fades out with distance
// and with height, and is gone by about 200 ft up.

type Ground = (e: number, n: number) => number

/** The sheet: squares of this size, metres, and how many each way. */
const CELL = 2.5
const CELLS = 36
/** It fades out from 45% of this far away to nothing at this far, metres. */
const REACH = (CELL * CELLS) / 2
/** At full strength below this height, metres, and gone by the second. */
const FULL_BELOW = 8
const GONE_BY = 60

/** A square of flecks that repeats without a join: mid grey with lighter and darker short strokes. */
function flecks(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  c.fillStyle = 'rgb(128,128,128)'
  c.fillRect(0, 0, size, size)
  let seed = 11
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  c.lineCap = 'round'
  for (let i = 0; i < 2600; i++) {
    const x = rand() * size
    const y = rand() * size
    const angle = rand() * Math.PI
    const length = 2 + rand() * 7
    const tone = rand() < 0.5 ? 128 - 30 - rand() * 80 : 128 + 30 + rand() * 80
    c.strokeStyle = `rgb(${tone},${tone},${tone})`
    c.lineWidth = 1 + rand() * 1.6
    // drawn again shifted by the square's size wherever it crosses an edge, so the pattern repeats cleanly
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        c.beginPath()
        c.moveTo(x + dx, y + dy)
        c.lineTo(x + dx + Math.cos(angle) * length, y + dy + Math.sin(angle) * length)
        c.stroke()
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.NoColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  return texture
}

export class GroundDetail {
  readonly mesh: THREE.Mesh
  private readonly uniforms = {
    map: { value: null as THREE.Texture | null },
    centre: { value: new THREE.Vector2() },
    reach: { value: REACH },
    strength: { value: 0 },
  }
  private at: [number, number, number] | null = null

  constructor(anisotropy = 8) {
    const map = flecks()
    map.anisotropy = anisotropy
    this.uniforms.map.value = map
    const side = CELLS + 1
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(side * side * 3), 3))
    const index: number[] = []
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const a = j * side + i
        index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
      }
    }
    geometry.setIndex(index)
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      // what is drawn is the ground already there, times twice this: mid grey leaves it as it was
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `
        varying vec2 where;
        void main() {
          // the sheet's corners are given in the world's own east and south, so the flecks stay put on the ground
          where = position.xz;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform vec2 centre;
        uniform float reach;
        uniform float strength;
        varying vec2 where;
        void main() {
          float fade = (1.0 - smoothstep(reach * 0.45, reach, distance(where, centre))) * strength;
          // blades and tufts at two sizes, the second turned so the two do not line up
          float fine = texture2D(map, where / 1.7).r - 0.5;
          float coarse = texture2D(map, where.yx / 6.3 + 0.37).r - 0.5;
          float tone = 0.5 + (fine * 0.75 + coarse * 0.55) * fade * 0.6;
          gl_FragColor = vec4(vec3(tone), 1.0);
        }`,
    })
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 0.5
    this.mesh.visible = false
  }

  /**
   * Lay the sheet under the aircraft. `ground` is the height of the ground the wheels use;
   * `lift` is how far the ground you see sits above that (Google's ground; otherwise nothing).
   */
  update(e: number, n: number, u: number, ground: Ground, lift = 0) {
    const height = u - ground(e, n)
    const strength = Math.min(1, Math.max(0, (GONE_BY - height) / (GONE_BY - FULL_BELOW)))
    this.mesh.visible = strength > 0.01
    if (!this.mesh.visible) return
    this.uniforms.strength.value = strength
    this.uniforms.centre.value.set(e, -n)
    // the sheet moves a whole square at a time, so its corners always sit at the same places on the ground
    const ce = Math.round(e / CELL) * CELL
    const cn = Math.round(n / CELL) * CELL
    if (this.at && this.at[0] === ce && this.at[1] === cn && Math.abs(this.at[2] - lift) < 0.02) return
    this.at = [ce, cn, lift]
    const position = this.mesh.geometry.attributes.position as THREE.BufferAttribute
    const side = CELLS + 1
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const pe = ce + (i - CELLS / 2) * CELL
        const pn = cn + (CELLS / 2 - j) * CELL
        position.setXYZ(j * side + i, pe, ground(pe, pn) + lift + 0.04, -pn)
      }
    }
    position.needsUpdate = true
  }
}
