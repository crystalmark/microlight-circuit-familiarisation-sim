import * as THREE from 'three'
import { directions } from './circuit.ts'
import type { Pack } from './scenery.ts'

// A runway drawn by the sim itself, laid over the ground where the airfield's file says the
// runway is. The aerial photo is a few tens of centimetres to the pixel, which is a smear
// from the height of a landing; this is drawn afresh for every pixel of the view, so it is
// sharp at any distance.
//
// - A hard runway is asphalt with white paint: lines down the edges, a broken line down the
//   middle, bars across each threshold and the runway's number at each end. The markings are
//   the usual ones, sized to the runway; what is really painted on each has not been checked.
// - A grass runway keeps the photo's own grass and is only made a little paler, with a
//   mower's stripes, so it still matches the field round it.
// - A beach is left as it is.
//
// It is a strip of small squares that follows the ground, each corner on a footing, so that
// on Google's ground it is stood on Google's surface like the fences and markers.

type Point = [number, number]
type Ground = (e: number, n: number) => number
type Runway = Pack['runways'][number]

/** How far above the ground it is drawn, metres: enough not to fight with the ground under it. */
const LIFT = 0.08

/** White flecks on mid grey that repeat without a join: the grain of the asphalt and of worn paint. */
function grain(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const c = canvas.getContext('2d')!
  const image = c.createImageData(size, size)
  let seed = 23
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < size * size; i++) {
    const v = 90 + rand() * 120
    image.data.set([v, v, v, 255], i * 4)
  }
  c.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.NoColorSpace
  return texture
}

/** The two numbers, side by side: the one painted at the runway's first end on the left. */
function numberPair(a: string, b: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const c = canvas.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, 1024, 512)
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = '700 500px "Arial Narrow", "Helvetica Neue", Arial, sans-serif'
  // each figure fills its half, squeezed to fit if it is wide
  c.fillText(a, 256, 276, 430)
  c.fillText(b, 768, 276, 430)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  texture.anisotropy = 8
  return texture
}

const VERTEX = /* glsl */ `
  attribute vec2 strip;
  varying vec2 at;
  varying float away;
  #include <fog_pars_vertex>
  void main() {
    at = strip;
    vec4 mvPosition = viewMatrix * vec4(position, 1.0);
    away = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`

/** Shared by both kinds: 1 where x is past the edge, with the step one pixel wide. */
const STEPS = /* glsl */ `
  float past(float edge, float x) {
    float w = max(fwidth(x), 0.0001);
    return smoothstep(edge - w, edge + w, x);
  }
  float between(float lo, float hi, float x) {
    return past(lo, x) * (1.0 - past(hi, x));
  }`

const HARD = /* glsl */ `
  uniform sampler2D grain;
  uniform sampler2D numbers;
  uniform float len;
  uniform float wid;
  uniform float line;      // width of the painted lines
  uniform float dash;      // length of each piece of the middle line, and of the gap
  uniform float keyFrom;   // the threshold bars: how far in they start, how long, and how wide each is
  uniform float keyLen;
  uniform float keyWide;
  uniform float numFrom;   // the number: how far in it starts, how tall and how wide
  uniform float numTall;
  uniform float numWide;
  varying vec2 at;
  varying float away;
  #include <fog_pars_fragment>
  ${STEPS}
  void main() {
    float x = at.x;
    float y = at.y;
    float end = min(y, len - y);
    float far = step(len * 0.5, y);
    // across, as seen landing from the nearer end: + to the right
    float xr = mix(x, -x, far);
    float fine = texture2D(grain, vec2(x, y) / 1.9).r;
    float coarse = texture2D(grain, vec2(y, x) / 13.0 + 0.31).r;
    // asphalt: dark grey, mottled, a little paler where the wheels run
    vec3 colour = vec3(0.235, 0.24, 0.25) * (0.8 + 0.3 * fine + 0.16 * coarse);
    colour *= 1.0 + 0.07 * (1.0 - smoothstep(0.08, 0.3, abs(x) / wid));
    float paint = 0.0;
    float inset = line * 1.5;
    paint = max(paint, between(wid * 0.5 - inset - line, wid * 0.5 - inset, abs(x)));
    // the middle line, from one number to the other
    float from = numFrom + numTall + dash * 0.4;
    paint = max(paint, between(-line * 0.5, line * 0.5, x) * between(0.0, dash, mod(y - from, dash * 1.7)) * between(from, len - from, y));
    // threshold bars: stripes along the runway, either side of the middle, inside the edge lines
    float bars = between(0.0, keyWide, mod(abs(x) - keyWide * 0.5, keyWide * 2.0)) * (1.0 - past(wid * 0.5 - inset - line - keyWide * 0.6, abs(x)));
    paint = max(paint, bars * between(keyFrom, keyFrom + keyLen, end));
    // the number, its foot towards the threshold
    vec2 n = vec2(xr / numWide + 0.5, (end - numFrom) / numTall);
    if (n.x > 0.0 && n.x < 1.0 && n.y > 0.0 && n.y < 1.0) paint = max(paint, texture2D(numbers, vec2((n.x + far) * 0.5, n.y)).r);
    // paint is worn where the grain is dark
    colour = mix(colour, vec3(0.86, 0.86, 0.84) * (0.78 + 0.28 * fine), paint * (0.82 + 0.18 * coarse));
    // the figures above are as they look; the renderer wants them linear
    gl_FragColor = vec4(pow(colour, vec3(2.2)), 1.0);
    #include <fog_fragment>
    #include <colorspace_fragment>
  }`

const GRASS = /* glsl */ `
  uniform float len;
  uniform float wid;
  uniform float strength;
  varying vec2 at;
  varying float away;
  void main() {
    float x = at.x;
    float end = min(at.y, len - at.y);
    // soft at the edges and the ends, and gone in the distance, where the photo does well enough
    float m = strength * (1.0 - smoothstep(wid * 0.5 - 0.7, wid * 0.5, abs(x))) * smoothstep(0.0, 3.0, end) * (1.0 - smoothstep(900.0, 2200.0, away));
    // the mower's stripes, each as wide as a cut
    float stripes = clamp(sin(x * 3.14159 / 1.5) * 4.0, -1.0, 1.0);
    // mown grass is paler and a little yellower than what is left to grow
    vec3 tone = vec3(1.0) + m * (vec3(0.16, 0.135, 0.02) + 0.055 * stripes);
    // what is drawn is the ground already there, times twice this
    gl_FragColor = vec4(0.5 * tone, 1.0);
  }`

let sharedGrain: THREE.CanvasTexture | null = null

/**
 * The surface for one runway, or null where none is drawn (a beach). Each corner of the mesh
 * is given the footing it stands on, as the walls and fences are.
 */
export function buildRunwaySurface(rw: Runway, ground: Ground, footingAt: (e: number, n: number) => number): { mesh: THREE.Mesh; footing: Uint32Array } | null {
  const kind = rw.surface ?? 'long-grass'
  if (kind === 'sand') return null
  const [a, z] = rw.ends
  const length = Math.hypot(z[0] - a[0], z[1] - a[1])
  if (length < 20 || rw.widthM < 3) return null
  const along: Point = [(z[0] - a[0]) / length, (z[1] - a[1]) / length]
  // to the right, facing from the first end to the second
  const right: Point = [along[1], -along[0]]
  // squares small enough to follow the ground, but not so many on a long runway that standing it on Google's ground takes an age
  const rows = Math.max(2, Math.ceil(length / Math.min(6, Math.max(2.5, length / 220))))
  const cols = Math.max(2, Math.ceil(rw.widthM / 7))
  const positions: number[] = []
  const strip: number[] = []
  const footing: number[] = []
  const index: number[] = []
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const d = (j / rows) * length
      const x = (i / cols - 0.5) * rw.widthM
      const e = a[0] + along[0] * d + right[0] * x
      const n = a[1] + along[1] * d + right[1] * x
      positions.push(e, ground(e, n) + LIFT, -n)
      strip.push(x, d)
      footing.push(footingAt(e, n))
      if (j < rows && i < cols) {
        const v = j * (cols + 1) + i
        index.push(v, v + 1, v + cols + 1, v + 1, v + cols + 2, v + cols + 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('strip', new THREE.Float32BufferAttribute(strip, 2))
  geometry.setIndex(index)

  let material: THREE.ShaderMaterial
  if (kind === 'hard') {
    const w = rw.widthM
    // The usual markings, drawn to the runway's size: full size on a wide, long runway, and
    // smaller on a short or narrow one so that they still fit.
    const size = Math.min(1, w / 30, length / 1200 + 0.35)
    const [first, second] = directions(rw)
    sharedGrain ??= grain()
    const numTall = Math.max(3.5, 9 * size)
    const keyFrom = Math.max(2, 6 * size)
    const keyLen = Math.max(8, 30 * size)
    material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          len: { value: length },
          wid: { value: w },
          line: { value: Math.max(0.2, 0.45 * size) },
          dash: { value: Math.max(10, 30 * size) },
          keyFrom: { value: keyFrom },
          keyLen: { value: keyLen },
          keyWide: { value: Math.max(0.6, 1.8 * size) },
          numFrom: { value: keyFrom + keyLen + Math.max(4, 12 * size) },
          numTall: { value: numTall },
          numWide: { value: Math.min(w * 0.6, numTall * 0.95) },
        },
      ]),
      vertexShader: VERTEX,
      fragmentShader: HARD,
      fog: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    })
    // (textures are set after the merge, which would otherwise copy them)
    material.uniforms.grain = { value: sharedGrain }
    material.uniforms.numbers = { value: numberPair(first.number, second.number) }
  } else {
    material = new THREE.ShaderMaterial({
      uniforms: { len: { value: length }, wid: { value: rw.widthM }, strength: { value: kind === 'short-grass' ? 1 : 0.55 } },
      vertexShader: VERTEX.replace('#include <fog_pars_vertex>', '').replace('#include <fog_vertex>', ''),
      fragmentShader: GRASS,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    })
  }
  const mesh = new THREE.Mesh(geometry, material)
  // it moves up and down with the ground it is stood on, so do not judge what is in view by where it began
  mesh.frustumCulled = false
  mesh.renderOrder = kind === 'hard' ? 0 : 0.4
  return { mesh, footing: Uint32Array.from(footing) }
}
