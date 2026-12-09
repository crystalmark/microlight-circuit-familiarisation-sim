// Checks on how the view rides on Google's ground near the surface. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ViewRide } from '../src/ride.ts'

const SIM = 100
/** Fly along at 25 m/s over a surface, from one height above the sim's ground to another; what the view did. */
function fly(top: (e: number) => number, fromAgl: number, toAgl: number, metres = 600, ride = new ViewRide(), startE = 0) {
  const dt = 1 / 72
  let lo = Infinity
  let hi = -Infinity
  let fastest = 0
  let last = NaN
  let end = 0
  for (let e = startE; e < startE + metres; e += 25 * dt) {
    const agl = fromAgl + ((toAgl - fromAgl) * (e - startE)) / metres
    end = ride.update(e, 0, SIM, agl, dt, true, (se) => ({ height: SIM + top(se), across: 40 }))
    lo = Math.min(lo, end)
    hi = Math.max(hi, end)
    if (!Number.isNaN(last)) fastest = Math.max(fastest, Math.abs(end - last) / dt)
    last = end
  }
  return { lo, hi, fastest, end, ride }
}

test('a low approach over houses and woods does not carry the view up and over them', () => {
  // a row of 8 m houses, 12 m deep, every 30 m under the approach: 150 ft down to 50 ft
  const houses = (e: number) => (((e % 30) + 30) % 30 < 12 ? 8 : 0)
  const over = fly(houses, 45, 15)
  console.log(`  over a row of 8 m houses: the view moved between ${over.lo.toFixed(2)} and ${over.hi.toFixed(2)} m, at up to ${over.fastest.toFixed(2)} m/s`)
  assert.ok(over.hi < 0.3 && over.lo > -0.3, 'it used to go up and over each one')
  assert.ok(over.ride.under >= 0, 'what is under the aircraft is still known, for its shadow')
  // a 12 m wood all the way
  const wood = fly(() => 12, 45, 15)
  assert.ok(Math.abs(wood.hi) < 0.05 && Math.abs(wood.lo) < 0.05)
  // a field, then a house right at the end with the wheels nearly down
  const last = fly((e) => (e > 560 ? 6 : 0), 30, 1)
  assert.ok(Math.abs(last.end) < 0.1)
})

test("where Google's ground sits a little off the sim's, the view still rides on it", () => {
  // a field a metre higher on Google's ground than on the sim's
  const field = fly(() => 1, 45, 0)
  console.log(`  a field 1 m higher on Google's ground: the view ends ${field.end.toFixed(2)} m up`)
  assert.ok(Math.abs(field.end - 1) < 0.08)
  assert.ok(field.fastest < 0.5, 'and gets there gently')
  // the difference drifting from nothing to 3 m over 600 m is followed
  const drift = fly((e) => (3 * e) / 600, 20, 0)
  assert.ok(Math.abs(drift.end - 3) < 0.2)
  // houses standing on that field: still the field
  const both = fly((e) => 1 + (((e % 30) + 30) % 30 < 12 ? 8 : 0), 45, 0)
  assert.ok(Math.abs(both.end - 1) < 0.15 && both.hi < 1.2)
})

test('after a stretch with no ground to go by, it is found again', () => {
  // over a wood for 300 m, then out over a field that is 1.5 m up on Google's ground
  const out = fly((e) => (e < 300 ? 12 : 1.5), 20, 0)
  assert.ok(Math.abs(out.end - 1.5) < 0.15)
  // a step in Google's ground itself, as finer tiles come in 2 m lower: taken up within a few seconds
  const step = fly((e) => (e < 200 ? 2.5 : 0.5), 10, 0, 500)
  assert.ok(Math.abs(step.end - 0.5) < 0.1)
  // well above the ground the view is not moved at all, and above 1,000 ft nothing is sounded
  const high = new ViewRide()
  let asked = 0
  for (let t = 0; t < 5; t += 1 / 72) {
    assert.equal(high.update(t * 25, 0, SIM, 400, 1 / 72, true, () => (asked++, { height: SIM + 2, across: 40 })), 0)
  }
  assert.equal(asked, 0)
})
