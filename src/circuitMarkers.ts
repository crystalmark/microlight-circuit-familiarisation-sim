import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { joinIsTextbook, legName, overheadFt, type CircuitPoint, type Direction, type Leg } from './circuit'
import type { Calls } from './radio'

// Guidance drawn in the sky, for a circuit or an overhead join: a line to follow, a gate
// to fly through every 250 m, and the name of each leg. Green where it climbs, white where
// it is level, amber where it comes down, and violet for the circle over the airfield that
// begins an overhead join. An overhead join also carries a large sign above the circle,
// to be seen from a few miles out.

const CLIMBING = new THREE.Color(0x66ff8a)
const LEVEL = new THREE.Color(0xf2f6ff)
const DESCENDING = new THREE.Color(0xffb347)
const OVERHEAD = new THREE.Color(0xa070ff)
const GATE_EVERY = 250
const GATE_W = 60
const GATE_H = 36
const BAR = 1.6
/** Keep the markers at least this far above the ground where a hill comes up under the circuit. */
const CLEAR = 20
/** The line is drawn only where the circuit is this far above the airfield, metres. */
const LINE_ABOVE = 4

const TITLE_PX = 96
const SAY_PX = 40

/**
 * A sign: words on a flat board, standing upright. `height` is how tall its own line of
 * words stands, in metres; it is as wide as its words need. `say` adds one small line under
 * them: the key words of the radio call made there. It is turned to face the aircraft by
 * `face()` below. (It used to be a sprite, which turns with the eye: in the headset that
 * made every sign swing as the head moved.)
 */
function labelBoard(text: string, height = 28, background = 'rgba(8, 14, 20, 0.6)', say?: string): THREE.Mesh {
  const canvas = document.createElement('canvas')
  const font = '700 54px system-ui, sans-serif'
  const sayFont = 'italic 600 29px system-ui, sans-serif'
  const spoken = say ? `\u201c${say}\u201d` : ''
  const measure = canvas.getContext('2d')!
  const widthOf = (words: string, f: string) => {
    measure.font = f
    return measure.measureText(words).width
  }
  canvas.width = Math.ceil(Math.max(widthOf(text, font), spoken ? widthOf(spoken, sayFont) : 0)) + 44
  canvas.height = TITLE_PX + (spoken ? SAY_PX : 0)
  const c = canvas.getContext('2d')!
  c.fillStyle = background
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = font
  c.fillStyle = '#ffffff'
  c.fillText(text, canvas.width / 2, spoken ? 48 : 52)
  if (spoken) {
    c.font = sayFont
    c.fillStyle = '#ffe9a8'
    c.fillText(spoken, canvas.width / 2, TITLE_PX + SAY_PX / 2 - 8)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  const scale = height / TITLE_PX
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(canvas.width * scale, canvas.height * scale),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, fog: false, depthWrite: false }),
  )
  board.userData.sign = true
  board.userData.tall = canvas.height * scale
  return board
}

export class CircuitMarkers {
  readonly group = new THREE.Group()
  private readonly material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, fog: false, depthWrite: false })
  private signs: THREE.Mesh[] = []

  constructor(private readonly groundHeight: (e: number, n: number) => number) {
    this.group.visible = false
  }

  /**
   * Show this circuit or overhead join, or none. `runwayHeight` is the height of the runway
   * above sea level. With `calls`, each sign also carries the key words of the call to make
   * there, in one small line. (The full calls were tried on the signs: they were big enough
   * to get in the way of flying. The moving map now gives the full call when it is due.)
   */
  show(direction: Direction | null, path: CircuitPoint[] = [], runwayHeight = 0, calls?: Calls) {
    for (const child of [...this.group.children]) {
      this.group.remove(child)
      const mesh = child as THREE.Mesh
      mesh.geometry?.dispose()
      if (mesh.userData.sign) {
        const material = mesh.material as THREE.MeshBasicMaterial
        material.map?.dispose()
        material.dispose()
      }
    }
    this.signs = []
    this.group.visible = direction !== null && path.length > 2
    if (!direction || path.length < 3) return

    // where each point is in the world: x east, y up, z south
    const place = (p: CircuitPoint) => new THREE.Vector3(p.e, Math.max(runwayHeight + p.aal, this.groundHeight(p.e, p.n) + (p.aal > 1 ? CLEAR : 1.5)), -p.n)
    const world = path.map(place)
    const colourAt = (i: number) => {
      if (path[i].leg === 'overhead') return OVERHEAD
      const a = path[Math.max(0, i - 1)].aal
      const b = path[Math.min(path.length - 1, i + 1)].aal
      return b - a > 0.3 ? CLIMBING : b - a < -0.3 ? DESCENDING : LEVEL
    }

    // The line: a thin tube, so it shows from any side. It is left out along the ground. There
    // it ran down the middle of the runway at the height of the pilot's head: unseen from
    // inside, and a pale wall across half the view from a start a metre or two to one side.
    const sides = 5
    let run: number[] = []
    const draw = () => {
      if (run.length >= 3) {
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(run.map((i) => world[i]), false, 'centripetal'), run.length - 1, 1.3, sides, false)
        const colours = new Float32Array(tube.attributes.position.count * 3)
        run.forEach((i, ring) => {
          const c = colourAt(i)
          for (let k = 0; k <= sides; k++) c.toArray(colours, (ring * (sides + 1) + k) * 3)
        })
        tube.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        this.group.add(new THREE.Mesh(tube, this.material))
      }
      run = []
    }
    for (let i = 0; i < path.length; i++) {
      if (path[i].aal > LINE_ABOVE) run.push(i)
      else draw()
    }
    draw()

    // the gates: frames set square across the line
    const bars: THREE.BufferGeometry[] = []
    let next = GATE_EVERY / 2
    for (let i = 1; i < path.length - 1; i++) {
      if (path[i].along < next || path[i].aal < 12) continue
      next = path[i].along + GATE_EVERY
      const ahead = world[i + 1].clone().sub(world[i - 1])
      ahead.y = 0
      const turn = new THREE.Matrix4().makeRotationY(Math.atan2(ahead.x, ahead.z))
      const c = colourAt(i)
      const bar = (w: number, h: number, x: number, y: number) => {
        const g = new THREE.BoxGeometry(w, h, BAR).translate(x, y, 0).applyMatrix4(turn).translate(world[i].x, world[i].y, world[i].z)
        const cols = new Float32Array(g.attributes.position.count * 3)
        for (let k = 0; k < g.attributes.position.count; k++) c.toArray(cols, k * 3)
        g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
        bars.push(g)
      }
      bar(GATE_W, BAR, 0, GATE_H / 2)
      bar(GATE_W, BAR, 0, -GATE_H / 2)
      bar(BAR, GATE_H, GATE_W / 2, 0)
      bar(BAR, GATE_H, -GATE_W / 2, 0)
    }
    if (bars.length) this.group.add(new THREE.Mesh(mergeGeometries(bars)!, this.material))

    // the name of each leg, half-way along it and just above the gates
    const ft = (n: number) => n.toLocaleString('en-GB')
    const legs: Leg[] = ['overhead', 'deadside', 'join', 'upwind', 'crosswind', 'downwind', 'base', 'final']
    for (const leg of legs) {
      const on = path.map((p, i) => ({ p, i })).filter(({ p }) => p.leg === leg && p.aal > 12)
      if (!on.length) continue
      const mid = on[Math.floor(on.length / 2)]
      // heights on the signs are above the airfield, as the altimeter reads them on QFE
      const height = Math.round(Math.max(0, mid.p.aal - (direction.raiseM ?? 0)) / 0.3048 / 50) * 50
      // a circuit nobody has published is the usual left-hand at 1,000 ft: say so where it is read
      const guess = direction.assumed ? ' · ASSUMED' : ''
      const text =
        leg === 'overhead' ? `OVERHEAD ${direction.number} · ${ft(overheadFt(direction))} ft`
        : leg === 'deadside' ? `${legName(leg)} · to ${ft(direction.heightFt)} ft`
        : leg === 'join' ? `${legName(leg)} · ${ft(direction.heightFt)} ft`
        : leg === 'downwind' ? `${legName(leg)} ${direction.number} · ${ft(direction.heightFt)} ft${guess}`
        : leg === 'final' ? `FINAL ${direction.number}${direction.pattern?.finalTurnMinFt ? ` · turn not below ${direction.pattern.finalTurnMinFt} ft` : ''}`
        : `${legName(leg)} · ${ft(height)} ft`
      // the call for this leg. The climb-out has none: the one before take-off is made on
      // the ground, and the plaque by the radio shows it there.
      const say = !calls || leg === 'upwind' ? undefined : calls.brief.legs[leg]
      const sign = labelBoard(text, 28, undefined, say)
      // its bottom edge stays where it was, however many lines it has
      sign.position.copy(world[mid.i]).add(new THREE.Vector3(0, GATE_H / 2 + 8 + sign.userData.tall / 2, 0))
      this.signs.push(sign)
      this.group.add(sign)
    }

    // an overhead join: a big sign above the middle of the circle, to be read on the way in
    const overhead = path.filter((p) => p.leg === 'overhead')
    if (overhead.length) {
      const centre = overhead.reduce((sum, p) => sum.add(place(p)), new THREE.Vector3()).divideScalar(overhead.length)
      const sign = labelBoard(`OVERHEAD JOIN · RUNWAY ${direction.number} ${direction.hand.toUpperCase()}-HAND${joinIsTextbook(direction) ? ' · TEXTBOOK, NOT PUBLISHED' : ''}`, 90, 'rgba(70, 40, 140, 0.85)')
      sign.position.copy(centre).add(new THREE.Vector3(0, 130, 0))
      this.signs.push(sign)
      this.group.add(sign)
    }
  }

  /**
   * Turn every sign to face the aircraft. They stay upright and turn only about the
   * vertical, so they hold still however the pilot's head moves. Call once a frame with
   * where the aircraft is in the world.
   */
  face(aircraft: THREE.Vector3) {
    if (!this.group.visible) return
    for (const sign of this.signs) sign.rotation.y = Math.atan2(aircraft.x - sign.position.x, aircraft.z - sign.position.z)
  }
}
