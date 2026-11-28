import * as THREE from 'three'
import { legName, nearestOnPath, type CircuitPoint, type Leg } from './circuit'
import { wrapCall, type Calls } from './radio'
import type { Scenery } from './scenery'
import type { FlightModel } from './sim/flightModel'

// A tablet on the dash showing a moving map: the airfield's own aerial photos, turned so
// that the way you are heading is up, with the runways, where you have been, a line home
// and a strip of figures along the bottom. It is not an aviation chart: there is no
// airspace on it. A band under the top strip says which guidance is drawn in the sky (a
// circuit, an overhead join, or none) and which leg of it you are on.

const W = 800 // the screen, in pixels
const H = 560
const SCREEN_W = 0.3 // and in metres: a 12-inch tablet on its side, a little over life size so it reads in the headset
const SCREEN_H = (SCREEN_W * H) / W
/** How much ground the screen shows from side to side, in metres, at each zoom step. */
const ZOOMS = [1500, 3000, 6000, 12000, 24000, 48000]
/** How often the lettering, the figures and the lines to things are redrawn, seconds. */
const REDRAW_S = 0.1
/**
 * The ground is drawn north-up on a sheet bigger than the screen, and the graphics chip slides
 * and turns that sheet under the screen every frame. The sheet is redrawn only when the
 * aircraft nears its edge, the zoom changes, or there is more trail to add. (The photo used
 * to be redrawn turned to the heading four times a second: each time its fine detail landed
 * on the pixels a little differently, which showed as a flicker, and the map moved in jerks.)
 */
const SHEET = 1536
/** How far the screen reaches from the aircraft's place on it, in pixels: the sheet must cover that. */
const REACH = 520
/** The least time between redrawing the sheet just to add trail, seconds. */
const TRAIL_S = 4
const MPH = 2.23694
const FT = 3.28084
const NM = 1852
const MAGENTA = '#ff3df2'
const GREEN = '#86ff5c'
const VIOLET = '#c0a2ff'
const AMBER = '#ffb347'
const TRAIL = 'rgba(80, 220, 255, 0.9)'
const SPEECH = '#ffe9a8'
/** Within this far of the guidance line, in metres, you count as flying it. */
const ON_LINE = 350

/** The guidance drawn in the sky, as the map needs it. */
export interface Guidance {
  kind: 'circuit' | 'overhead-join'
  /** Shown in the band, for example "OVERHEAD JOIN 29 LEFT-HAND · 2,000 ft then 1,000 ft". */
  title: string
  path: CircuitPoint[]
  /** Height of the runway above sea level, metres. */
  runwayHeight: number
  /** The radio calls for this runway direction and the frequency they go out on, if they are to be prompted. */
  radio?: { calls: Calls; frequency: string }
}
/** How long a radio call stays on the map once it is due, seconds. */
const SAY_S = 12
/** On the way in to an overhead join, the first call is prompted on coming within this distance, metres. */
const INBOUND_AT = 3 * 1852
/** Height of the strip of figures along the bottom, in pixels. */
const STRIP = 88

const pad3 = (deg: number) => String(Math.round(((deg % 360) + 360) % 360) || 360).padStart(3, '0')

export class Tablet {
  readonly group = new THREE.Group()
  /** The lettering and lines over the map: see-through where the ground shows. */
  private readonly canvas = document.createElement('canvas')
  private readonly c: CanvasRenderingContext2D
  private readonly texture: THREE.CanvasTexture
  /**
   * Lettering and lines that belong to places on the ground: runway numbers, the line home,
   * the newest bit of trail. They are redrawn ten times a second like the rest, but between
   * redraws the graphics chip carries them along with the ground under them. (Left to step
   * ten times a second over a map that glides, they jittered against it.)
   */
  private readonly labels = document.createElement('canvas')
  private readonly labelPen: CanvasRenderingContext2D
  private readonly labelTexture: THREE.CanvasTexture
  /** Whichever of the two layers is being drawn on now. */
  private pen: CanvasRenderingContext2D
  /** Where the aircraft was, and which way it pointed, when the lettering was last drawn. */
  private drawnAt = { e: 0, n: 0, nose: 0 }
  /** The ground: photos, runways, the guidance line and the trail, north-up. */
  private readonly sheet = document.createElement('canvas')
  private readonly sheetTexture: THREE.CanvasTexture
  /** Where on the ground the middle of the sheet is, and the scale it was drawn at; null until first drawn. */
  private sheetAt: { e: number; n: number; scale: number; trail: number } | null = null
  private sheetStale = true
  private sinceSheet = 0
  private readonly uniforms = {
    uMap: { value: null as THREE.Texture | null },
    uOver: { value: null as THREE.Texture | null },
    uLabels: { value: null as THREE.Texture | null },
    uRot0: { value: new THREE.Vector2(1, 0) },
    uDelta: { value: new THREE.Vector2(0, 0) },
    uRot: { value: new THREE.Vector2(1, 0) },
    uOffset: { value: new THREE.Vector2(SHEET / 2, SHEET / 2) },
    uAircraft: { value: new THREE.Vector2(W / 2, (H - STRIP) * 0.68) },
    uScreen: { value: new THREE.Vector2(W, H) },
    uSize: { value: SHEET },
  }
  private zoom = 1
  private since = REDRAW_S
  private sinceTrail = 0
  private trail: [number, number][] = []
  private last: { e: number; n: number } | null = null
  private groundSpeed = 0
  private track = 0
  private guidance: Guidance | null = null
  /**
   * Small copies of the aerial photos, made once. The map used to draw straight from the
   * full-size photos (16 million pixels each, up to four of them) four times a second. In
   * the headset's browser that is slow and gets slower when memory is short, as each
   * photo may have to be unpacked again: the whole view stuttered each time the map redrew.
   */
  private readonly base: { size: number; image: HTMLCanvasElement }[] = []
  private credit: string | null = null
  private notice: { title: string; lines: string[]; colour: string; left: number } | null = null
  /** The radio call that is due now, shown for a while at the foot of the map. */
  private say: { caption: string; call: string; left: number } | null = null
  /** The last leg of the guidance flown along, so each call is prompted once as its leg begins. */
  private leg: Leg | null = null
  /** Whether the wheels have left the ground since the last start. */
  private flown = false
  /** How far it was to the circle over the airfield at the last look, metres. */
  private lastRun = 0

  constructor(
    private readonly scenery: Scenery,
    anisotropy = 8,
  ) {
    this.canvas.width = W
    this.canvas.height = H
    this.c = this.canvas.getContext('2d')!
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = anisotropy
    // see-through edges of lettering blend cleanly this way, with no dark fringe
    this.texture.premultiplyAlpha = true
    this.pen = this.c
    this.labels.width = W
    this.labels.height = H
    this.labelPen = this.labels.getContext('2d')!
    this.labelTexture = new THREE.CanvasTexture(this.labels)
    this.labelTexture.colorSpace = THREE.SRGBColorSpace
    this.labelTexture.anisotropy = anisotropy
    this.labelTexture.premultiplyAlpha = true
    this.uniforms.uLabels.value = this.labelTexture
    this.sheet.width = this.sheet.height = SHEET
    this.sheetTexture = new THREE.CanvasTexture(this.sheet)
    this.sheetTexture.colorSpace = THREE.SRGBColorSpace
    this.sheetTexture.anisotropy = anisotropy
    this.uniforms.uMap.value = this.sheetTexture
    this.uniforms.uOver.value = this.texture

    scenery.photos.forEach((photo, i) => {
      if (!photo) return
      // 1 m a pixel for the airfield's own square, 2 m for the 4 km round it, coarser beyond: as fine as the screen can show
      const px = i === 1 ? 2048 : 1024
      const small = document.createElement('canvas')
      small.width = small.height = px
      const to = small.getContext('2d')!
      to.imageSmoothingEnabled = true
      to.imageSmoothingQuality = 'high'
      to.drawImage(photo.image, 0, 0, px, px)
      this.base[i] = { size: photo.size, image: small }
    })

    const body = new THREE.Mesh(new THREE.BoxGeometry(SCREEN_W + 0.022, SCREEN_H + 0.022, 0.009), new THREE.MeshLambertMaterial({ color: 0x121416 }))
    // One surface showing two pictures: the ground sheet, slid and turned to where the
    // aircraft is and the way it points, with the lettering laid over it.
    const face = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `
        uniform vec2 uRot;
        uniform vec2 uRot0;
        uniform vec2 uDelta;
        uniform vec2 uOffset;
        uniform vec2 uAircraft;
        uniform vec2 uScreen;
        uniform float uSize;
        varying vec2 vUv;
        varying vec2 vMapUv;
        varying vec2 vLabelUv;
        void main() {
          vUv = uv;
          // this point of the screen, as pixels from the aircraft's place on it, turned north-up
          vec2 s = vec2(uv.x * uScreen.x, (1.0 - uv.y) * uScreen.y) - uAircraft;
          vec2 north = vec2(uRot.x * s.x - uRot.y * s.y, uRot.y * s.x + uRot.x * s.y);
          vec2 p = (uOffset + north) / uSize;
          vMapUv = vec2(p.x, 1.0 - p.y);
          // where that same piece of ground was on the screen when the lettering was drawn
          vec2 then = north + uDelta;
          vec2 was = vec2(uRot0.x * then.x + uRot0.y * then.y, -uRot0.y * then.x + uRot0.x * then.y) + uAircraft;
          vLabelUv = vec2(was.x / uScreen.x, 1.0 - was.y / uScreen.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform sampler2D uOver;
        uniform sampler2D uLabels;
        varying vec2 vUv;
        varying vec2 vMapUv;
        varying vec2 vLabelUv;
        void main() {
          vec3 colour = texture2D(uMap, vMapUv).rgb;
          vec4 label = texture2D(uLabels, vLabelUv);
          if (vLabelUv.x < 0.0 || vLabelUv.x > 1.0 || vLabelUv.y < 0.0 || vLabelUv.y > 1.0) label = vec4(0.0);
          colour = colour * (1.0 - label.a) + label.rgb;
          vec4 over = texture2D(uOver, vUv);
          gl_FragColor = vec4(colour * (1.0 - over.a) + over.rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), face)
    // well clear of the body's own face, so the two can never fight over which is in front
    screen.position.z = 0.0065
    this.group.add(body, screen)
  }

  /** The guidance to draw on the map and name in the band, or none. */
  setGuidance(guidance: Guidance | null) {
    this.guidance = guidance
    this.since = REDRAW_S
    this.sheetStale = true
    this.say = null
    this.leg = null
    this.lastRun = 0
  }

  /** Put a notice across the map for a while, such as how the last landing went. */
  setNotice(title: string, lines: string[], colour: string, seconds: number) {
    this.notice = { title, lines: lines.slice(0, 5), colour, left: seconds }
    this.since = REDRAW_S
  }

  /** A line of credit to keep on the screen, for example for Google's 3D ground; or none. */
  setCredit(line: string | null) {
    this.credit = line
  }

  /** Show more ground (+1) or less (-1). */
  zoomBy(step: number) {
    this.zoom = Math.min(ZOOMS.length - 1, Math.max(0, this.zoom + step))
    this.since = REDRAW_S
    this.sheetStale = true
  }

  /** Back on the runway: forget where the last flight went. */
  reset() {
    this.trail = []
    this.last = null
    this.groundSpeed = 0
    this.since = REDRAW_S
    this.sheetStale = true
    this.say = null
    this.leg = null
    this.flown = false
    this.lastRun = 0
  }

  update(dt: number, model: FlightModel) {
    if (dt > 0) {
      if (this.last) {
        const ve = (model.e - this.last.e) / dt
        const vn = (model.n - this.last.n) / dt
        const speed = Math.hypot(ve, vn)
        if (speed < 150) {
          // ease the figures so they do not flicker
          this.groundSpeed += (speed - this.groundSpeed) * Math.min(1, dt * 3)
          if (speed > 1) this.track = Math.atan2(ve, vn)
        }
      }
      this.last = { e: model.e, n: model.n }
      this.sinceTrail += dt
      const tail = this.trail[this.trail.length - 1]
      if (this.sinceTrail > 1.5 && (!tail || Math.hypot(model.e - tail[0], model.n - tail[1]) > 15)) {
        this.trail.push([model.e, model.n])
        if (this.trail.length > 1500) this.trail.shift()
        this.sinceTrail = 0
      }
    }
    if (this.say) {
      this.say.left -= dt
      if (this.say.left <= 0) this.say = null
    }
    if (this.notice) {
      this.notice.left -= dt
      if (this.notice.left <= 0) {
        this.notice = null
        this.since = REDRAW_S
      }
    }
    // The ground sheet: redraw it if the screen is about to reach past its edge, or the zoom or
    // the guidance changed, or (now and then) there is more trail to put on it.
    const scale = W / ZOOMS[this.zoom]
    this.sinceSheet += dt
    const s = this.sheetAt
    const room = SHEET / 2 - REACH
    const off = s ? Math.max(Math.abs(model.e - s.e), Math.abs(model.n - s.n)) * scale : Infinity
    if (!s || this.sheetStale || s.scale !== scale || off > room) {
      // Centred a little ahead, so it lasts longer before the next one; and on a whole number
      // of sheet pixels, so that the photo falls on the pixels exactly as it did last time.
      // (Off that grid, every redraw shifted the photo's detail by a fraction of a pixel:
      // the whole map seemed to flicker each time.)
      const lead = this.groundSpeed > 5 ? (room * 0.6) / scale : 0
      const snap = (v: number) => Math.round(v * scale) / scale
      this.drawSheet(snap(model.e + Math.sin(this.track) * lead), snap(model.n + Math.cos(this.track) * lead), scale)
      this.sheetTexture.needsUpdate = true
      this.sheetStale = false
      this.sinceSheet = 0
    } else if (this.trail.length !== s.trail && this.sinceSheet > TRAIL_S) {
      // more trail: add just the new stretch to the sheet as it stands, leaving the photo alone
      this.addTrail(s)
      this.sheetTexture.needsUpdate = true
      this.sinceSheet = 0
    }
    const drawn = this.sheetAt!
    this.uniforms.uRot.value.set(Math.cos(model.nose), Math.sin(model.nose))
    this.uniforms.uOffset.value.set(SHEET / 2 + (model.e - drawn.e) * scale, SHEET / 2 - (model.n - drawn.n) * scale)

    this.since += dt
    if (this.since >= REDRAW_S) {
      this.since = 0
      this.draw(model)
      this.texture.needsUpdate = true
      this.labelTexture.needsUpdate = true
      this.drawnAt = { e: model.e, n: model.n, nose: model.nose }
    }
    // carry the ground's lettering along with the ground until it is next redrawn
    this.uniforms.uRot0.value.set(Math.cos(this.drawnAt.nose), Math.sin(this.drawnAt.nose))
    this.uniforms.uDelta.value.set((model.e - this.drawnAt.e) * scale, -(model.n - this.drawnAt.n) * scale)
  }

  /** Draw the trail noted since the sheet was last touched onto it, without redrawing anything else. */
  private addTrail(sheet: { e: number; n: number; scale: number; trail: number }) {
    const c = this.sheet.getContext('2d')!
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.strokeStyle = TRAIL
    c.lineWidth = 3
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.setLineDash([])
    c.beginPath()
    for (let i = Math.max(0, sheet.trail - 1); i < this.trail.length; i++) {
      const x = SHEET / 2 + (this.trail[i][0] - sheet.e) * sheet.scale
      const y = SHEET / 2 - (this.trail[i][1] - sheet.n) * sheet.scale
      if (i === Math.max(0, sheet.trail - 1)) c.moveTo(x, y)
      else c.lineTo(x, y)
    }
    c.stroke()
    sheet.trail = this.trail.length
  }

  /** The ground, north-up, with the point (e, n) at the middle of the sheet. */
  private drawSheet(e0: number, n0: number, scale: number) {
    const c = this.sheet.getContext('2d')!
    const pack = this.scenery.pack
    const at = (e: number, n: number): [number, number] => [SHEET / 2 + (e - e0) * scale, SHEET / 2 - (n - n0) * scale]
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.fillStyle = '#26343b'
    c.fillRect(0, 0, SHEET, SHEET)

    // the photos, coarsest first so the finer ones lie on top
    c.imageSmoothingEnabled = true
    c.imageSmoothingQuality = 'medium'
    for (let i = this.base.length - 1; i >= 0; i--) {
      const p = this.base[i]
      if (!p || (i > 0 && p.size * scale < 40)) continue
      const [x, y] = at(-p.size / 2, p.size / 2)
      c.drawImage(p.image, x, y, p.size * scale, p.size * scale)
    }
    // tone the photo down a little so the lines and figures stand out
    c.fillStyle = 'rgba(12, 20, 26, 0.18)'
    c.fillRect(0, 0, SHEET, SHEET)

    c.lineJoin = 'round'
    // runways: a pale strip with a dark edge
    c.lineCap = 'butt'
    for (const rw of pack.runways) {
      const [a, b] = rw.ends
      const width = Math.max(4, rw.widthM * scale)
      for (const [colour, w] of [['rgba(10, 16, 20, 0.9)', width + 3], ['#f4f4ee', width]] as const) {
        c.strokeStyle = colour
        c.lineWidth = w
        c.beginPath()
        c.moveTo(...at(a[0], a[1]))
        c.lineTo(...at(b[0], b[1]))
        c.stroke()
      }
    }
    c.lineCap = 'round'

    // the guidance: a dashed line, with arrowheads for the way round. The circle over the
    // airfield is violet and the way down on the dead side amber, as they are in the sky.
    const path = this.guidance?.path
    if (path && path.length > 2) {
      const colourOf = (p: CircuitPoint) => (p.leg === 'overhead' ? VIOLET : p.leg === 'deadside' ? AMBER : 'rgba(255, 255, 255, 0.95)')
      c.lineWidth = 2.5
      c.setLineDash([12, 7])
      for (let i = 1; i < path.length; ) {
        const colour = colourOf(path[i])
        c.strokeStyle = colour
        c.beginPath()
        c.moveTo(...at(path[i - 1].e, path[i - 1].n))
        for (; i < path.length && colourOf(path[i]) === colour; i++) c.lineTo(...at(path[i].e, path[i].n))
        c.stroke()
      }
      c.setLineDash([])
      let next = 300
      for (let i = 1; i < path.length; i++) {
        if (path[i].along < next) continue
        next = path[i].along + Math.max(500, 90 / scale)
        const [x0, y0] = at(path[i - 1].e, path[i - 1].n)
        const [x1, y1] = at(path[i].e, path[i].n)
        const a = Math.atan2(y1 - y0, x1 - x0)
        c.fillStyle = colourOf(path[i])
        c.beginPath()
        c.moveTo(x1 + Math.cos(a) * 9, y1 + Math.sin(a) * 9)
        c.lineTo(x1 + Math.cos(a + 2.5) * 9, y1 + Math.sin(a + 2.5) * 9)
        c.lineTo(x1 + Math.cos(a - 2.5) * 9, y1 + Math.sin(a - 2.5) * 9)
        c.closePath()
        c.fill()
      }
    }

    // where you have been, as far as the last point noted; the screen adds the bit since
    if (this.trail.length > 1) {
      c.strokeStyle = TRAIL
      c.lineWidth = 3
      c.beginPath()
      this.trail.forEach(([e, n], i) => {
        const [x, y] = at(e, n)
        if (i === 0) c.moveTo(x, y)
        else c.lineTo(x, y)
      })
      c.stroke()
    }
    this.sheetAt = { e: e0, n: n0, scale, trail: this.trail.length }
  }

  private draw(model: FlightModel) {
    let c = (this.pen = this.c)
    const pack = this.scenery.pack
    const across = ZOOMS[this.zoom]
    const scale = W / across // pixels to the metre
    // the aircraft sits below the middle, so more of the screen shows what is ahead
    const ax = W / 2
    const ay = (H - STRIP) * 0.68
    const cos = Math.cos(model.nose)
    const sin = Math.sin(model.nose)
    /** Where a point on the ground falls on the screen, with the aircraft's heading up. */
    const at = (e: number, n: number): [number, number] => {
      const dx = (e - model.e) * scale
      const dy = -(n - model.n) * scale
      return [ax + dx * cos + dy * sin, ay - dx * sin + dy * cos]
    }

    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, W, H)

    c.lineCap = 'round'
    c.lineJoin = 'round'

    // a ring at a round distance, for judging how far things are
    const ringNm = [0.25, 0.5, 1, 2, 5, 10].find((nm) => nm * NM * scale > H * 0.16) ?? 10
    c.strokeStyle = 'rgba(255, 255, 255, 0.45)'
    c.lineWidth = 1.5
    c.setLineDash([6, 6])
    c.beginPath()
    c.arc(ax, ay, ringNm * NM * scale, 0, Math.PI * 2)
    c.stroke()
    c.setLineDash([])
    this.label(`${ringNm} nm`, ax + ringNm * NM * scale * 0.71 + 6, ay - ringNm * NM * scale * 0.71 - 6, 19, 'left')

    // From here to the line home, things that belong to places on the ground: on their own layer.
    c = this.pen = this.labelPen
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, W, H)
    c.lineCap = 'round'
    c.lineJoin = 'round'

    // the number at each end of each runway (the strips themselves are on the ground sheet)
    for (const rw of pack.runways) {
      const [a, b] = rw.ends
      const pa = at(a[0], a[1])
      const pb = at(b[0], b[1])
      // which number belongs to which end: the one you would read lining up there
      const bearing = ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360
      const numbers = rw.name.split('/')
      if (numbers.length === 2) {
        const off = (name: string) => Math.abs(((Number.parseInt(name, 10) * 10 - bearing + 540) % 360) - 180)
        const [atA, atB] = off(numbers[0]) <= off(numbers[1]) ? numbers : [numbers[1], numbers[0]]
        const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1
        const ux = (pb[0] - pa[0]) / len
        const uy = (pb[1] - pa[1]) / len
        if (len > 40) {
          this.label(atA, pa[0] - ux * 22, pa[1] - uy * 22, 21, 'center')
          this.label(atB, pb[0] + ux * 22, pb[1] + uy * 22, 21, 'center')
        }
      }
    }

    // the trail since the ground sheet was last drawn, up to the aircraft
    const from = Math.max(0, (this.sheetAt?.trail ?? 0) - 1)
    if (this.trail.length > 0) {
      c.strokeStyle = TRAIL
      c.lineWidth = 3
      c.beginPath()
      for (let i = from; i < this.trail.length; i++) {
        const [x, y] = at(this.trail[i][0], this.trail[i][1])
        if (i === from) c.moveTo(x, y)
        else c.lineTo(x, y)
      }
      c.lineTo(ax, ay)
      c.stroke()
    }

    // the way home: a line to the airfield, with its name where the line meets it or leaves the screen
    const home = pack.start.position
    const [hx, hy] = at(home[0], home[1])
    const homeDist = Math.hypot(home[0] - model.e, home[1] - model.n)
    const homeBearing = (Math.atan2(home[0] - model.e, home[1] - model.n) * 180) / Math.PI
    if (homeDist > 150) {
      c.strokeStyle = MAGENTA
      c.lineWidth = 2.5
      c.setLineDash([10, 8])
      c.beginPath()
      c.moveTo(ax, ay)
      c.lineTo(hx, hy)
      c.stroke()
      c.setLineDash([])
    }
    const onScreen = hx > 20 && hx < W - 20 && hy > 60 && hy < H - STRIP - 10
    if (onScreen && across > 4000) this.label(pack.name, hx, hy - 26, 21, 'center')

    // back to the layer that stays put on the screen
    c = this.pen = this.c

    // which way the aircraft is pointing, and which way it is actually going over the ground
    c.strokeStyle = 'rgba(255, 255, 255, 0.85)'
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(ax, ay - 20)
    c.lineTo(ax, 52)
    c.stroke()
    if (this.groundSpeed > 3) {
      const drift = this.track - model.nose
      c.strokeStyle = GREEN
      c.lineWidth = 3
      c.beginPath()
      c.moveTo(ax, ay)
      c.lineTo(ax + Math.sin(drift) * 150, ay - Math.cos(drift) * 150)
      c.stroke()
    }

    // the aircraft: a small flexwing seen from above
    c.fillStyle = '#ffffff'
    c.strokeStyle = '#0b1216'
    c.lineWidth = 2.5
    c.beginPath()
    c.moveTo(ax, ay - 17)
    c.lineTo(ax + 22, ay + 9)
    c.lineTo(ax, ay + 2)
    c.lineTo(ax - 22, ay + 9)
    c.closePath()
    c.fill()
    c.stroke()

    // north, top left
    c.save()
    c.translate(46, 96)
    c.fillStyle = 'rgba(10, 16, 20, 0.7)'
    c.beginPath()
    c.arc(0, 0, 28, 0, Math.PI * 2)
    c.fill()
    c.rotate(-model.nose)
    c.fillStyle = '#ff5a4a'
    c.beginPath()
    c.moveTo(0, -24)
    c.lineTo(8, 2)
    c.lineTo(-8, 2)
    c.closePath()
    c.fill()
    c.fillStyle = '#e8eef2'
    c.beginPath()
    c.moveTo(0, 24)
    c.lineTo(8, 2)
    c.lineTo(-8, 2)
    c.closePath()
    c.fill()
    c.restore()

    // top strip: heading, and how much ground the screen shows
    c.fillStyle = 'rgba(10, 16, 20, 0.78)'
    c.fillRect(0, 0, W, 48)
    this.text(`HDG ${pad3((model.nose * 180) / Math.PI)}°`, W / 2, 25, 30, '#ffffff', 'center')
    this.text(pack.name, 14, 25, 22, '#cfd8dd', 'left')
    this.text(`${across >= 1000 ? `${across / 1000} km` : `${across} m`} across`, W - 14, 25, 22, '#cfd8dd', 'right')

    // the band under it: which guidance is in the sky, and where you are on it
    c.fillStyle = 'rgba(10, 16, 20, 0.78)'
    c.fillRect(0, 48, W, 38)
    c.fillStyle = 'rgba(255, 255, 255, 0.15)'
    c.fillRect(0, 48, W, 1)
    const g = this.guidance
    if (!g) {
      this.text('GUIDANCE OFF', 14, 68, 21, '#8a979e', 'left')
    } else {
      const colour = g.kind === 'overhead-join' ? VIOLET : '#ffffff'
      this.text(g.title, 14, 68, 21, colour, 'left')
      const near = model.onGround ? null : nearestOnPath(g.path, model.e, model.n, model.u - g.runwayHeight)
      if (near && near.distance < ON_LINE) {
        // on the line: name the leg, on a bright tab
        const name = legName(near.point.leg)
        c.font = '700 21px system-ui, sans-serif'
        const w = c.measureText(name).width + 22
        c.fillStyle = near.point.leg === 'overhead' ? VIOLET : near.point.leg === 'deadside' ? AMBER : '#ffffff'
        c.fillRect(W - 10 - w, 53, w, 29)
        this.text(name, W - 21, 68, 21, '#0a1014', 'right')
      } else if (near && g.kind === 'overhead-join') {
        // on the way in: how far to the circle over the airfield
        const circle = g.path.filter((p) => p.leg === 'overhead')
        const run = Math.min(...circle.map((p) => Math.hypot(p.e - model.e, p.n - model.n)))
        this.text(`overhead in ${(run / NM).toFixed(1)} nm`, W - 14, 68, 21, '#cfd8dd', 'right')
      }
    }

    // The radio call that is due. On the ground it stays up: the one before take-off, or the
    // one once clear of the runway. In the air each leg's call comes up as the leg begins and
    // goes after a few seconds, and on the way in to an overhead join the first call comes
    // up a few miles out.
    const radio = g?.radio
    let due: { caption: string; call: string } | null = null
    if (g && radio) {
      if (model.onGround) {
        this.leg = null
        if (!this.flown) due = { caption: `BEFORE TAKE-OFF · ${radio.frequency}`, call: radio.calls.departure }
        else if (this.groundSpeed < 8) due = { caption: `CLEAR OF THE RUNWAY · ${radio.frequency}`, call: radio.calls.vacated }
      } else {
        this.flown = true
        const near = nearestOnPath(g.path, model.e, model.n, model.u - g.runwayHeight)
        const leg = near && near.distance < ON_LINE ? near.point.leg : null
        if (leg && leg !== this.leg) {
          const call = radio.calls.legs[leg]
          if (call) this.say = { caption: `${legName(leg)} · ${radio.frequency}`, call, left: SAY_S }
        }
        if (leg) this.leg = leg
        if (g.kind === 'overhead-join') {
          const run = Math.min(...g.path.filter((p) => p.leg === 'overhead').map((p) => Math.hypot(p.e - model.e, p.n - model.n)))
          if (!leg && this.lastRun > INBOUND_AT && run <= INBOUND_AT) this.say = { caption: `INBOUND · ${radio.frequency}`, call: radio.calls.inbound, left: SAY_S * 2 }
          this.lastRun = run
        }
        due = this.say
      }
    }
    if (due) {
      const lines = wrapCall(due.call, 54)
      const tall = 40 + lines.length * 30
      const top = H - STRIP - 30 - tall
      c.fillStyle = 'rgba(8, 13, 17, 0.88)'
      c.fillRect(24, top, W - 48, tall)
      c.fillStyle = SPEECH
      c.fillRect(24, top, 6, tall)
      this.text(`SAY · ${due.caption}`, 44, top + 18, 16, '#9fb2bb', 'left')
      c.font = 'italic 600 24px system-ui, sans-serif'
      c.fillStyle = SPEECH
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      lines.forEach((line, i) => c.fillText(`${i === 0 ? '\u201c' : ''}${line}${i === lines.length - 1 ? '\u201d' : ''}`, 44, top + 46 + i * 30, W - 88))
    }

    // a notice, such as how the last landing went: a panel across the upper part of the map
    if (this.notice) {
      const { title, lines, colour } = this.notice
      const tall = 58 + lines.length * 30
      c.fillStyle = 'rgba(8, 13, 17, 0.88)'
      c.fillRect(24, 100, W - 48, tall)
      c.fillStyle = colour
      c.fillRect(24, 100, 8, tall)
      this.text(title.toUpperCase(), 48, 128, 32, colour, 'left')
      c.font = '600 21px system-ui, sans-serif'
      c.fillStyle = '#e8eef1'
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      lines.forEach((line, i) => c.fillText(line, 48, 166 + i * 30, W - 96))
    }

    // a credit that has to stay on show, small, just above the figures
    if (this.credit) {
      c.font = '600 13px system-ui, sans-serif'
      const w = Math.min(W - 16, c.measureText(this.credit).width + 12)
      c.fillStyle = 'rgba(10, 16, 20, 0.6)'
      c.fillRect(8, H - STRIP - 24, w, 20)
      c.fillStyle = '#e6ecef'
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      c.fillText(this.credit, 14, H - STRIP - 14, W - 28)
    }

    // bottom strip: the figures
    c.fillStyle = 'rgba(10, 16, 20, 0.82)'
    c.fillRect(0, H - STRIP, W, STRIP)
    const cells: [string, string][] = [
      ['GROUND', `${Math.round(this.groundSpeed * MPH)} mph`],
      ['ALTITUDE', `${Math.round((model.u * FT) / 10) * 10} ft`],
      ['TRACK', this.groundSpeed > 3 ? `${pad3((this.track * 180) / Math.PI)}°` : '---'],
      ['TO ' + pack.name.toUpperCase(), `${(homeDist / NM).toFixed(1)} nm  ${pad3(homeBearing)}°`],
    ]
    const widths = [0.2, 0.21, 0.16, 0.43]
    let x = 0
    cells.forEach(([title, value], i) => {
      const w = widths[i] * W
      this.text(title, x + w / 2, H - STRIP + 19, 17, '#9fb2bb', 'center')
      this.text(value, x + w / 2, H - 33, 36, i === 3 ? MAGENTA : i === 2 ? GREEN : '#ffffff', 'center')
      x += w
      if (i < cells.length - 1) {
        c.fillStyle = 'rgba(255, 255, 255, 0.15)'
        c.fillRect(x, H - STRIP + 8, 1, STRIP - 16)
      }
    })
  }

  /** Text on a dark pill, for names and distances over the photo. */
  private label(s: string, x: number, y: number, size: number, align: CanvasTextAlign) {
    const c = this.pen
    c.font = `600 ${size}px system-ui, sans-serif`
    const w = c.measureText(s).width + 10
    const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x
    c.fillStyle = 'rgba(10, 16, 20, 0.72)'
    c.fillRect(left, y - size * 0.7, w, size * 1.4)
    this.text(s, left + 5, y, size, '#ffffff', 'left')
  }

  private text(s: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign) {
    const c = this.pen
    c.font = `600 ${size}px system-ui, sans-serif`
    c.fillStyle = colour
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillText(s, x, y)
  }
}
