import * as THREE from 'three'

// A plain sky: pale at the horizon, blue overhead, with a soft sun. Distant
// ground fades to the horizon colour, so the edge of the scenery never shows.

export const HORIZON = new THREE.Color(0xbfd3e3)
const ZENITH = new THREE.Color(0x3f7fc4)

export function makeSky(sunDirection: THREE.Vector3): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      horizon: { value: HORIZON },
      zenith: { value: ZENITH },
      sun: { value: sunDirection.clone().normalize() },
      // inside cloud the sky goes the colour of the cloud: how far in (0 to 1), and that colour
      veil: { value: 0 },
      cloud: { value: new THREE.Color(0xe9edf0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 dir;
      void main() {
        dir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 sun;
      uniform float veil;
      uniform vec3 cloud;
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, zenith, pow(up, 0.55));
        float s = max(dot(d, sun), 0.0);
        col += vec3(1.0, 0.95, 0.85) * (pow(s, 600.0) * 1.5 + pow(s, 12.0) * 0.12);
        col = mix(col, cloud, veil);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), material)
  sky.renderOrder = -1
  sky.frustumCulled = false
  return sky
}
