// The ground under a runway, made smooth.
//
// The ground comes from a laser survey, one height every metre or so, each a few
// centimetres out. Over a field that does not show. Under the wheels at 45 mph it is a
// jolt ten times a second, on a tarmac runway as much as on a rough strip, and now and
// then the survey has caught something that was standing on the runway that day. So the
// ground under each runway is redrawn before anything is built on it: the survey's own
// heights, with everything shorter than a few tens of metres taken out along the runway,
// and one even tilt across it. The slope of the runway and any hump or dip in it stay.
//
// It is done here, when a pack is loaded, not when the pack is baked, so it follows a
// runway that has been moved on the map page and needs no pack to be built again.

type Point = [number, number]

/** A square grid of heights centred on the pack centre, as `scenery.ts` holds each ring. */
export interface HeightGrid {
  half: number
  /** Points along each side. */
  n: number
  /** Metres between points. */
  cell: number
  /** n * n heights in metres, row 0 along the north edge. */
  h: Float32Array
}

export interface RunwayStrip {
  ends: [Point, Point]
  widthM: number
}

/** How far along the runway a bump has to reach to be kept: the spread, in metres, of the averaging along it. */
export const SMOOTH_M = 8
/** The ground is made smooth this far beyond each end as well, for the roll past the end and the last of the approach. */
export const BEYOND_M = 15
const STEP = 2

/** Height at a point of a grid, between its four nearest points. */
export function gridHeight(r: HeightGrid, e: number, n: number): number {
  const max = r.n - 1
  const x = Math.min(max, Math.max(0, (e + r.half) / r.cell))
  const y = Math.min(max, Math.max(0, (r.half - n) / r.cell))
  const c = Math.min(max - 1, Math.floor(x))
  const w = Math.min(max - 1, Math.floor(y))
  const fx = x - c
  const fy = y - w
  const i = w * r.n + c
  const top = r.h[i] + (r.h[i + 1] - r.h[i]) * fx
  const bottom = r.h[i + r.n] + (r.h[i + r.n + 1] - r.h[i + r.n]) * fx
  return top + (bottom - top) * fy
}

/** The finest grid that covers a point: the rings are given finest first. */
function heightIn(rings: HeightGrid[], e: number, n: number): number {
  for (const r of rings) if (Math.abs(e) <= r.half && Math.abs(n) <= r.half) return gridHeight(r, e, n)
  return gridHeight(rings[rings.length - 1], e, n)
}

/** Each value replaced by the middle one of those round it: one freak height cannot pull the line. */
function median(values: number[], reach: number): number[] {
  return values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1).sort((a, b) => a - b)
    return near[near.length >> 1]
  })
}

/** A bell-shaped running average, `spread` samples wide. The ends are carried on as they lie, so a slope stays a slope. */
function bell(values: number[], spread: number): number[] {
  const reach = Math.ceil(spread * 3)
  const weights: number[] = []
  for (let k = -reach; k <= reach; k++) weights.push(Math.exp(-(k * k) / (2 * spread * spread)))
  const last = values.length - 1
  // beyond an end, carry on at the slope of the last stretch
  const run = Math.min(last, Math.max(1, Math.round(spread * 2)))
  const slopeIn = (values[run] - values[0]) / run
  const slopeOut = (values[last] - values[last - run]) / run
  const at = (i: number) => (i < 0 ? values[0] + slopeIn * i : i > last ? values[last] + slopeOut * (i - last) : values[i])
  return values.map((_, i) => {
    let sum = 0
    let total = 0
    for (let k = -reach; k <= reach; k++) {
      sum += at(i + k) * weights[k + reach]
      total += weights[k + reach]
    }
    return sum / total
  })
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/**
 * Make the ground under each runway smooth, in every ring it lies in. `rings` are finest
 * first and are changed in place. Do it before the rings' edges are matched to each other
 * and before any ground is drawn.
 */
export function smoothRunways(rings: HeightGrid[], runways: RunwayStrip[]): void {
  if (!rings.length) return
  // every runway's new surface is worked out from the ground as surveyed, before any of it is changed
  const strips = runways
    .map((rw) => {
      const [a, b] = rw.ends
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (!(length > 20) || !(rw.widthM > 0)) return null
      const u: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
      const v: Point = [-u[1], u[0]]
      const half = rw.widthM / 2
      // the line down the middle, from well before one end to well beyond the other
      const lead = BEYOND_M + 4 * SMOOTH_M
      const count = Math.ceil((length + 2 * lead) / STEP) + 1
      const middle: number[] = []
      const tilt: number[] = []
      const across = [-1, -0.5, 0, 0.5, 1].map((k) => k * half)
      for (let i = 0; i < count; i++) {
        const s = -lead + i * STEP
        const heights = across.map((t) => heightIn(rings, a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t))
        const mean = heights.reduce((sum, h) => sum + h, 0) / heights.length
        middle.push(mean)
        // the best straight line across: metres up for each metre to the left
        tilt.push(across.reduce((sum, t, k) => sum + t * (heights[k] - mean), 0) / across.reduce((sum, t) => sum + t * t, 0))
      }
      const reach = Math.round(SMOOTH_M / STEP)
      return { a, u, v, half, length, lead, middle: bell(median(middle, reach), reach), tilt: bell(median(tilt, reach), reach * 2) }
    })
    .filter((s) => s !== null)
  if (!strips.length) return

  for (const ring of rings) {
    const change = new Float32Array(ring.h.length)
    const weight = new Float32Array(ring.h.length)
    for (const strip of strips) {
      // smooth in full to a little beyond the edge, so that every grid point the wheels' height
      // is worked out from is one of the smooth ones; then ease back into the ground as surveyed
      const full = strip.half + Math.max(3, ring.cell * 1.5)
      const fade = Math.max(8, ring.cell * 2)
      const reach = full + fade
      const ends: Point[] = [-BEYOND_M - fade, strip.length + BEYOND_M + fade].map((s) => [strip.a[0] + strip.u[0] * s, strip.a[1] + strip.u[1] * s])
      const col0 = Math.max(0, Math.floor((Math.min(ends[0][0], ends[1][0]) - reach + ring.half) / ring.cell))
      const col1 = Math.min(ring.n - 1, Math.ceil((Math.max(ends[0][0], ends[1][0]) + reach + ring.half) / ring.cell))
      const row0 = Math.max(0, Math.floor((ring.half - Math.max(ends[0][1], ends[1][1]) - reach) / ring.cell))
      const row1 = Math.min(ring.n - 1, Math.ceil((ring.half - Math.min(ends[0][1], ends[1][1]) + reach) / ring.cell))
      for (let row = row0; row <= row1; row++) {
        for (let col = col0; col <= col1; col++) {
          const e = -ring.half + col * ring.cell - strip.a[0]
          const n = ring.half - row * ring.cell - strip.a[1]
          const s = e * strip.u[0] + n * strip.u[1]
          const t = e * strip.v[0] + n * strip.v[1]
          const beyond = Math.max(-BEYOND_M - s, s - strip.length - BEYOND_M)
          const w = ease(1 - (Math.abs(t) - full) / fade) * ease(1 - beyond / fade)
          if (w <= 0) continue
          const at = Math.min(strip.middle.length - 1.001, Math.max(0, (s + strip.lead) / STEP))
          const k = Math.floor(at)
          const f = at - k
          const height = strip.middle[k] + (strip.middle[k + 1] - strip.middle[k]) * f + (strip.tilt[k] + (strip.tilt[k + 1] - strip.tilt[k]) * f) * t
          const i = row * ring.n + col
          change[i] += w * (height - ring.h[i])
          weight[i] += w
        }
      }
    }
    // where two runways cross, each has its say in proportion
    for (let i = 0; i < change.length; i++) if (weight[i] > 0) ring.h[i] += change[i] / Math.max(1, weight[i])
  }
}
