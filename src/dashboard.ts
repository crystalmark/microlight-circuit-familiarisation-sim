import * as THREE from 'three'
import type { Controls, FlightModel } from './sim/flightModel'
import { SAFETYCOM } from './radio'
import type { Prompt } from './radioPrompt'

// The QuikR's instrument panel, laid out from a photo of G-ABCD
// (reference/quikr-dashboard.webp).
//
// The panel and the dial faces are painted once onto a picture. The needles are
// separate little shapes laid over it and turned each frame, so they move
// smoothly and cost almost nothing to draw.
//
// Layout positions are centimetres from the middle of the panel's top edge:
// x to the right, y down.

const MPH = 2.23694
const FT = 3.28084
const FPM = 196.85

const WIDTH_CM = 56
const HEIGHT_CM = 48
const PX = 32 // picture pixels per centimetre: enough to stay sharp in the headset from the seat

// ---- where everything sits

const ASI = { x: -9.6, y: 7.0, r: 4.6 }
const VSI = { x: 0.8, y: 7.3, r: 4.6 }
const ALT = { x: 11.0, y: 7.6, r: 4.4 }
const FUEL = { x: -17.8, y: 9.3, r: 3.0 }
const OIL_PRESSURE = { x: 18.7, y: 10.2, r: 2.7 }
const COOLANT = { x: -12.7, y: 16.1, r: 3.0 }
const EGT = { x: -5.7, y: 16.0, r: 3.1 }
const TRIM = { x: 0.9, y: 16.1, r: 3.0 }
const TACHO = { x: 7.8, y: 16.3, r: 3.0 }
const OIL_TEMP = { x: 14.3, y: 16.4, r: 2.7 }
const RADIO = { x: -3.0, y: 36.2, w: 7.4, h: 16.5 }
const RADIO_SCREEN = { x: -3.0, y: 33.4, w: 4.4, h: 2.9 }
// The plaque for the radio calls: a plate fixed to the right of the radio, level with its
// screen, standing a little proud of the panel and reaching out past the stem it is on. It
// stops short of the radio's keys because from the seat the front strut hides what is
// beside them.
const PLAQUE = { x: 8.4, y: 32.6, w: 13.8, h: 8.6 }
const PLAQUE_PX = 48 // its own picture's pixels per centimetre

// ---- how each dial turns a value into a needle angle, in degrees clockwise from straight up

/** Airspeed, mph: cramped below 20, then 20 mph every 48 degrees round to 140. */
const asiAngle = (mph: number) => (mph < 20 ? -8 + Math.max(0, mph) : 12 + (Math.min(mph, 150) - 20) * 2.4)
/** Vertical speed, ft/min: zero at nine o'clock, 1,000 up at the top, 2,000 at three o'clock. */
const vsiAngle = (fpm: number) => -90 + Math.max(-2000, Math.min(2000, fpm)) * 0.09
/** Rpm: 0 at about eight o'clock round to 7,000 at about four. */
const tachoAngle = (rpm: number) => -130 + (Math.max(0, Math.min(7000, rpm)) / 7000) * 260
/** The small gauges sweep across the top, from `from` degrees at `lo` to `to` degrees at `hi`. */
const sweep = (v: number, lo: number, hi: number, from: number, to: number) =>
  from + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (to - from)

const rad = (deg: number) => (deg * Math.PI) / 180

// =================================================================== painting the panel

type Ctx = CanvasRenderingContext2D
const px = (cm: number) => cm * PX
const X = (cm: number) => (WIDTH_CM / 2 + cm) * PX
const Y = (cm: number) => cm * PX

/** A point on a dial: `deg` clockwise from straight up, `r` centimetres out from the centre. */
function onDial(g: { x: number; y: number }, deg: number, r: number): [number, number] {
  return [X(g.x + Math.sin(rad(deg)) * r), Y(g.y - Math.cos(rad(deg)) * r)]
}

function panelOutline(c: Ctx) {
  // wide at the bottom of the top part, with a stem down the middle for the radio
  const half: [string, number, number, number?, number?][] = [
    ['L', 14, 0],
    ['Q', 17.5, 0, 18.5, 2.5],
    ['L', 26.5, 18],
    ['Q', 27.6, 22.5, 24, 23],
    ['Q', 13, 24.5, 9.5, 29],
    ['L', 8.6, 45],
    ['Q', 8.6, 47, 6.6, 47],
  ]
  c.beginPath()
  c.moveTo(X(-14), Y(0))
  for (const [kind, a, b, d, e] of half) {
    if (kind === 'L') c.lineTo(X(a), Y(b))
    else c.quadraticCurveTo(X(a), Y(b), X(d!), Y(e!))
  }
  // and back up the other side, mirrored
  c.lineTo(X(-6.6), Y(47))
  c.quadraticCurveTo(X(-8.6), Y(47), X(-8.6), Y(45))
  c.lineTo(X(-9.5), Y(29))
  c.quadraticCurveTo(X(-13), Y(24.5), X(-24), Y(23))
  c.quadraticCurveTo(X(-27.6), Y(22.5), X(-26.5), Y(18))
  c.lineTo(X(-18.5), Y(2.5))
  c.quadraticCurveTo(X(-17.5), Y(0), X(-14), Y(0))
  c.closePath()
}

function text(c: Ctx, s: string, x: number, y: number, sizeCm: number, colour = '#f2f2f2', weight = 600) {
  c.font = `${weight} ${px(sizeCm)}px system-ui, sans-serif`
  c.fillStyle = colour
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(s, x, y)
}

function dialFace(c: Ctx, g: { x: number; y: number; r: number }) {
  // bezel, then the black face
  c.beginPath()
  c.arc(X(g.x), Y(g.y), px(g.r + 0.38), 0, Math.PI * 2)
  c.fillStyle = '#0c0c0d'
  c.fill()
  c.lineWidth = px(0.07)
  c.strokeStyle = '#4a4d52'
  c.stroke()
  c.beginPath()
  c.arc(X(g.x), Y(g.y), px(g.r), 0, Math.PI * 2)
  c.fillStyle = '#111214'
  c.fill()
}

function tick(c: Ctx, g: { x: number; y: number; r: number }, deg: number, lengthCm: number, widthCm: number, colour = '#f2f2f2') {
  const [x0, y0] = onDial(g, deg, g.r * 0.97)
  const [x1, y1] = onDial(g, deg, g.r * 0.97 - lengthCm)
  c.beginPath()
  c.moveTo(x0, y0)
  c.lineTo(x1, y1)
  c.lineWidth = px(widthCm)
  c.strokeStyle = colour
  c.stroke()
}

function band(c: Ctx, g: { x: number; y: number; r: number }, fromDeg: number, toDeg: number, colour: string, at = 0.9, widthCm = 0.22) {
  c.beginPath()
  c.arc(X(g.x), Y(g.y), px(g.r * at), rad(fromDeg - 90), rad(toDeg - 90))
  c.lineWidth = px(widthCm)
  c.strokeStyle = colour
  c.stroke()
}

function label(c: Ctx, s: string, xCm: number, yCm: number, wCm: number, hCm = 0.75) {
  c.fillStyle = '#f4f4f1'
  c.fillRect(X(xCm - wCm / 2), Y(yCm - hCm / 2), px(wCm), px(hCm))
  text(c, s, X(xCm), Y(yCm) + 1, hCm * 0.62, '#111', 700)
}

function toggle(c: Ctx, xCm: number, yCm: number) {
  c.beginPath()
  c.arc(X(xCm), Y(yCm), px(0.55), 0, Math.PI * 2)
  c.fillStyle = '#9fa3a8'
  c.fill()
  c.beginPath()
  c.arc(X(xCm), Y(yCm), px(0.3), 0, Math.PI * 2)
  c.fillStyle = '#d7dadd'
  c.fill()
  c.beginPath()
  c.moveTo(X(xCm), Y(yCm))
  c.lineTo(X(xCm - 0.25), Y(yCm - 0.85))
  c.lineWidth = px(0.28)
  c.lineCap = 'round'
  c.strokeStyle = '#e6e8ea'
  c.stroke()
  c.lineCap = 'butt'
}

function paintAirspeed(c: Ctx) {
  dialFace(c, ASI)
  for (let mph = 20; mph <= 150; mph += 5) {
    const major = mph % 20 === 0
    tick(c, ASI, asiAngle(mph), major ? 0.75 : mph % 10 === 0 ? 0.5 : 0.3, major ? 0.14 : 0.08)
    if (major && mph <= 140) text(c, String(mph), ...onDial(ASI, asiAngle(mph), ASI.r * 0.64), 0.88, '#ffffff', 700)
  }
  tick(c, ASI, asiAngle(0), 0.75, 0.1)
  text(c, '0', ...onDial(ASI, asiAngle(0) - 10, ASI.r * 0.64), 0.88, '#ffffff', 700)
  text(c, 'AIRSPEED', X(ASI.x), Y(ASI.y - 1.25), 0.5, '#e8e8e8', 500)
  text(c, 'MPH', X(ASI.x), Y(ASI.y + 1.6), 0.5, '#e8e8e8', 500)
}

function paintVerticalSpeed(c: Ctx) {
  dialFace(c, VSI)
  for (let f = -2000; f <= 2000; f += 100) {
    const major = f % 500 === 0
    tick(c, VSI, vsiAngle(f), major ? 0.75 : 0.35, major ? 0.14 : 0.07)
  }
  for (const f of [500, 1000, 1500, 2000, -500, -1000, -1500]) {
    text(c, String(Math.abs(f) / 100), ...onDial(VSI, vsiAngle(f), VSI.r * 0.66), 0.84, '#ffffff', 700)
  }
  text(c, 'VERTICAL SPEED', X(VSI.x + 0.9), Y(VSI.y - 0.75), 0.44, '#e8e8e8', 500)
  text(c, '100 FEET PER MIN', X(VSI.x + 0.9), Y(VSI.y + 0.85), 0.36, '#e8e8e8', 500)
  text(c, 'UP', X(VSI.x - 2.3), Y(VSI.y - 0.85), 0.36, '#e8e8e8', 500)
  text(c, 'DN', X(VSI.x - 2.3), Y(VSI.y + 0.85), 0.36, '#e8e8e8', 500)
}

function paintAltimeter(c: Ctx, setting: string, hPa: string) {
  dialFace(c, ALT)
  for (let i = 0; i < 50; i++) {
    const major = i % 5 === 0
    tick(c, ALT, i * 7.2, major ? 0.7 : 0.32, major ? 0.14 : 0.07)
    if (major) text(c, String(i / 5), ...onDial(ALT, i * 7.2, ALT.r * 0.68), 0.98, '#ffffff', 700)
  }
  text(c, 'ALTITUDE', X(ALT.x), Y(ALT.y - 0.2), 0.46, '#e8e8e8', 500)
  text(c, '100 FEET', X(ALT.x), Y(ALT.y - 1.55), 0.28, '#cfcfcf', 500)
  // the little window showing the pressure setting
  c.fillStyle = '#e9e6dc'
  c.fillRect(X(ALT.x + 1.75), Y(ALT.y - 0.45), px(1.25), px(0.9))
  text(c, hPa, X(ALT.x + 2.37), Y(ALT.y) + 1, 0.46, '#111', 700)
  // which setting that is, since the figure alone does not say: QFE reads height above the airfield, QNH above the sea
  text(c, setting, X(ALT.x + 2.37), Y(ALT.y - 0.85), 0.34, '#ffe9a8', 700)
  // its setting knob, bottom left
  c.beginPath()
  c.arc(X(ALT.x - 3.1), Y(ALT.y + 3.3), px(0.55), 0, Math.PI * 2)
  c.fillStyle = '#1b1c1e'
  c.fill()
  c.lineWidth = px(0.08)
  c.strokeStyle = '#6b6f75'
  c.stroke()
}

function paintTacho(c: Ctx) {
  dialFace(c, TACHO)
  band(c, TACHO, tachoAngle(1400), tachoAngle(5500), '#2fbf5b')
  band(c, TACHO, tachoAngle(5500), tachoAngle(5800), '#f0c020')
  band(c, TACHO, tachoAngle(5800), tachoAngle(7000), '#e23b2e')
  for (let r = 0; r <= 7000; r += 500) {
    tick(c, TACHO, tachoAngle(r), r % 1000 === 0 ? 0.5 : 0.28, r % 1000 === 0 ? 0.12 : 0.07)
    if (r % 1000 === 0 && r > 0) text(c, String(r / 1000), ...onDial(TACHO, tachoAngle(r), TACHO.r * 0.6), 0.74, '#ffffff', 700)
  }
  text(c, 'rpm', X(TACHO.x), Y(TACHO.y - 0.85), 0.42, '#e8e8e8', 500)
  text(c, '×1000', X(TACHO.x), Y(TACHO.y + 1.25), 0.36, '#e8e8e8', 500)
  text(c, 'ROTAX', X(TACHO.x), Y(TACHO.y + 2.0), 0.36, '#e8e8e8', 700)
}

/** One of the small gauges with a needle that sweeps across the top. */
function paintSmall(c: Ctx, g: { x: number; y: number; r: number }, marks: [number, string][], lo: number, hi: number, half: number, bands: [number, number, string][], caption: string[]) {
  dialFace(c, g)
  for (const [from, to, colour] of bands) band(c, g, sweep(from, lo, hi, -half, half), sweep(to, lo, hi, -half, half), colour, 0.88, 0.2)
  for (const [v, s] of marks) {
    tick(c, g, sweep(v, lo, hi, -half, half), 0.4, 0.07)
    if (s) text(c, s, ...onDial(g, sweep(v, lo, hi, -half, half), g.r * 0.58), 0.54, '#ffffff', 700)
  }
  if (caption.length) {
    c.fillStyle = '#f4f4f1'
    const h = caption.length * 0.5 + 0.25
    c.fillRect(X(g.x - 1.25), Y(g.y + 0.75), px(2.5), px(h))
    caption.forEach((line, i) => text(c, line, X(g.x), Y(g.y + 1.12 + i * 0.5), 0.36, '#111', 700))
  }
}

function paintEgt(c: Ctx) {
  dialFace(c, EGT)
  // two scales facing each other, like an eye, one for each cylinder bank
  c.lineWidth = px(0.08)
  c.strokeStyle = '#f2f2f2'
  for (const side of [-1, 1]) {
    c.beginPath()
    c.arc(X(EGT.x + side * 2.1), Y(EGT.y), px(2.5), side < 0 ? rad(-48) : rad(132), side < 0 ? rad(48) : rad(228))
    c.stroke()
    // red line near the top of each
    c.fillStyle = '#e23b2e'
    c.fillRect(X(EGT.x + side * 0.95 - 0.35), Y(EGT.y - 2.05), px(0.7), px(0.22))
  }
  ;['9', '8', '7', '6', '5', '4'].forEach((n, i) => text(c, n, X(EGT.x), Y(EGT.y - 1.55 + i * 0.6), 0.36))
  text(c, '°C', X(EGT.x), Y(EGT.y - 2.3), 0.34, '#e8e8e8', 500)
  text(c, '×100', X(EGT.x - 1.3), Y(EGT.y + 2.35), 0.3, '#e8e8e8', 500)
  text(c, 'E.G.T.', X(EGT.x + 1.35), Y(EGT.y + 2.35), 0.3, '#e8e8e8', 500)
}

function paintTrim(c: Ctx) {
  // a white-rimmed black dial with a column of lights from SLOW down to FAST
  c.beginPath()
  c.arc(X(TRIM.x), Y(TRIM.y), px(TRIM.r + 0.3), 0, Math.PI * 2)
  c.fillStyle = '#e9eaeb'
  c.fill()
  c.beginPath()
  c.arc(X(TRIM.x), Y(TRIM.y), px(TRIM.r - 0.12), 0, Math.PI * 2)
  c.fillStyle = '#101113'
  c.fill()
  text(c, 'SLOW', X(TRIM.x + 0.35), Y(TRIM.y - 2.15), 0.4)
  text(c, 'FAST', X(TRIM.x + 0.35), Y(TRIM.y + 2.2), 0.4)
  text(c, 'P&M', X(TRIM.x - 1.55), Y(TRIM.y - 1.0), 0.36, '#e8e8e8', 700)
  c.lineWidth = px(0.07)
  c.strokeStyle = '#f2f2f2'
  c.strokeRect(X(TRIM.x - 2.3), Y(TRIM.y - 0.35), px(1.7), px(0.75))
  text(c, 'TRIM', X(TRIM.x - 1.45), Y(TRIM.y + 0.03), 0.46)
  for (let i = 0; i < 9; i++) {
    c.fillStyle = i === 5 ? '#f6f6f2' : '#8f9499'
    c.fillRect(X(TRIM.x + 0.05), Y(TRIM.y - 1.7 + i * 0.37), px(0.75), px(0.26))
  }
  text(c, 'TAKE OFF', X(TRIM.x + 1.85), Y(TRIM.y + 0.3), 0.26)
}

function paintSwitchesAndLabels(c: Ctx, registration: string) {
  // registration
  label(c, registration, -16.7, 4.0, 3.3, 1.2)

  // volts lights, master switch and starter on their silver plate
  c.fillStyle = '#d5d8db'
  c.beginPath()
  c.roundRect(X(-25.6), Y(15.5), px(6.6), px(6.9), px(1.2))
  c.fill()
  text(c, 'VOLTS', X(-23.0), Y(16.2), 0.52, '#111', 800)
  for (const [dx, colour] of [[-0.45, '#2f8f3f'], [0.45, '#b33a2e']] as const) {
    c.beginPath()
    c.arc(X(-23.0 + dx), Y(17.2), px(0.28), 0, Math.PI * 2)
    c.fillStyle = colour
    c.fill()
  }
  text(c, 'MASTER', X(-24.3), Y(18.6), 0.46, '#111', 800)
  text(c, 'START', X(-20.8), Y(18.6), 0.46, '#111', 800)
  toggle(c, -24.5, 20.6)
  c.beginPath()
  c.arc(X(-20.9), Y(20.4), px(1.0), 0, Math.PI * 2)
  c.fillStyle = '#17181a'
  c.fill()
  c.lineWidth = px(0.12)
  c.strokeStyle = '#8b9096'
  c.stroke()

  // the small push button beside the coolant gauge
  c.beginPath()
  c.arc(X(-17.8), Y(15.9), px(0.5), 0, Math.PI * 2)
  c.fillStyle = '#17181a'
  c.fill()

  // light switch, right
  label(c, 'LIGHT ON', 18.9, 14.4, 1.7, 0.6)
  toggle(c, 18.9, 16.4)
  label(c, 'OFF', 18.9, 18.2, 1.1, 0.6)

  // choke lever on the right edge
  c.beginPath()
  c.arc(X(23.6), Y(20.6), px(1.9), 0, Math.PI * 2)
  c.fillStyle = '#ecebe6'
  c.fill()
  text(c, 'MIXTURE', X(23.6), Y(21.5), 0.34, '#111', 800)
  c.beginPath()
  c.moveTo(X(23.6), Y(20.3))
  c.lineTo(X(21.4), Y(19.6))
  c.lineWidth = px(0.3)
  c.lineCap = 'round'
  c.strokeStyle = '#c8281e'
  c.stroke()
  c.lineCap = 'butt'
  c.beginPath()
  c.arc(X(23.6), Y(20.3), px(0.5), 0, Math.PI * 2)
  c.fillStyle = '#9fa3a8'
  c.fill()

  // auxiliary power
  label(c, 'AUX ON', -10.2, 21.1, 1.9, 0.7)
  toggle(c, -10.2, 22.7)
  label(c, 'OFF', -10.2, 24.2, 1.1, 0.6)

  // transponder control head
  c.fillStyle = '#1a1b1d'
  c.beginPath()
  c.roundRect(X(-8.5), Y(21.2), px(6.5), px(4.7), px(0.5))
  c.fill()
  text(c, 'TRIG', X(-5.3), Y(21.75), 0.36, '#8b9096', 700)
  c.fillStyle = '#93a58c'
  c.fillRect(X(-6.9), Y(22.2), px(3.2), px(1.4))
  text(c, '7000', X(-5.3), Y(22.92), 0.72, '#26301f', 700)
  for (const dx of [-2.6, 2.6]) {
    c.beginPath()
    c.arc(X(-5.3 + dx), Y(22.9), px(0.42), 0, Math.PI * 2)
    c.fillStyle = '#3a3d41'
    c.fill()
  }
  for (const dx of [-1.6, 1.6]) {
    c.beginPath()
    c.arc(X(-5.3 + dx), Y(24.8), px(0.55), 0, Math.PI * 2)
    c.fillStyle = '#2b2d30'
    c.fill()
  }
  c.fillStyle = '#d7dadd'
  c.fillRect(X(-6.0), Y(24.4), px(1.4), px(0.8))
  text(c, 'ENT', X(-5.3), Y(24.82), 0.42, '#111', 700)

  // strips of hook-and-loop for sticking things on
  c.fillStyle = '#0d0d0e'
  for (const [x, y, w, h] of [
    [-0.7, 20.3, 4.8, 2.0],
    [-0.4, 22.4, 5.6, 1.7],
    [5.0, 20.5, 1.3, 6.1],
    [8.3, 20.3, 3.5, 5.2],
    [-0.4, 24.4, 5.2, 1.6],
    [2.8, 27.0, 5.2, 11.6],
    [2.4, 38.8, 5.2, 1.9],
  ]) {
    c.fillRect(X(x), Y(y), px(w), px(h))
  }
}

function paintRadio(c: Ctx) {
  const r = RADIO
  // aerial socket and the lead going off to the right
  c.fillStyle = '#8b9096'
  c.fillRect(X(r.x + 1.2), Y(r.y - r.h / 2 - 1.5), px(1.0), px(1.7))
  c.fillRect(X(r.x + 1.6), Y(r.y - r.h / 2 - 1.6), px(4.6), px(0.6))
  // knobs
  c.fillStyle = '#1c1d1f'
  for (const dx of [-2.3, -0.7]) c.fillRect(X(r.x + dx - 0.5), Y(r.y - r.h / 2 - 0.9), px(1.0), px(1.1))
  // body
  c.fillStyle = '#18191b'
  c.beginPath()
  c.roundRect(X(r.x - r.w / 2), Y(r.y - r.h / 2), px(r.w), px(r.h), px(0.8))
  c.fill()
  c.lineWidth = px(0.08)
  c.strokeStyle = '#3a3d41'
  c.stroke()
  text(c, 'ICOM', X(r.x), Y(r.y - r.h / 2 + 1.0), 0.5, '#d7dadd', 800)
  // screen surround (the screen itself is a separate, live picture)
  c.fillStyle = '#0b0b0c'
  c.fillRect(X(RADIO_SCREEN.x - RADIO_SCREEN.w / 2 - 0.25), Y(RADIO_SCREEN.y - RADIO_SCREEN.h / 2 - 0.25), px(RADIO_SCREEN.w + 0.5), px(RADIO_SCREEN.h + 0.5))
  // keys
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 4; col++) {
      c.fillStyle = row === 0 ? '#3a3d41' : '#2a2c2f'
      c.fillRect(X(r.x - 2.75 + col * 1.42), Y(r.y - 0.2 + row * 1.05), px(1.2), px(0.75))
    }
  }
  text(c, 'VHF AIR BAND TRANSCEIVER', X(r.x), Y(r.y + 5.6), 0.26, '#8b9096', 600)
}

function paintPanel(registration: string, setting = 'QNH', hPa = '1013'): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH_CM * PX
  canvas.height = HEIGHT_CM * PX
  const c = canvas.getContext('2d')!

  // metallic blue, lighter towards the top, with a fine sparkle
  panelOutline(c)
  const blue = c.createLinearGradient(0, 0, 0, canvas.height)
  blue.addColorStop(0, '#2a63e0')
  blue.addColorStop(0.5, '#1a49c4')
  blue.addColorStop(1, '#12379c')
  c.fillStyle = blue
  c.fill()
  c.save()
  c.clip()
  let seed = 7
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < 60000; i++) {
    c.fillStyle = `rgba(${150 + Math.floor(rand() * 105)}, ${190 + Math.floor(rand() * 65)}, 255, ${0.1 + rand() * 0.3})`
    c.fillRect(rand() * canvas.width, rand() * canvas.height, 2.4, 2.4)
  }
  c.restore()
  panelOutline(c)
  c.lineWidth = px(0.25)
  c.strokeStyle = '#0c2470'
  c.stroke()

  paintSwitchesAndLabels(c, registration)
  paintAirspeed(c)
  paintVerticalSpeed(c)
  paintAltimeter(c, setting, hPa)
  paintSmall(c, FUEL, [[0, '0'], [0.5, '½'], [1, '1/1']], 0, 1, 62, [], ['FUEL'])
  paintSmall(c, OIL_PRESSURE, [[0, '0'], [2, '2'], [4, '4'], [6, '6'], [8, '8'], [10, '10']], 0, 10, 105, [[2, 5, '#2fbf5b'], [7, 10, '#e23b2e']], ['OIL', 'PRESSURE'])
  paintSmall(c, COOLANT, [[50, '50'], [100, '100'], [150, '150']], 50, 150, 75, [[60, 115, '#2fbf5b'], [120, 150, '#e23b2e']], ['COOLANT', 'TEMP'])
  paintEgt(c)
  paintTrim(c)
  paintTacho(c)
  paintSmall(c, OIL_TEMP, [[50, '50'], [100, '100'], [150, '150']], 50, 150, 75, [[90, 130, '#2fbf5b'], [135, 150, '#e23b2e']], ['OIL', 'TEMP'])
  paintRadio(c)
  return canvas
}

// ======================================================================== the 3D parts

/** Layout centimetres to metres on the panel: x right, y up, from the panel's centre. */
const at = (xCm: number, yCm: number, lift = 0.002) => new THREE.Vector3(xCm / 100, (HEIGHT_CM / 2 - yCm) / 100, lift)

/** A pointer lying along +y from its pivot, with a short tail behind. Sizes in centimetres. */
function needle(lengthCm: number, widthCm: number, tailCm: number, colour: number): THREE.Mesh {
  const [l, w, t] = [lengthCm / 100, widthCm / 100, tailCm / 100]
  const shape = new THREE.Shape()
  shape.moveTo(-w / 2, -t)
  shape.lineTo(w / 2, -t)
  shape.lineTo(w * 0.18, l)
  shape.lineTo(-w * 0.18, l)
  shape.closePath()
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: colour }))
}

function hub(radiusCm: number, colour = 0x0c0c0d): THREE.Mesh {
  return new THREE.Mesh(new THREE.CircleGeometry(radiusCm / 100, 20), new THREE.MeshBasicMaterial({ color: colour }))
}

export class Dashboard {
  readonly group = new THREE.Group()
  private readonly hands: Record<string, THREE.Mesh> = {}
  private readonly screen = document.createElement('canvas')
  private readonly screenTexture: THREE.CanvasTexture
  private readonly panel: THREE.CanvasTexture
  private sinceScreen = 1
  private readonly plaque = document.createElement('canvas')
  private readonly plaqueTexture: THREE.CanvasTexture
  /** What the plaque was last drawn with, so it is only redrawn when something on it changes. */
  private plaqueShows = ''
  private station = ''
  private callsign = ''
  private prompt: Prompt | null = null
  /** How full the tank is, 0 to 1, for the gauge. */
  private fuel = 0.46
  /** What the radio is tuned to: SafetyCom until the airfield's own is set. */
  private frequency = SAFETYCOM
  // slow-moving engine readings
  private coolantC = 82
  private oilC = 88
  private egtC = 560

  /** The registration on the panel's placard: repaints the panel. */
  setRegistration(registration: string) {
    this.callsign = registration
    this.repaint()
    this.drawPlaque()
  }

  /**
   * What the altimeter is set to. `datumM` is the height its zero is at, in the sim's metres:
   * the airfield's elevation on QFE, so the hands read height above the airfield, and the sea
   * on QNH. `hPa` is the figure for its little window.
   */
  setAltimeter(setting: 'QFE' | 'QNH', datumM: number, hPa: number) {
    this.altimeter = { setting, datumM, hPa: String(Math.round(hPa)) }
    this.repaint()
  }

  private altimeter = { setting: 'QNH', datumM: 0, hPa: '1013' }

  private repaint() {
    this.panel.image = paintPanel(this.callsign, this.altimeter.setting, this.altimeter.hPa)
    this.panel.needsUpdate = true
  }

  /** How full the tank is, 0 (empty) to 1 (full), for the fuel gauge. */
  setFuel(fraction: number) {
    this.fuel = Math.max(0, Math.min(1, fraction))
  }

  /** Who is being called, as spoken: "East Fortune Radio", "Troutbeck Traffic". It heads the plaque. */
  setStation(name: string) {
    this.station = name
    this.drawPlaque()
  }

  /** The radio call that is due, for the plaque; null when none is being prompted. */
  setPrompt(prompt: Prompt | null) {
    this.prompt = prompt
    this.drawPlaque()
  }

  constructor(anisotropy = 8) {
    const texture = (this.panel = new THREE.CanvasTexture(paintPanel('')))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = anisotropy
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH_CM / 100, HEIGHT_CM / 100),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.5 }),
    )
    this.group.add(face)

    const white = 0xf4f4f4
    const orange = 0xff5a1f
    const add = (name: string, g: { x: number; y: number }, mesh: THREE.Mesh, lift: number, cap = 0) => {
      mesh.position.copy(at(g.x, g.y, lift))
      this.group.add(mesh)
      this.hands[name] = mesh
      if (cap) {
        const c = hub(cap)
        c.position.copy(at(g.x, g.y, lift + 0.0006))
        this.group.add(c)
      }
    }
    add('airspeed', ASI, needle(ASI.r * 0.86, 0.44, 1.0, white), 0.002, 0.46)
    add('climb', VSI, needle(VSI.r * 0.86, 0.44, 1.0, white), 0.002, 0.46)
    add('thousands', ALT, needle(ALT.r * 0.5, 0.62, 0.6, white), 0.002)
    add('hundreds', ALT, needle(ALT.r * 0.88, 0.34, 1.0, white), 0.0026, 0.4)
    add('rpm', TACHO, needle(TACHO.r * 0.8, 0.34, 0.6, white), 0.002, 0.44)
    add('fuel', FUEL, needle(FUEL.r * 0.78, 0.22, 0.4, orange), 0.002, 0.34)
    add('oilPressure', OIL_PRESSURE, needle(OIL_PRESSURE.r * 0.78, 0.22, 0.4, orange), 0.002, 0.32)
    add('coolant', COOLANT, needle(COOLANT.r * 0.78, 0.22, 0.4, orange), 0.002, 0.34)
    add('oilTemp', OIL_TEMP, needle(OIL_TEMP.r * 0.78, 0.22, 0.4, orange), 0.002, 0.32)
    // the two exhaust temperature needles pivot at the sides and point inwards
    add('egtLeft', { x: EGT.x - 2.5, y: EGT.y }, needle(2.3, 0.14, 0, white), 0.002)
    add('egtRight', { x: EGT.x + 2.5, y: EGT.y }, needle(2.3, 0.14, 0, white), 0.002)

    // the radio's screen is a small live picture of its own
    this.screen.width = 256
    this.screen.height = 168
    this.screenTexture = new THREE.CanvasTexture(this.screen)
    this.screenTexture.colorSpace = THREE.SRGBColorSpace
    const lcd = new THREE.Mesh(
      new THREE.PlaneGeometry(RADIO_SCREEN.w / 100, RADIO_SCREEN.h / 100),
      new THREE.MeshBasicMaterial({ map: this.screenTexture }),
    )
    lcd.position.copy(at(RADIO_SCREEN.x, RADIO_SCREEN.y, 0.0015))
    this.group.add(lcd)

    // the plaque for the radio calls, another live picture
    this.plaque.width = PLAQUE.w * PLAQUE_PX
    this.plaque.height = PLAQUE.h * PLAQUE_PX
    this.plaqueTexture = new THREE.CanvasTexture(this.plaque)
    this.plaqueTexture.colorSpace = THREE.SRGBColorSpace
    this.plaqueTexture.anisotropy = anisotropy
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(PLAQUE.w / 100, PLAQUE.h / 100),
      new THREE.MeshBasicMaterial({ map: this.plaqueTexture, transparent: true, alphaTest: 0.5 }),
    )
    plate.position.copy(at(PLAQUE.x, PLAQUE.y, 0.004))
    this.group.add(plate)
    this.drawPlaque()
  }

  update(dt: number, model: FlightModel, controls: Controls) {
    const turn = (name: string, deg: number) => (this.hands[name].rotation.z = -rad(deg))
    const feet = (model.u - this.altimeter.datumM) * FT
    turn('airspeed', asiAngle(model.ias * MPH))
    turn('climb', vsiAngle(model.climb * FPM))
    turn('hundreds', (feet / 1000) * 360)
    turn('thousands', (feet / 10000) * 360)
    turn('rpm', tachoAngle(model.rpm))

    // engine gauges: plausible, not measured. They follow how hard the engine is working.
    const s = model.spec
    const power = Math.max(0, Math.min(1, (model.rpm - s.idleRpm) / (s.maxRpm - s.idleRpm)))
    this.coolantC += (78 + 22 * power - this.coolantC) * Math.min(1, dt / 45)
    this.oilC += (86 + 22 * power - this.oilC) * Math.min(1, dt / 90)
    this.egtC += (540 + 260 * power - this.egtC) * Math.min(1, dt / 4)
    turn('fuel', sweep(this.fuel, 0, 1, -62, 62))
    turn('oilPressure', sweep(2 + 3 * power, 0, 10, -105, 105))
    turn('coolant', sweep(this.coolantC, 50, 150, -75, 75))
    turn('oilTemp', sweep(this.oilC, 50, 150, -75, 75))
    // each needle swings up from below level as the exhaust gets hotter
    const lift = sweep(this.egtC, 400, 900, -38, 38)
    turn('egtLeft', 90 - lift)
    turn('egtRight', -90 + lift)

    this.sinceScreen += dt
    if (this.sinceScreen > 0.25) {
      this.sinceScreen = 0
      this.drawScreen(controls)
    }
  }

  /**
   * The plaque beside the radio: who to call and the aircraft's callsign at the top, and
   * under them the call that is due, in full, as it is said. A call that has just become
   * due has its heading on a bright tab for a few seconds.
   */
  private drawPlaque() {
    const p = this.prompt
    const shows = `${this.station}|${this.callsign}|${p ? `${p.when}|${p.call}|${p.fresh}` : ''}`
    if (shows === this.plaqueShows) return
    this.plaqueShows = shows
    const c = this.plaque.getContext('2d')!
    const w = this.plaque.width
    const h = this.plaque.height
    const cm = (v: number) => v * PLAQUE_PX
    c.clearRect(0, 0, w, h)
    // the plate: black, with a pale engraved edge and a screw in each corner
    c.fillStyle = '#101214'
    c.beginPath()
    c.roundRect(0, 0, w, h, cm(0.5))
    c.fill()
    c.lineWidth = cm(0.07)
    c.strokeStyle = '#aeb4ba'
    c.beginPath()
    c.roundRect(cm(0.22), cm(0.22), w - cm(0.44), h - cm(0.44), cm(0.36))
    c.stroke()
    c.fillStyle = '#7d848b'
    for (const [x, y] of [[0.62, 0.62], [PLAQUE.w - 0.62, 0.62], [0.62, PLAQUE.h - 0.62], [PLAQUE.w - 0.62, PLAQUE.h - 0.62]]) {
      c.beginPath()
      c.arc(cm(x), cm(y), cm(0.16), 0, Math.PI * 2)
      c.fill()
    }
    const left = cm(0.9)
    const wide = w - left * 2
    c.textAlign = 'left'
    c.textBaseline = 'middle'
    const line = (s: string, y: number, sizeCm: number, colour: string, style = '700') => {
      c.font = `${style} ${cm(sizeCm)}px system-ui, sans-serif`
      c.fillStyle = colour
      c.fillText(s, left, cm(y), wide)
    }
    // who is called on the left, and who is calling on the right
    line(this.station.toUpperCase(), 1.3, 0.5, '#aeb4ba')
    c.textAlign = 'right'
    c.font = `800 ${cm(0.86)}px system-ui, sans-serif`
    c.fillStyle = '#f4f4f4'
    c.fillText(this.callsign, w - left, cm(1.26))
    c.textAlign = 'left'
    c.fillStyle = '#3a3f45'
    c.fillRect(left, cm(2.0), wide, cm(0.05))
    if (!p) {
      line('NO CALL DUE', 2.9, 0.5, '#7d848b')
      this.plaqueTexture.needsUpdate = true
      return
    }
    // when it is said: on a bright tab while it is newly due
    const when = `SAY · ${p.when.toUpperCase()}`
    c.font = `700 ${cm(0.52)}px system-ui, sans-serif`
    if (p.fresh) {
      c.fillStyle = '#ffe9a8'
      c.fillRect(left - cm(0.2), cm(2.42), Math.min(wide + cm(0.4), c.measureText(when).width + cm(0.4)), cm(0.95))
    }
    line(when, 2.91, 0.52, p.fresh ? '#101214' : '#ffe9a8')
    // the call, broken where it will fit
    c.font = `italic 600 ${cm(0.8)}px system-ui, sans-serif`
    const lines: string[] = []
    let row = ''
    for (const word of `\u201c${p.call}\u201d`.split(' ')) {
      const next = row ? `${row} ${word}` : word
      if (row && c.measureText(next).width > wide) {
        lines.push(row)
        row = word
      } else {
        row = next
      }
    }
    if (row) lines.push(row)
    // a long call (the first one inbound) is set a little closer so that it all goes on
    const pitch = Math.min(1.05, (PLAQUE.h - 4.2) / lines.length)
    lines.forEach((text, i) => line(text, 4.2 + i * pitch, 0.8, '#ffe9a8', 'italic 600'))
    this.plaqueTexture.needsUpdate = true
  }

  /** Tune the radio: the airfield's own frequency as its plate writes it, such as "118.755". */
  setFrequency(frequency: string) {
    this.frequency = frequency
    this.sinceScreen = Infinity
  }

  /**
   * The radio screen shows the frequency it is tuned to and, underneath, what the sim is
   * reading from the bar. In the headset there is nowhere else to see that.
   */
  private drawScreen(controls: Controls) {
    const c = this.screen.getContext('2d')!
    c.fillStyle = '#9fb096'
    c.fillRect(0, 0, 256, 168)
    c.fillStyle = '#1e2a18'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '700 44px ui-monospace, Menlo, monospace'
    c.fillText(this.frequency, 128, 46, 240)
    c.font = '700 22px ui-monospace, Menlo, monospace'
    c.fillText('BAR', 128, 88)
    const pct = (v: number) => `${Math.round(Math.abs(v) * 100)}%`
    const fore = Math.abs(controls.pitch) < 0.03 ? 'HANDS OFF' : controls.pitch > 0 ? `${pct(controls.pitch)} BACK` : `${pct(controls.pitch)} FWD`
    const side = Math.abs(controls.roll) < 0.03 ? '' : `  ${controls.roll > 0 ? 'R' : 'L'} ${pct(controls.roll)}`
    c.font = '700 30px ui-monospace, Menlo, monospace'
    c.fillText(`${fore}${side}`, 128, 122)
    this.screenTexture.needsUpdate = true
  }
}
