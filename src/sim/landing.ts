// Judging a landing from what was happening as the wheels met the ground. No graphics in
// here, so it can be checked by the tests.

import { directions } from '../circuit.ts'
import type { AircraftSpec, Touchdown } from './flightModel.ts'

export type Grade = 'gentle' | 'good' | 'firm' | 'heavy' | 'damaging' | 'crash'
const ORDER: Grade[] = ['gentle', 'good', 'firm', 'heavy', 'damaging', 'crash']
const worse = (a: Grade, b: Grade): Grade => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b)

const MPH = 2.23694
const FPM = 196.85

type Point = [number, number]
export interface RunwayLike {
  name: string
  widthM: number
  ends: [Point, Point]
}

/**
 * How far the wheels have to come back off the ground for it to count as a bounce, metres
 * (about a foot). Touching down at flying speed, the wing is still carrying the aircraft and
 * the wheels skim: they leave the ground by an inch or two and come back, sometimes several
 * times, as the speed goes. That is one landing, not a string of bounces.
 */
export const BOUNCE_M = 0.3

/** Where on a runway the wheels came down. */
export interface Spot {
  /** The runway number being landed on, for example "29". */
  number: string
  /** Metres past the start of the runway in the landing direction (negative: short of it). */
  alongM: number
  lengthM: number
  /** Metres from the middle line: + is to the right of it. */
  rightM: number
}

export interface LandingReport {
  grade: Grade
  /** For example "Landing: firm". */
  title: string
  /** The figures, a line each. */
  lines: string[]
  /** What was wrong with it, if anything, most serious first. */
  remarks: string[]
}

/** Which runway the wheels came down on, if any, taken in the direction the aircraft was pointing. */
export function spotOn(t: Touchdown, runways: RunwayLike[]): Spot | null {
  const nose: Point = [Math.sin(t.heading), Math.cos(t.heading)]
  for (const runway of runways) {
    // the direction of use that the nose most nearly agrees with
    const d = directions(runway).reduce((a, b) => {
      const facing = (x: typeof a) => (x.to[0] - x.from[0]) * nose[0] + (x.to[1] - x.from[1]) * nose[1]
      return facing(a) >= facing(b) ? a : b
    })
    const length = Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1]) || 1
    const u: Point = [(d.to[0] - d.from[0]) / length, (d.to[1] - d.from[1]) / length]
    const along = (t.e - d.from[0]) * u[0] + (t.n - d.from[1]) * u[1]
    const right = (t.e - d.from[0]) * u[1] - (t.n - d.from[1]) * u[0]
    if (along > -15 && along < length + 15 && Math.abs(right) < runway.widthM / 2 + 2) return { number: d.number, alongM: along, lengthM: length, rightM: right }
  }
  return null
}

/**
 * How good a landing was. The grade goes mostly by how fast the wheels met the ground,
 * against what the undercarriage is built for; sliding sideways, a wing low and bouncing
 * can only make it worse. `bounces` is how many times it left the ground again.
 */
export function gradeLanding(t: Touchdown, spec: AircraftSpec, spot: Spot | null, bounces = 0): LandingReport {
  const sink = Math.max(0, t.sinkMs)
  const limit = spec.gearLimitMs
  let grade: Grade =
    sink > spec.gearFailMs ? 'crash' : sink > limit ? 'damaging' : sink > limit * 0.8 ? 'heavy' : sink > limit * 0.57 ? 'firm' : sink > limit * 0.29 ? 'good' : 'gentle'
  const remarks: string[] = []
  if (grade === 'damaging') remarks.push(`harder than the undercarriage is built for (${Math.round(limit * FPM / 5) * 5} ft/min)`)

  const stall = spec.stallAtMtowMs * Math.sqrt(spec.massKg / spec.mtowKg)
  // Sideways over the ground. A flexwing lands pointing the way it is going through the air,
  // so in a crosswind this is simply the wind across the runway and the pilot cannot fly it
  // off: a light one is only remarked on, and it is marked down from about 8 kt across.
  const drift = Math.abs(t.driftMs)
  const side = t.driftMs > 0 ? 'right' : 'left'
  if (drift > 7) {
    grade = worse(grade, 'heavy')
    remarks.push(`sliding ${side} at ${(drift * MPH).toFixed(0)} mph: a heavy side load`)
  } else if (drift > 4) {
    grade = worse(grade, 'firm')
    remarks.push(`sliding ${side} at ${(drift * MPH).toFixed(0)} mph`)
  } else if (drift > 2.5) {
    remarks.push(`drifting ${side} at ${(drift * MPH).toFixed(0)} mph`)
  }
  const bank = (Math.abs(t.bankRad) * 180) / Math.PI
  if (bank > 15) {
    grade = worse(grade, 'heavy')
    remarks.push(`${bank.toFixed(0)}° of bank: one wheel well before the other`)
  } else if (bank > 8) {
    grade = worse(grade, 'firm')
    remarks.push(`${bank.toFixed(0)}° of bank`)
  }
  if (bounces > 0) {
    grade = worse(grade, bounces > 1 ? 'heavy' : 'firm')
    remarks.push(bounces === 1 ? 'bounced once' : `bounced ${bounces} times`)
  }
  if (t.airMs > stall * 2) remarks.push(`very fast: ${(t.airMs / stall).toFixed(1)} times the stall`)
  else if (t.airMs > stall * 1.6) remarks.push(`fast: ${(t.airMs / stall).toFixed(1)} times the stall`)
  if (!spot) remarks.push('not on a runway')
  else if (spot.alongM < 0) remarks.push(`${Math.round(-spot.alongM)} m short of the runway`)
  else if (spot.alongM > spot.lengthM * 0.5) remarks.push(`long: over half the runway behind you`)

  const lines = [
    `${Math.round((sink * FPM) / 10) * 10} ft/min down at ${Math.round(t.airMs * MPH)} mph (${Math.round(t.groundMs * MPH)} mph over the ground)`,
  ]
  if (spot) {
    const side = Math.abs(spot.rightM) < 1 ? 'on the middle' : `${Math.abs(spot.rightM).toFixed(0)} m ${spot.rightM > 0 ? 'right' : 'left'} of the middle`
    const where = spot.alongM < 0 ? `${Math.round(-spot.alongM)} m short of runway ${spot.number}` : `${Math.round(spot.alongM)} m into runway ${spot.number}`
    lines.push(`${where}, ${side}, ${Math.max(0, Math.round(spot.lengthM - spot.alongM))} m left`)
  }
  return { grade, title: `Landing: ${grade}`, lines, remarks }
}
