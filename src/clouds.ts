import * as THREE from 'three'

// Low cloud at circuit height: patches of thin, hazy cloud that drift with the wind. A
// microlight may not fly through cloud, so this is for seeing what it is to arrive at an
// airfield, or fly its circuit, with scraps of cloud at the height you would want to be:
// the airfield comes and goes behind them, and the published circuit may not be flyable.
//
// Each cloud is a handful of big soft puffs. They are all the same pale colour and never
// more than a thin veil each, so they build up where they overlap and it does not matter
// what order they are drawn in: the whole sky of them is one draw. Inside a cloud the view
// whites out, which is done with the scene's fog (see `veil`), not by the puffs.
//
// The clouds fill a square that follows the aircraft; one that drifts out of one side comes
// back in at the other, faded out at the edge so that it is not seen to happen.

export type Cover = 'none' | 'few' | 'scattered' | 'broken'
export const COVERS: Cover[] = ['none', 'few', 'scattered', 'broken']

/** The square the clouds fill, metres across, centred on the aircraft. */
const FIELD = 6000
/** How many clouds are in it for each amount of cover. */
const COUNT: Record<Cover, number> = { none: 0, few: 10, scattered: 26, broken: 48 }
const PUFFS = 9
const MOST = COUNT.broken * PUFFS
/** The colour of the cloud, and so of the view from inside one. */
export const CLOUD = new THREE.Color(0xe9edf0)

interface Puff {
  /** Where it is in the field, metres from the field's own corner, and above the layer's middle. */
  x: number
  z: number
  up: number
  /** Half its width and half its height, metres. */
  wide: number
  tall: number
  seed: number
}

/** Soft blotches that repeat without a join, to break up the puffs' edges. */
function blotches(): THREE.DataTexture {
  const size = 64
  let seed = 5
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  // a coarse grid of random values, smoothed up to the full size
  const coarse = 8
  const grid = Array.from({ length: coarse * coarse }, rand)
  const at = (i: number, j: number) => grid[(((j % coarse) + coarse) % coarse) * coarse + (((i % coarse) + coarse) % coarse)]
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * coarse
      const fy = (y / size) * coarse
      const i = Math.floor(fx)
      const j = Math.floor(fy)
      const u = fx - i
      const v = fy - j
      const su = u * u * (3 - 2 * u)
      const sv = v * v * (3 - 2 * v)
      const value = (at(i, j) * (1 - su) + at(i + 1, j) * su) * (1 - sv) + (at(i, j + 1) * (1 - su) + at(i + 1, j + 1) * su) * sv
      data.fill(Math.round(value * 255), (y * size + x) * 4, (y * size + x) * 4 + 4)
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

export class Clouds {
  readonly mesh: THREE.Mesh
  /** How far into cloud the eye is: 0 in clear air, 1 deep inside. */
  veil = 0
  private puffs: Puff[] = []
  private cover: Cover = 'none'
  /** How far the whole field has drifted with the wind, metres. */
  private drift = new THREE.Vector2()
  /** The height of the middle of the layer, metres above the sim's zero. */
  private level = 300
  private readonly places: THREE.InstancedBufferAttribute
  private readonly shapes: THREE.InstancedBufferAttribute
  private readonly uniforms = { blotches: { value: blotches() }, colour: { value: CLOUD }, reach: { value: FIELD / 2 }, eye: { value: new THREE.Vector3() } }

  constructor() {
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.places = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3)
    this.shapes = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3)
    this.places.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('place', this.places)
    geometry.setAttribute('shape', this.shapes)
    geometry.instanceCount = 0
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        attribute vec3 place;
        attribute vec3 shape;   // half width, half height, and a number of its own
        uniform float reach;
        uniform vec3 eye;
        varying vec2 across;
        varying float own;
        varying float thin;
        void main() {
          across = position.xy;
          own = shape.z;
          // Each puff is a flat card turned to face the eye: to face where the eye is, with
          // its top edge level in the world. (It used to be turned to face the way the eye
          // was looking, top edge along the top of the picture. On a screen that looks the
          // same. In a headset every cloud tipped over as the head tilted or the aircraft
          // banked, and each eye, looking a slightly different way, had the cards turned
          // differently.)
          vec3 toEye = eye - place;
          float level = length(toEye.xz);
          vec3 look = toEye / max(length(toEye), 0.001);
          vec3 right = level > 0.001 ? vec3(toEye.z, 0.0, -toEye.x) / level : vec3(1.0, 0.0, 0.0);
          vec3 up = cross(look, right);
          vec3 corner = place + right * (position.x * shape.x) + up * (position.y * shape.y);
          vec4 middle = viewMatrix * vec4(place, 1.0);
          float away = length(middle.xyz);
          // gone at the edge of the field, where clouds come and go, and thinned right down
          // close to: from inside, the whiting-out of the view does the work
          thin = (1.0 - smoothstep(reach * 0.72, reach * 0.98, length(place.xz - cameraPosition.xz))) * smoothstep(shape.x * 0.35, shape.x * 1.6, away);
          gl_Position = projectionMatrix * viewMatrix * vec4(corner, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D blotches;
        uniform vec3 colour;
        varying vec2 across;
        varying float own;
        varying float thin;
        void main() {
          float r = length(across);
          // ragged at the edge: the blotches move the edge in and out
          float ragged = texture2D(blotches, across * 0.35 + own).r;
          float body = 1.0 - smoothstep(0.25 + 0.3 * ragged, 1.0, r);
          // a veil, not a wall: one puff never hides what is behind it
          float alpha = body * body * 0.34 * thin;
          // a little greyer underneath
          vec3 shade = colour * (0.93 + 0.07 * smoothstep(-0.6, 0.5, across.y));
          gl_FragColor = vec4(shade, alpha);
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
    this.mesh.visible = false
  }

  /** How much cloud there is. The same amount always gives the same sky. */
  setCover(cover: Cover) {
    this.cover = cover
    this.puffs = []
    let seed = 41
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    for (let c = 0; c < COUNT[cover]; c++) {
      const cx = rand() * FIELD
      const cz = rand() * FIELD
      // a cloud is a few hundred metres across, built of rounded puffs a third of that
      const size = 150 + rand() * 230
      const lift = (rand() - 0.5) * 40
      for (let p = 0; p < PUFFS; p++) {
        const angle = rand() * Math.PI * 2
        const out = Math.sqrt(rand()) * size
        const wide = 90 + rand() * 80
        // (a puff is a card facing the eye, so it cannot be much flatter than it is wide or it
        // would look like a bar from above)
        this.puffs.push({ x: cx + Math.cos(angle) * out, z: cz + Math.sin(angle) * out * 0.75, up: lift + (rand() - 0.5) * 30, wide, tall: wide * (0.36 + rand() * 0.1), seed: rand() * 7 })
      }
    }
    this.puffs.forEach((p, i) => this.shapes.setXYZ(i, p.wide, p.tall, p.seed))
    this.shapes.needsUpdate = true
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.puffs.length
    this.mesh.visible = this.puffs.length > 0
    if (!this.puffs.length) this.veil = 0
  }

  get covering(): Cover {
    return this.cover
  }

  /** Put the middle of the layer at this height, metres above the sim's zero: the circuit height. */
  setLevel(height: number) {
    this.level = height
  }

  /**
   * Move the clouds with the wind and lay them out round the eye. `wind` is where the air is
   * going, m/s east and north; `eye` is in the world's own axes (x east, y up, z south).
   */
  update(dt: number, wind: { e: number; n: number }, eye: THREE.Vector3) {
    if (!this.puffs.length) return
    this.uniforms.eye.value.copy(eye)
    this.drift.x += wind.e * dt
    this.drift.y -= wind.n * dt
    let thickest = 0
    const half = FIELD / 2
    this.puffs.forEach((p, i) => {
      // where it is now, brought back into the square round the eye
      const x = eye.x + ((((p.x + this.drift.x - eye.x + half) % FIELD) + FIELD) % FIELD) - half
      const z = eye.z + ((((p.z + this.drift.y - eye.z + half) % FIELD) + FIELD) % FIELD) - half
      const y = this.level + p.up
      this.places.setXYZ(i, x, y, z)
      // how far inside this puff the eye is: 1 at its middle, 0 at its edge
      const flat = Math.hypot(eye.x - x, eye.z - z) / (p.wide * 0.8)
      const high = Math.abs(eye.y - y) / (p.tall * 0.9)
      const inside = 1 - Math.hypot(flat, high)
      if (inside > 0) thickest += inside
    })
    this.places.needsUpdate = true
    // a little way into one puff is already thick haze; overlapping puffs are thicker still
    const now = Math.min(1, thickest * 1.6)
    // the view does not snap: it thickens and clears over a moment
    this.veil += (now - this.veil) * Math.min(1, dt / 0.4)
  }
}
