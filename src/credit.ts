// Whose ground it is: the name and copyright line that have to stay on show while Google's
// 3D ground is drawn.
//
// On the page it is a line at the foot. In the headset the page cannot be seen, and the
// line was on the moving map in letters 13 pixels high, with the count of megabytes in
// front of it: about five pixels of the headset's own, which is not on show in any useful
// sense, and with the map turned off (?map=0) it was nowhere at all. Now the name stands
// by itself in letters that can be read from the seat, with the copyright line under it,
// and without the map it is on a small plate where the map would be.

import * as THREE from 'three'

export interface Credit {
  /** Whose it is, to stand by itself: "Google". */
  by: string
  /** The copyright line sent with what is in view. */
  line: string
  /** Anything else worth a glance, small: how much is loaded. */
  status: string
}

/** Google's name and the rest of the line it sends, which may or may not begin with the name. */
export function googleCredit(sent: string, status = ''): Credit {
  const line = sent
    .replace(/^\s*google\s*[;,:·-]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return { by: 'Google', line, status }
}

/** How tall the credit is drawn, in pixels of a canvas `width` pixels wide standing for 0.3 m. */
export const CREDIT_PX = 58

/** Draw a credit with its foot at `bottom`, from `left`, no wider than `width`. */
export function drawCredit(c: CanvasRenderingContext2D, credit: Credit, left: number, bottom: number, width: number) {
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  c.font = '700 25px system-ui, sans-serif'
  const name = c.measureText(credit.by).width
  c.font = '600 17px system-ui, sans-serif'
  const wide = Math.min(width, Math.max(name + 24 + (credit.status ? c.measureText(credit.status).width + 20 : 0), c.measureText(credit.line).width + 24))
  c.fillStyle = 'rgba(10, 16, 20, 0.72)'
  c.fillRect(left, bottom - CREDIT_PX, wide, CREDIT_PX)
  c.fillStyle = '#ffffff'
  c.font = '700 25px system-ui, sans-serif'
  c.fillText(credit.by, left + 12, bottom - CREDIT_PX + 18)
  if (credit.status) {
    c.font = '600 14px system-ui, sans-serif'
    c.fillStyle = /FULL|NOT LOAD/i.test(credit.status) ? '#ffb347' : '#aeb9bf'
    c.fillText(credit.status, left + 12 + name + 16, bottom - CREDIT_PX + 19, Math.max(10, wide - name - 40))
  }
  c.font = '600 17px system-ui, sans-serif'
  c.fillStyle = '#e6ecef'
  c.fillText(credit.line, left + 12, bottom - 15, wide - 24)
}

/** The credit by itself on a small plate, for a cockpit with no moving map. */
export class CreditPlate {
  readonly group = new THREE.Group()
  private readonly canvas = document.createElement('canvas')
  private readonly texture: THREE.CanvasTexture
  private shown = ''

  constructor() {
    this.canvas.width = 800
    this.canvas.height = CREDIT_PX
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.3, (0.3 * CREDIT_PX) / 800), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false }))
    this.group.add(face)
    this.group.visible = false
  }

  set(credit: Credit | null) {
    const now = credit ? `${credit.by}|${credit.line}|${credit.status}` : ''
    if (now === this.shown) return
    this.shown = now
    this.group.visible = credit !== null
    const c = this.canvas.getContext('2d')!
    c.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (credit) drawCredit(c, credit, 0, CREDIT_PX, this.canvas.width)
    this.texture.needsUpdate = true
  }
}
