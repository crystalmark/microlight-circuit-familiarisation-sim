// Checks on how the flight is moved on from one drawn frame to the next. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUIK_R } from '../src/sim/aircraft.ts'
import { FlightModel, type World } from '../src/sim/flightModel.ts'
import { paces } from '../src/sim/pace.ts'

const STEP = 1 / 120
const world: World = { groundHeight: () => 0, wind: { e: 0, n: 0 } }

test('every frame moves the flight on by its own length, whatever the headset draws at', () => {
  for (const hz of [60, 72, 90, 120]) {
    const moved: number[] = []
    for (let f = 0; f < 24; f++) {
      const { count, each } = paces(1 / hz, STEP)
      assert.ok(each <= STEP + 1e-12, 'no step longer than the flight is tested at')
      moved.push(count * each * 30)
    }
    const spread = Math.max(...moved) - Math.min(...moved)
    console.log(`  ${hz} Hz: ${paces(1 / hz, STEP).count} steps a frame, ${moved[0].toFixed(3)} m a frame at 67 mph, the same every frame`)
    assert.ok(spread < 1e-9, `${hz} Hz: the world moves the same distance every frame`)
    assert.ok(Math.abs(moved[0] - 30 / hz) < 1e-9)
  }
  // the old way, for the record: at 72 a second one frame got one step and the next two
  let carry = 0
  const old: number[] = []
  for (let f = 0; f < 12; f++) {
    carry += 1 / 72
    let n = 0
    while (carry >= STEP - 1e-12) {
      carry -= STEP
      n++
    }
    old.push(n)
  }
  assert.ok(old.includes(1) && old.includes(2))
  // nothing to do while paused, and a long frame is cut into short steps
  assert.deepEqual(paces(0, STEP), { count: 0, each: 0 })
  assert.equal(paces(0.1, STEP).count, 12)
})

test('the flight comes out the same whichever of those it is stepped at', () => {
  // a take-off, a climb and a turn: 40 seconds of it
  const fly = (hz: number) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, world)
    let lift = NaN
    for (let t = 0; t < 40; t += 1 / hz) {
      const { count, each } = paces(1 / hz, STEP)
      const c = { pitch: t > 6 ? -0.25 : 0, roll: t > 25 && t < 31 ? 0.4 : 0, throttle: 1, steer: 0, brake: 0 }
      for (let k = 0; k < count; k++) m.step(each, c, world)
      if (Number.isNaN(lift) && !m.onGround) lift = t
    }
    return { lift, e: m.e, n: m.n, u: m.u, heading: (m.heading * 180) / Math.PI, v: m.v }
  }
  const base = fly(120)
  assert.ok(base.u > 60, 'it took off and climbed')
  for (const hz of [60, 72, 90]) {
    const f = fly(hz)
    const away = Math.hypot(f.e - base.e, f.n - base.n)
    console.log(`  ${hz} Hz: off the ground at ${f.lift.toFixed(2)} s (${base.lift.toFixed(2)}), ${away.toFixed(1)} m and ${(f.u - base.u).toFixed(2)} m of height from where 120 Hz puts it after 40 s`)
    assert.ok(Math.abs(f.lift - base.lift) < 0.15)
    assert.ok(away < 3, 'within a few metres after 1 km of flying')
    assert.ok(Math.abs(f.u - base.u) < 0.5)
    assert.ok(Math.abs(f.v - base.v) < 0.3)
  }
})
