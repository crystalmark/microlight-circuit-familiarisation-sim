// Checks on the smoothing of the ground under a runway: that the survey's jitter goes,
// and the runway's own slope and shape stay.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gridHeight, smoothRunways, type HeightGrid, type RunwayStrip } from '../src/runwayGround.ts'

/** A made-up square of ground, `cell` metres between points, with a height for every point. */
function ground(size: number, cell: number, height: (e: number, n: number) => number): HeightGrid {
  const n = size / cell + 1
  const h = new Float32Array(n * n)
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) h[row * n + col] = height(-size / 2 + col * cell, size / 2 - row * cell)
  return { half: size / 2, n, cell, h }
}

/** The same few centimetres of error at the same place every time, like a survey's. */
const jitter = (e: number, n: number) => (((Math.sin(e * 12.9898 + n * 78.233) * 43758.5453) % 1) - 0) * 0.03

/** Riding along the middle at 20 m/s: the biggest change in up-and-down speed within 2 m of ground, m/s. */
function jolt(r: HeightGrid, rw: RunwayStrip, off = 0): number {
  const [a, b] = rw.ends
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const z: number[] = []
  for (let s = 0; s <= length; s += 0.5) z.push(gridHeight(r, a[0] + u[0] * s - u[1] * off, a[1] + u[1] * s + u[0] * off))
  const climb = z.slice(1).map((v, i) => ((v - z[i]) / 0.5) * 20)
  let worst = 0
  for (let i = 4; i < climb.length; i++) worst = Math.max(worst, Math.abs(climb[i] - climb[i - 4]))
  return worst
}

const runway: RunwayStrip = { ends: [[-250, -120], [230, 140]], widthM: 18 }
/** A runway on a 2 per cent slope with a long, low hump in it. */
const lie = (e: number, n: number) => 50 + 0.02 * e - 0.004 * n + 0.6 * Math.exp(-((e - 40) ** 2 + (n - 30) ** 2) / (2 * 90 ** 2))

test('the jitter of the survey is taken out from under a runway, on fine ground and on coarse', () => {
  for (const cell of [2, 4]) {
    const r = ground(1024, cell, (e, n) => lie(e, n) + jitter(e, n))
    const before = Math.max(jolt(r, runway), jolt(r, runway, 5), jolt(r, runway, -5))
    smoothRunways([r], [runway])
    const after = Math.max(jolt(r, runway), jolt(r, runway, 5), jolt(r, runway, -5))
    console.log(`  ${cell} m ground: jolts of up to ${before.toFixed(2)} m/s at 45 mph before, ${after.toFixed(2)} after`)
    assert.ok(before > 0.3, 'the made-up ground should be rough to start with')
    assert.ok(after < 0.06, `still ${after.toFixed(2)} m/s`)
  }
})

test("the runway's slope and its long hump are left as they are", () => {
  const r = ground(1024, 2, (e, n) => lie(e, n) + jitter(e, n))
  smoothRunways([r], [runway])
  const [a, b] = runway.ends
  for (let k = 0; k <= 20; k++) {
    const e = a[0] + ((b[0] - a[0]) * k) / 20
    const n = a[1] + ((b[1] - a[1]) * k) / 20
    assert.ok(Math.abs(gridHeight(r, e, n) - lie(e, n)) < 0.04, `${(gridHeight(r, e, n) - lie(e, n)).toFixed(3)} m out, ${k * 5}% of the way along`)
  }
})

test('something the survey caught standing on the runway is taken away, not spread about', () => {
  // a van, say: 1.5 m high over a few metres, a third of the way along
  const van = (e: number, n: number) => (Math.hypot(e + 90, n + 33) < 3 ? 1.5 : 0)
  const r = ground(1024, 2, (e, n) => lie(e, n) + van(e, n))
  assert.ok(gridHeight(r, -90, -33) - lie(-90, -33) > 1)
  smoothRunways([r], [runway])
  for (let d = -30; d <= 30; d += 2) {
    const e = -90 + d * 0.88
    const n = -33 + d * 0.48
    assert.ok(Math.abs(gridHeight(r, e, n) - lie(e, n)) < 0.08, `${(gridHeight(r, e, n) - lie(e, n)).toFixed(2)} m of van left ${d} m along`)
  }
})

test('the ground away from the runway is not touched, and the join is not a step', () => {
  const rough = (e: number, n: number) => lie(e, n) + jitter(e, n)
  const r = ground(1024, 2, rough)
  const asSurveyed = ground(1024, 2, rough)
  smoothRunways([r], [runway])
  // 60 m off to one side of the middle of the runway, and well beyond each end
  for (const [e, n] of [[-10 - 29, 10 + 53], [-250 - 80, -120 - 43], [230 + 80, 140 + 43], [400, -400]] as const) {
    assert.equal(gridHeight(r, e, n), gridHeight(asSurveyed, e, n), `changed at ${e}, ${n}`)
  }
  // walking out across the edge: never more than the survey's own few centimetres from one metre to the next
  const mid = [-10, 10]
  let last = gridHeight(r, mid[0], mid[1])
  for (let t = 1; t <= 40; t++) {
    const here = gridHeight(r, mid[0] - 0.48 * t, mid[1] + 0.88 * t)
    assert.ok(Math.abs(here - last) < 0.07, `a step of ${(here - last).toFixed(2)} m, ${t} m out from the middle`)
    last = here
  }
})

test('a runway that runs out of the fine ground is smooth in the coarse ground too', () => {
  const rough = (e: number, n: number) => lie(e, n) + jitter(e, n)
  const fine = ground(256, 2, rough)
  const coarse = ground(1024, 8, rough)
  const before = jolt(coarse, runway)
  smoothRunways([fine, coarse], [runway])
  assert.ok(jolt(fine, { ends: [[-110, -44], [110, 75]], widthM: 18 }) < 0.06)
  assert.ok(jolt(coarse, runway) < before / 4, `${before.toFixed(2)} to ${jolt(coarse, runway).toFixed(2)}`)
})
