import * as THREE from 'three'

// A magnetic compass of the kind clamped to a flexwing's front strut: a card floating in a
// clear ball, read against a line on the side facing the pilot. The card stays level as the
// aircraft pitches and banks, as a floating one does.
//
// It reads the way a real one does. The card stays pointing north while the aircraft turns
// round it, and the pilot looks at the back of it, so the figures run the "wrong" way: flying
// north, 33 and W are to the right of the line and 3 and E to the left. To turn onto a
// heading that is showing to the left of the line, turn right.
//
// It shows the direction the nose is pointing, which in a crosswind is not the track over
// the ground that the moving map gives. Variation is left out: it is under 1 degree across
// most of Britain at present. Drawn larger than life, like the panel, so that it can be read
// in the headset.

/** The card: radius and height, metres. */
const CARD_R = 0.04
const CARD_H = 0.034
/** The ball it floats in: radius, metres. */
const BALL_R = 0.056
const UP = new THREE.Vector3(0, 1, 0)
/** The card's picture: pixels for each degree, and its height. */
const PX_PER_DEG = 4
const CARD_PX_H = 136
/** How long the card takes to catch up with a turn, seconds. A real one is lazier and swings. */
const SETTLE_S = 0.3

const LABELS: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }

function paintCard(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const wide = 360 * PX_PER_DEG
  canvas.width = wide
  canvas.height = CARD_PX_H
  const c = canvas.getContext('2d')!
  c.fillStyle = '#0d0e10'
  c.fillRect(0, 0, wide, CARD_PX_H)
  c.fillStyle = '#f2f2f2'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  // Headings run right to left across the picture, which is how they run round the back of
  // the card as the pilot sees it; each figure is drawn the right way round.
  for (let h = 0; h < 360; h += 5) {
    const x = wide - h * PX_PER_DEG
    const long = h % 10 === 0
    // drawn twice where it falls on the join, so no mark is cut in half
    for (const at of [x, x - wide]) c.fillRect(at - (long ? 2.5 : 1.5), CARD_PX_H - (long ? 38 : 24), long ? 5 : 3, long ? 38 : 24)
    if (h % 30 !== 0) continue
    const label = LABELS[h] ?? String(h / 10)
    c.font = `800 ${LABELS[h] ? 78 : 66}px system-ui, sans-serif`
    for (const at of [x, x - wide]) c.fillText(label, at, 46)
  }
  return canvas
}

/** The side of the card: a band round the outside, each part carrying the heading read there. */
function cardBand(): THREE.BufferGeometry {
  const steps = 72
  const positions: number[] = []
  const uvs: number[] = []
  const index: number[] = []
  for (let i = 0; i <= steps; i++) {
    const heading = (i / steps) * 360
    // the figure for a heading sits on the opposite side of the card, the side towards the pilot when flying it
    const bearing = ((heading + 180) * Math.PI) / 180
    const x = Math.sin(bearing) * CARD_R
    const z = -Math.cos(bearing) * CARD_R
    positions.push(x, -CARD_H / 2, z, x, CARD_H / 2, z)
    const u = 1 - heading / 360
    uvs.push(u, 0, u, 1)
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.setIndex(index)
  return g
}

export class Compass {
  /** Its origin is the middle of the ball. The side read is towards +z. */
  readonly group = new THREE.Group()
  /** The card and what is fixed to it: it floats level inside the ball, pointing north. */
  private readonly float = new THREE.Group()
  private shown: number | null = null
  private readonly housing = new THREE.Quaternion()
  private readonly turn = new THREE.Quaternion()

  constructor(anisotropy = 8) {
    const texture = new THREE.CanvasTexture(paintCard())
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = anisotropy
    texture.wrapS = THREE.RepeatWrapping
    const dark = new THREE.MeshBasicMaterial({ color: 0x0d0e10 })
    this.float.add(new THREE.Mesh(cardBand(), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })))
    // the card's domed top and flat underside, so that it is a solid float and not a hoop
    const top = new THREE.Mesh(new THREE.ConeGeometry(CARD_R, 0.012, 32), dark)
    top.position.y = CARD_H / 2 + 0.006
    const under = new THREE.Mesh(new THREE.CircleGeometry(CARD_R, 32), dark)
    under.rotation.x = Math.PI / 2
    under.position.y = -CARD_H / 2
    this.float.add(top, under)
    this.group.add(this.float)

    const black = new THREE.MeshLambertMaterial({ color: 0x17191c, side: THREE.DoubleSide })
    // The ball: black round the back, where it is clamped to the strut, and clear round the
    // front, with a little shine on it.
    this.group.add(new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 20, Math.PI, Math.PI), black))
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_R + 0.0008, 32, 20, 0, Math.PI),
      new THREE.MeshPhongMaterial({ color: 0xd5e6f2, specular: 0xffffff, shininess: 140, transparent: true, opacity: 0.16, depthWrite: false }),
    )
    glass.renderOrder = 2
    this.group.add(glass)
    // the collar the two halves meet in, and the foot it stands on
    this.group.add(new THREE.Mesh(new THREE.TorusGeometry(BALL_R + 0.001, 0.0028, 8, 40), black))
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(BALL_R * 0.55, BALL_R * 0.7, 0.014, 24), black)
    foot.position.y = -BALL_R - 0.002
    this.group.add(foot)
    // the line it is read against, fixed to the ball on the side towards the pilot
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.0022, CARD_H + 0.012, 0.0012), new THREE.MeshBasicMaterial({ color: 0xff7a1a }))
    line.position.z = CARD_R + 0.004
    this.group.add(line)
  }

  /** Turn the card. `nose` is where the nose points, radians clockwise from north. */
  update(dt: number, nose: number) {
    if (this.shown === null || dt <= 0) this.shown ??= nose
    else {
      // the short way round, a little behind the turn
      const gap = Math.atan2(Math.sin(nose - this.shown), Math.cos(nose - this.shown))
      this.shown += gap * Math.min(1, dt / SETTLE_S)
    }
    // The card stays level and pointing north while the aircraft, and the ball with it,
    // turn, pitch and bank round it: so undo whatever the ball is doing, then put back the
    // little the card is behind the turn.
    this.group.getWorldQuaternion(this.housing)
    this.float.quaternion.copy(this.housing).invert().multiply(this.turn.setFromAxisAngle(UP, this.shown - nose))
  }
}
