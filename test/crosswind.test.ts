// Checks on crosswind: the wing lifting and the nose swinging on the ground, weathercocking
// at lift-off, and landing crabbed. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUIK_R } from '../src/sim/aircraft.ts'
import { FlightModel, type Controls, type World } from '../src/sim/flightModel.ts'
import { gradeLanding } from '../src/sim/landing.ts'

const MPH = 2.23694
const FT = 3.28084
const KT = 0.514444
const DT = 1 / 120
const DEG = 180 / Math.PI
/** The runway runs north. The wind is from the west, the pilot's left, straight across. */
const fromLeft = (kt: number): World => ({ groundHeight: () => 0, wind: { e: kt * KT, n: 0 } })
/** An angle as degrees either side of north. */
const off = (rad: number) => (((rad * DEG + 540) % 360) - 180)

/** A take-off roll, bar fully out. `hold` is the roll input held throughout; `steer` keeps the nose north if true. */
function takeOff(kt: number, hold: number, steer: boolean) {
  const world = fromLeft(kt)
  const m = new FlightModel(QUIK_R)
  m.reset(0, 0, 0, world)
  let tilt = 0
  let swung = 0
  let t = 0
  for (; t < 20 && m.onGround && !m.crashed; t += DT) {
    const c: Controls = { pitch: -1, roll: hold, throttle: 1, brake: 0, steer: steer ? Math.max(-1, Math.min(1, -off(m.heading) * 0.4)) : 0 }
    m.step(DT, c, world)
    if (m.onGround) {
      tilt = Math.max(tilt, Math.abs(m.bank) * DEG)
      swung = off(m.heading)
    }
  }
  return { m, tilt, swung, world, t }
}

test('a light crosswind on the take-off roll tilts the wing a little; a strong one, left alone, puts the tip on the ground', () => {
  const light = takeOff(5, 0, true)
  const strong = takeOff(15, 0, true)
  console.log(`  hands off the bar: 5 kt across tilts the wing ${light.tilt.toFixed(0)}°; 15 kt: ${strong.m.crashed}`)
  assert.equal(light.m.crashed, null)
  assert.ok(light.tilt > 1 && light.tilt < 9)
  assert.match(strong.m.crashed ?? '', /wind got under the wing/)
})

test('holding the into-wind wing down gets it off in 15 kt across', () => {
  // wind from the left lifts the left wing: hold it down, which is rolling left
  const held = takeOff(15, -0.5, true)
  console.log(`  15 kt across, wing held down: off in ${held.t.toFixed(1)} s, wing never more than ${held.tilt.toFixed(0)}° over`)
  assert.equal(held.m.crashed, null)
  assert.equal(held.m.onGround, false)
  assert.ok(held.tilt < 10)
})

test('on the roll the nose swings into wind unless it is steered straight', () => {
  const free = takeOff(8, -0.3, false)
  const steered = takeOff(8, -0.3, true)
  console.log(`  8 kt across: left to itself the nose is ${Math.abs(free.swung).toFixed(0)}° into wind by lift-off; steered, ${Math.abs(steered.swung).toFixed(1)}°`)
  assert.ok(free.swung < -2, 'into wind is to the left')
  assert.ok(Math.abs(steered.swung) < 1.5)
})

test('at lift-off the nose weathercocks into wind and the path over the ground carries straight on', () => {
  const { m, world } = takeOff(10, -0.35, true)
  assert.equal(m.crashed, null)
  // the moment after leaving the ground: going through the air crabbed into wind, but over the ground still north
  const crab = off(m.heading)
  const expected = -Math.atan2(10 * KT, m.v) * DEG
  const before = { e: m.e, n: m.n, nose: off(m.nose) }
  for (let t = 0; t < 1; t += DT) m.step(DT, { pitch: -0.6, roll: 0, throttle: 1, steer: 0, brake: 0 }, world)
  const track = Math.atan2(m.e - before.e, m.n - before.n) * DEG
  console.log(`  10 kt across: crabbed ${Math.abs(crab).toFixed(0)}° into wind, track over the ground ${track.toFixed(1)}° off the runway; the nose took a moment to follow (${before.nose.toFixed(0)}° then ${off(m.nose).toFixed(0)}°)`)
  assert.ok(Math.abs(crab - expected) < 2.5 && crab < -8)
  assert.ok(Math.abs(track) < 3)
  assert.ok(Math.abs(before.nose) < Math.abs(crab) * 0.5, 'the nose does not snap round')
  assert.ok(Math.abs(off(m.nose) - off(m.heading)) < 6, 'but is most of the way there within a second')
})

/** A landing along the runway (north) in a wind from the left, crabbed into it so as to track straight. */
function land(kt: number) {
  const world = fromLeft(kt)
  const m = new FlightModel(QUIK_R)
  m.reset(0, 0, 0, world)
  m.onGround = false
  m.u = 4 / FT
  m.v = 52 / MPH
  m.gamma = -0.03
  m.heading = (-Math.asin((kt * KT) / m.v) + 2 * Math.PI) % (2 * Math.PI)
  m.nose = m.heading
  const crab = off(m.heading)
  let t = 0
  const hold = m.barFor(52 / MPH, 0)
  // hold the approach speed, and round out a little in the last few feet
  for (; t < 10 && !m.onGround && !m.crashed; t += DT) m.step(DT, { pitch: Math.max(-1, hold - (m.u < 3 / FT ? 0.3 : 0)), roll: 0, throttle: 0, steer: 0, brake: 0 }, world)
  const noseAtTouch = off(m.nose)
  const e0 = m.e
  // hold the into-wind wing down on the roll-out, and steer straight
  for (let s = 0; s < 3 && !m.crashed; s += DT) {
    m.step(DT, { pitch: 0, roll: -Math.min(1, kt / 22), throttle: 0, brake: 1, steer: Math.max(-1, Math.min(1, -off(m.heading) * 0.4)) }, world)
  }
  return { m, crab, noseAtTouch, sideways: m.e - e0 }
}

test('landing crabbed in a crosswind: the trike straightens and rolls on down the runway', () => {
  const { m, crab, noseAtTouch, sideways } = land(10)
  assert.equal(m.crashed, null)
  const t = m.touchdown!
  const report = gradeLanding(t, QUIK_R, null)
  console.log(`  10 kt across: arrives crabbed ${Math.abs(crab).toFixed(0)}°, sliding ${(Math.abs(t.driftMs) * MPH).toFixed(0)} mph sideways; 3 s later the nose is ${Math.abs(off(m.nose)).toFixed(1)}° off the runway and it has moved ${Math.abs(sideways).toFixed(1)} m sideways; ${report.title}${report.remarks.length ? ' (' + report.remarks.join('; ') + ')' : ''}`)
  assert.ok(Math.abs(noseAtTouch - crab) < 1, 'the nose is still into wind as the wheels touch')
  assert.ok(Math.abs(Math.abs(t.driftMs) - 10 * KT) < 0.6, 'the sideways slide is the crosswind')
  assert.ok(Math.abs(off(m.nose)) < 2 && Math.abs(off(m.heading)) < 2, 'then it runs straight')
  assert.ok(Math.abs(sideways) < 1.5)
  assert.ok(report.remarks.some((r) => /sliding|drifting/.test(r)))
})

test('too much drift at touchdown rolls it over', () => {
  assert.equal(land(15).m.crashed, null)
  assert.match(land(26).m.crashed ?? '', /Rolled over/)
})

test('a wingtip on the ground at a taxi does not end the run; at take-off speed it does', () => {
  // 5 kt across, and the bar left hard over to one side as it easily is in a headset
  const drive = (throttle: number) => {
    const world = fromLeft(5)
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, world)
    let fastest = 0
    for (let t = 0; t < 40 && !m.crashed; t += DT) {
      m.step(DT, { pitch: 0, roll: 1, throttle, brake: 0, steer: Math.max(-1, Math.min(1, -off(m.heading) * 0.4)) }, world)
      fastest = Math.max(fastest, m.v * MPH)
    }
    return { m, fastest }
  }
  const taxi = drive(0.25)
  const fast = drive(0.6)
  console.log(`  bar hard over: at a ${taxi.fastest.toFixed(0)} mph taxi the tip rests on the ground (${(Math.abs(taxi.m.bank) * DEG).toFixed(0)}°); opened up, at ${fast.fastest.toFixed(0)} mph: ${fast.m.crashed}`)
  assert.equal(taxi.m.crashed, null)
  assert.ok(taxi.fastest > 20 && taxi.fastest < 34, 'a brisk taxi')
  assert.ok(Math.abs(taxi.m.bank) * DEG > 13, 'the tip is down, or as good as')
  assert.match(fast.m.crashed ?? '', /held over/)
})

/** The roll-out after a landing: on the wheels at `mph`, throttle closed, the wind from the left; `hold` is the roll held and `brake` the brake. */
function rollOut(kt: number, mph: number, hold: number, brake: number) {
  const world = fromLeft(kt)
  const m = new FlightModel(QUIK_R)
  m.reset(0, 0, 0, world)
  m.v = mph / MPH
  let tilt = 0
  let t = 0
  for (; t < 25 && !m.crashed && m.v > 2; t += DT) {
    m.step(DT, { pitch: 0.2, roll: hold, throttle: 0, brake, steer: Math.max(-1, Math.min(1, -off(m.heading) * 0.4)) }, world)
    tilt = Math.max(tilt, Math.abs(m.bank) * DEG)
  }
  return { m, tilt, t }
}

test('on the landing roll a light crosswind does no more to the wing than it does on take-off', () => {
  // The wind's lift was fitted to the take-off roll and grew with the square of the speed, so
  // arriving at 60 mph with the bar left alone, 5 kt across had the tip down in 2.6 s.
  const light = rollOut(5, 61, 0, 0)
  const more = rollOut(8, 55, 0, 0)
  const strongLeft = rollOut(10, 50, 0, 0)
  const strongBraked = rollOut(10, 50, 0, 1)
  const limitHeld = rollOut(15, 50, -0.5, 0)
  console.log(
    `  bar left alone, no brake: 5 kt across from 61 mph tilts the wing ${light.tilt.toFixed(0)}°, 8 kt from 55 mph ${more.tilt.toFixed(0)}°; 10 kt from 50 mph: ${strongLeft.m.crashed ? `tip down after ${strongLeft.t.toFixed(1)} s` : `${strongLeft.tilt.toFixed(0)}°`}, or ${strongBraked.tilt.toFixed(0)}° if braked; 15 kt held down with half the bar ${limitHeld.tilt.toFixed(0)}°`,
  )
  assert.equal(light.m.crashed, null)
  assert.ok(light.tilt > 3 && light.tilt < 10)
  assert.equal(more.m.crashed, null)
  assert.match(strongLeft.m.crashed ?? '', /wind got under the wing/, 'ten knots across still wants holding down')
  assert.equal(strongBraked.m.crashed, null)
  assert.equal(limitHeld.m.crashed, null)
  assert.ok(limitHeld.tilt < 12)
})
