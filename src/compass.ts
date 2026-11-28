import * as THREE from 'three'

// A magnetic compass of the kind clamped to a flexwing's front strut: a card floating in a
// bowl, read against a line on the side facing the pilot.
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
  /** Its origin is the middle of the card. The side read is towards +z. */
  readonly group = new THREE.Group()
  private readonly card: THREE.Mesh
  private shown: number | null = null

  constructor(anisotropy = 8) {
    const texture = new THREE.CanvasTexture(paintCard())
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = anisotropy
    texture.wrapS = THREE.RepeatWrapping
    this.card = new THREE.Mesh(cardBand(), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }))
    this.group.add(this.card)

    const black = new THREE.MeshLambertMaterial({ color: 0x17191c })
    const part = (g: THREE.BufferGeometry, material: THREE.Material = black) => {
      const mesh = new THREE.Mesh(g, material)
      this.group.add(mesh)
      return mesh
    }
    // the bowl's rims above and below the card, and the dark inside of it
    const rim = CARD_R + 0.007
    part(new THREE.CylinderGeometry(rim, rim * 0.82, 0.014, 28)).position.y = CARD_H / 2 + 0.007
    part(new THREE.CylinderGeometry(rim * 0.9, rim, 0.012, 28)).position.y = -CARD_H / 2 - 0.006
    part(new THREE.CylinderGeometry(CARD_R - 0.004, CARD_R - 0.004, CARD_H, 20), new THREE.MeshBasicMaterial({ color: 0x050506 }))
    // the back of the bowl, which is what is clamped to the strut
    const back = part(new THREE.CylinderGeometry(rim, rim, CARD_H + 0.024, 28, 1, false, Math.PI / 2, Math.PI))
    back.position.y = 0.001
    // the line it is read against, on the side towards the pilot
    const line = part(new THREE.BoxGeometry(0.0022, CARD_H + 0.004, 0.0012), new THREE.MeshBasicMaterial({ color: 0xff7a1a }))
    line.position.z = CARD_R + 0.0016
  }

  /** Turn the card. `nose` is where the nose points, radians clockwise from north. */
  update(dt: number, nose: number) {
    if (this.shown === null || dt <= 0) this.shown ??= nose
    else {
      // the short way round, a little behind the turn
      const gap = Math.atan2(Math.sin(nose - this.shown), Math.cos(nose - this.shown))
      this.shown += gap * Math.min(1, dt / SETTLE_S)
    }
    // the aircraft turns clockwise under a card that stays put
    this.card.rotation.y = this.shown
  }
}
