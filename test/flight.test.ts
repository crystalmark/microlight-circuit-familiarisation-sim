// Sanity checks on the flight model's numbers. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUIK_R, quikR } from '../src/sim/aircraft.ts'
import { FlightModel, type Controls, type World } from '../src/sim/flightModel.ts'
import { ground, type SurfaceKind } from '../src/sim/surface.ts'
import { BOUNCE_M } from '../src/sim/landing.ts'

const MPH = 2.23694
const FPM = 196.85
const FT = 3.28084
const DT = 1 / 120
const flat: World = { groundHeight: () => 0, wind: { e: 0, n: 0 } }
/** The rpm for level flight, hands-off, one up. */
const CRUISE = QUIK_R.cruiseRpm

function fly(model: FlightModel, seconds: number, c: Partial<Controls>, world = flat) {
  const controls: Controls = { pitch: 0, roll: 0, throttle: 0, steer: 0, brake: 0, ...c }
  for (let t = 0; t < seconds; t += DT) model.step(DT, controls, world)
}

/** In the air, hands-off, at a given height and rpm, with things settled. */
function cruising(heightFt: number, rpm: number, spec = QUIK_R): FlightModel {
  const m = new FlightModel(spec)
  m.reset(0, 0, 0, flat)
  m.onGround = false
  m.u = heightFt / FT
  m.v = spec.trimMs
  m.rpm = rpm
  fly(m, 60, { throttle: m.throttleFor(rpm) })
  return m
}

test('sits still with the engine idling', () => {
  const m = new FlightModel(QUIK_R)
  m.reset(0, 0, 0, flat)
  fly(m, 10, {})
  assert.equal(m.v, 0)
  assert.equal(Math.round(m.rpm), 1800)
})

test('the throttle sets rpm: idle 1,800, full 5,800', () => {
  const m = new FlightModel(QUIK_R)
  m.reset(0, 0, 0, flat)
  fly(m, 6, { throttle: 1, brake: 1 })
  assert.ok(Math.abs(m.rpm - 5800) < 5)
  fly(m, 6, { throttle: m.throttleFor(3300), brake: 1 })
  assert.ok(Math.abs(m.rpm - 3300) < 5)
})

test('one up at 3,300 rpm it sits level, hands-off, at 75 mph', () => {
  const m = cruising(1500, CRUISE)
  const before = m.u
  fly(m, 120, { throttle: m.throttleFor(CRUISE) })
  const drift = ((m.u - before) * FT) / 2 // ft per minute over two minutes
  console.log(`  ${(m.ias * MPH).toFixed(1)} mph, ${drift.toFixed(0)} ft/min, ${m.rpm.toFixed(0)} rpm at ${(m.u * FT).toFixed(0)} ft`)
  assert.ok(Math.abs(m.ias * MPH - 75) < 1)
  assert.ok(Math.abs(drift) < 15)
})

test('a little more or less rpm gives a gentle climb or descent at the same speed', () => {
  const up = cruising(1500, 3800)
  const down = cruising(1500, 2900)
  console.log(`  3,800 rpm ${(up.climb * FPM).toFixed(0)} ft/min, 2,900 rpm ${(down.climb * FPM).toFixed(0)} ft/min`)
  assert.ok(up.climb * FPM > 100 && up.climb * FPM < 700)
  assert.ok(down.climb * FPM < -100 && down.climb * FPM > -600)
  assert.ok(Math.abs(up.ias * MPH - 75) < 2 && Math.abs(down.ias * MPH - 75) < 2)
})

test('hands-off it settles after a nudge instead of porpoising', () => {
  const m = cruising(1500, CRUISE)
  const throttle = m.throttleFor(CRUISE)
  fly(m, 2, { throttle, pitch: -0.2 }) // ease the bar out for two seconds, then let go
  let early = 0
  let late = 0
  for (let t = 0; t < 32; t += DT) {
    fly(m, DT, { throttle })
    const rate = Math.abs(m.climb * FPM)
    if (t < 6) early = Math.max(early, rate)
    if (t > 24) late = Math.max(late, rate)
  }
  console.log(`  swings up to ${early.toFixed(0)} ft/min at first, under ${late.toFixed(0)} ft/min after 24 s`)
  assert.ok(early > 300, 'the nudge should upset it')
  assert.ok(late < 40)
  assert.ok(Math.abs(m.ias * MPH - 75) < 1)
})

test('two up, the same trim flies faster and needs more rpm', () => {
  const m = cruising(1500, CRUISE, quikR(2))
  console.log(`  two up at 3,300 rpm: ${(m.ias * MPH).toFixed(0)} mph, ${(m.climb * FPM).toFixed(0)} ft/min`)
  assert.ok(m.ias * MPH > 80)
  assert.ok(m.climb < 0)
})

// The next four are measured from the owner's flying at Oxenhope: his SkyDemon track of
// 21 November 2026, and his own timing of take-offs from video.
//
// His take-off for a bumpy field: bar fully forward from the start so it unsticks at
// minimum speed, then bar eased back to pick up speed low down before climbing away.
// One up on the track: 33 mph over the ground 5 s after first moving, into a 6 kt
// headwind, and about 58 mph at 9 s, still within a few feet of the ground.
// With a passenger he is off in about 6 s.

// The ground along the first 160 m of runway 11, from the LIDAR, every 20 m.
// It drops nearly 3% over the first 20 m, which helps the start of the roll.
const RUNWAY_11 = [326.8, 326.2, 326.0, 326.2, 325.9, 326.0, 326.1, 326.3, 326.6]
function runway11(headwindKt: number): World {
  return {
    groundHeight: (_e, n) => {
      const x = Math.min(Math.max(n / 20, 0), RUNWAY_11.length - 1.001)
      const i = Math.floor(x)
      return RUNWAY_11[i] + (RUNWAY_11[i + 1] - RUNWAY_11[i]) * (x - i)
    },
    wind: { e: 0, n: -headwindKt / 1.94384 },
  }
}

/** Open the throttle with the bar fully forward; time and distance from first movement to leaving the ground. */
function unstick(m: FlightModel, world: World) {
  m.reset(0, 0, 0, world)
  let t = 0
  let movedAt = -1
  let movedFrom = 0
  while (m.onGround && t < 40) {
    fly(m, DT, { throttle: Math.min(1, t), pitch: -1 }, world)
    t += DT
    if (movedAt < 0 && m.v > 0.5) {
      movedAt = t
      movedFrom = m.n
    }
  }
  return { seconds: t - movedAt, run: m.n - movedFrom, clock: t }
}

test('take-off one up, bar fully forward: off in 4 to 5 s, then nearly 60 mph low down by 10 s', () => {
  const world = runway11(6)
  const wind = 6 / 1.94384
  const m = new FlightModel(QUIK_R)
  const off = unstick(m, world)
  const overGround = () => (m.v * Math.cos(m.gamma) - wind) * MPH
  const speedOff = overGround()
  // airborne: ease the bar back and hold it just clear of the ground while the speed builds
  const start = m.u
  let highest = 0
  for (let t = off.seconds; t < 9; t += DT) {
    // the bar position that just carries the weight at this speed, nudged to sit about a metre up
    const up = m.u - world.groundHeight(m.e, m.n)
    fly(m, DT, { throttle: 1, pitch: m.barFor(m.ias) + 0.15 * m.climb + 0.1 * (up - 1) }, world)
    highest = Math.max(highest, m.u - start)
  }
  console.log(
    `  off ${off.seconds.toFixed(1)} s and ${off.run.toFixed(0)} m after first moving, at ${speedOff.toFixed(0)} mph over the ground; ` +
      `at 9 s: ${overGround().toFixed(0)} mph, ${(highest * FT).toFixed(0)} ft above the start`,
  )
  assert.equal(m.crashed, null)
  assert.ok(off.seconds > 3.5 && off.seconds < 5.5, `time to unstick ${off.seconds}`)
  assert.ok(off.run > 15 && off.run < 45, `ground roll ${off.run}`)
  assert.ok(speedOff > 28 && speedOff < 38, `unstick speed ${speedOff}`)
  assert.ok(overGround() > 52 && overGround() < 66, `speed at 9 s ${overGround()}`)
  assert.ok(highest * FT < 30, 'stays low while accelerating')
})

test('take-off two up, bar fully forward: off in about 6 s', () => {
  const calm = unstick(new FlightModel(quikR(2)), runway11(0))
  const breeze = unstick(new FlightModel(quikR(2)), runway11(6))
  console.log(`  at maximum weight: ${calm.seconds.toFixed(1)} s and ${calm.run.toFixed(0)} m in a calm, ${breeze.seconds.toFixed(1)} s and ${breeze.run.toFixed(0)} m into 6 kt`)
  // "About 6 s even with a passenger", from the owner's videos, with no wind given. (The
  // floor was 5.5 s into 6 kt. Setting the solo weight to the owner's own 347 kg meant more
  // thrust to match his track, which takes 0.3 s off this.)
  assert.ok(breeze.seconds > 5 && breeze.seconds < 7 && calm.seconds > 5.5 && calm.seconds < 8)
})

test('at 5,400 rpm, the most for longer than a take-off, it still climbs well', () => {
  assert.equal(QUIK_R.maxRpm, 5800)
  assert.equal(QUIK_R.maxContinuousRpm, 5400)
  const m = cruising(1500, 5400)
  const full = cruising(1500, 5800)
  console.log(`  hands-off: ${(m.climb * FPM).toFixed(0)} ft/min at 5,400 rpm, ${(full.climb * FPM).toFixed(0)} ft/min at 5,800`)
  assert.ok(m.climb * FPM > 600 && m.climb < full.climb)
})

test('full throttle at 64 mph climbs at 1,100 to 1,250 ft/min, as on the real flight', () => {
  const m = cruising(1300, 5800)
  fly(m, 40, { throttle: 1, pitch: m.barFor(64 / MPH) })
  console.log(`  climb ${(m.climb * FPM).toFixed(0)} ft/min at ${(m.ias * MPH).toFixed(0)} mph`)
  assert.ok(Math.abs(m.ias * MPH - 64) < 2)
  assert.ok(m.climb * FPM > 1050 && m.climb * FPM < 1300)
})

test('throttle closed and hands-off it comes down a few mph under trim, at 600 to 650 ft/min', () => {
  const m = cruising(1800, CRUISE)
  let fastest = 0
  for (let t = 0; t < 60; t += DT) {
    fly(m, DT, { throttle: 0 })
    fastest = Math.max(fastest, m.ias * MPH)
  }
  console.log(`  sink ${(-m.climb * FPM).toFixed(0)} ft/min at ${(m.ias * MPH).toFixed(0)} mph, never faster than ${fastest.toFixed(0)} mph on the way`)
  assert.ok(m.ias * MPH > 70 && m.ias * MPH < 74)
  assert.ok(fastest < 76, 'closing the throttle does not speed it up')
  assert.ok(-m.climb * FPM > 570 && -m.climb * FPM < 660)
})

test('throttle closed, pulling the bar back adds only a few mph: it will not go fast without the engine', () => {
  const speeds = [0.1, 0.25, 0.5, 1].map((bar) => {
    const m = cruising(2500, CRUISE)
    let fastest = 0
    for (let t = 0; t < 60; t += DT) {
      fly(m, DT, { throttle: 0, pitch: bar })
      fastest = Math.max(fastest, m.ias * MPH)
    }
    return { settled: m.ias * MPH, fastest, sink: -m.climb * FPM }
  })
  console.log(`  bar 2, 5 and 10 cm back, and on the chest: ${speeds.map((s) => `${s.settled.toFixed(0)} mph (${s.sink.toFixed(0)} ft/min)`).join(', ')}`)
  assert.ok(speeds[0].fastest < 75, 'hands resting a little behind neutral make no real difference')
  assert.ok(speeds[1].fastest < 77)
  assert.ok(speeds[2].fastest < 80, 'a normal pull stays under 80 mph')
  assert.ok(speeds[3].settled > 82 && speeds[3].fastest < 90, 'bar on the chest is about 85 mph, nowhere near 105')
  // but it comes down steeply like that: the wing is draggy pulled in
  assert.ok(speeds[3].sink > 1100 && speeds[3].sink < 1450)
  assert.ok(speeds[1].sink < 700, 'while a small pull changes little')
})

test('East Fortune runway 11: from 200 ft at the final turn, throttle closed and bar right in, it is down well inside the runway', () => {
  // the final turn is finished about 180 m short of a 360 m runway; the rule is not below 200 ft until then
  const down = [0, 4].map((headwind) => {
    const m = cruising(1000, CRUISE)
    fly(m, 30, { throttle: 0, pitch: m.barFor(62 / MPH, 0) }) // on base at 62 mph, throttle closed
    const world: World = { groundHeight: () => 0, wind: { e: 0, n: -headwind } }
    m.u = 200 / FT
    const from = m.n
    let fastest = 0
    while (m.u > 15 / FT) {
      fly(m, DT, { throttle: 0, pitch: 1 }, world)
      fastest = Math.max(fastest, m.ias * MPH)
    }
    return { run: m.n - from, fastest }
  })
  console.log(`  200 ft down to 15 ft in ${down[0].run.toFixed(0)} m in a calm (reaching ${down[0].fastest.toFixed(0)} mph), ${down[1].run.toFixed(0)} m into 8 kt`)
  assert.ok(down[0].run < 180 + 240, 'in a calm, down to the flare by two-thirds of the way along the runway')
  assert.ok(down[1].run < down[0].run)
})

test('throttle closed, slowing down makes it come down more gently', () => {
  const m = cruising(1800, CRUISE)
  fly(m, 40, { throttle: 0, pitch: m.barFor(60 / MPH, 0) })
  console.log(`  sink ${(-m.climb * FPM).toFixed(0)} ft/min at ${(m.ias * MPH).toFixed(0)} mph`)
  assert.ok(Math.abs(m.ias * MPH - 60) < 2)
  assert.ok(-m.climb * FPM > 400 && -m.climb * FPM < 600)
})

test('full throttle: letting go of a pushed-out bar does not dive', () => {
  const m = cruising(1300, 5800)
  for (let t = 0; t < 15; t += DT) fly(m, DT, { throttle: 1, pitch: m.barFor(52 / MPH) }) // climbing slowly, bar pushed out
  const slow = m.ias * MPH
  const deg = (r: number) => (r * 180) / Math.PI
  const noseBefore = deg(m.pitch)
  let leastClimb = Infinity
  let lowestNose = Infinity
  for (let t = 0; t < 25; t += DT) {
    fly(m, DT, { throttle: 1 })
    leastClimb = Math.min(leastClimb, m.climb * FPM)
    lowestNose = Math.min(lowestNose, deg(m.pitch))
  }
  console.log(
    `  from ${slow.toFixed(0)} mph, nose ${noseBefore.toFixed(0)}° up: never climbs slower than ${leastClimb.toFixed(0)} ft/min, ` +
      `nose never below ${lowestNose.toFixed(0)}°; settles at ${(m.ias * MPH).toFixed(0)} mph, ${(m.climb * FPM).toFixed(0)} ft/min, nose ${deg(m.pitch).toFixed(0)}° up`,
  )
  assert.ok(Math.abs(slow - 52) < 3)
  assert.ok(leastClimb > 200, 'keeps climbing throughout')
  assert.ok(lowestNose > deg(m.pitch) - 3, 'the nose eases down to its settled attitude without dipping below it')
  assert.ok(Math.abs(m.ias * MPH - 75) < 3)
})

test('full throttle: bar pulled right back runs to about 95 mph and still does not descend', () => {
  const m = cruising(1500, 5800)
  fly(m, 60, { throttle: 1, pitch: 1 })
  console.log(`  ${(m.ias * MPH).toFixed(0)} mph, ${(m.climb * FPM).toFixed(0)} ft/min`)
  assert.ok(m.ias * MPH > 92 && m.ias * MPH < 99)
  // on full throttle it is hard to make it descend, even like this
  assert.ok(m.climb * FPM > -100 && m.climb * FPM < 500)
})

test('at cruise rpm, bar right back is fast and descending', () => {
  const m = cruising(2500, CRUISE)
  fly(m, 40, { throttle: m.throttleFor(CRUISE), pitch: 1 })
  console.log(`  3,300 rpm, bar right back: ${(m.ias * MPH).toFixed(0)} mph, ${(m.climb * FPM).toFixed(0)} ft/min`)
  // faster than with the throttle closed, but it takes a lot more rpm than this to pass 100
  assert.ok(m.ias * MPH > 86 && m.ias * MPH < 95)
  assert.ok(m.climb * FPM < -600)
})

test('glides at about 10:1 with the throttle closed and the bar eased out', () => {
  const m = cruising(3000, CRUISE)
  fly(m, 40, { throttle: 0, pitch: -0.35 }) // bar eased out to about best-glide speed
  const ratio = (m.v * Math.cos(m.gamma)) / -m.climb
  console.log(`  glide ${ratio.toFixed(1)}:1 at ${(m.ias * MPH).toFixed(0)} mph, sink ${(-m.climb * FPM).toFixed(0)} ft/min`)
  assert.ok(ratio > 9 && ratio < 11.5)
})

test('mushes near the stall with the bar eased fully out, and recovers when it is released', () => {
  const m = cruising(3000, CRUISE)
  fly(m, 20, { throttle: 0 })
  for (let t = 0; t < 8; t += DT) fly(m, DT, { pitch: -t / 8 })
  let slowest = Infinity
  let fastest = 0
  let stalled = false
  for (let t = 0; t < 30; t += DT) {
    fly(m, DT, { pitch: -1 })
    stalled ||= m.stalled
    if (t < 10) continue // still slowing down and settling
    slowest = Math.min(slowest, m.ias * MPH)
    fastest = Math.max(fastest, m.ias * MPH)
  }
  console.log(`  ${slowest.toFixed(0)} to ${fastest.toFixed(0)} mph, sinking ${(-m.climb * FPM).toFixed(0)} ft/min`)
  assert.ok(stalled)
  // Bar fully out, it slows to below 38 mph, the stall speed at maximum weight. One up
  // the stall is about 34 mph, and it nods a few mph either side.
  assert.ok(slowest > 25 && fastest < 40)
  assert.ok(m.ias * MPH < 38)
  fly(m, 15, { throttle: 1 })
  assert.equal(m.stalled, false)
})

test('turns the right way at a believable rate', () => {
  const m = cruising(1500, CRUISE)
  const throttle = m.throttleFor(CRUISE)
  const before = m.heading
  fly(m, 1.5, { throttle, roll: 1 })
  assert.ok(m.bank > 0.3, 'bar left should bank right')
  fly(m, 10, { throttle })
  const turned = ((m.heading - before + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
  console.log(`  bank ${((m.bank * 180) / Math.PI).toFixed(0)}°, turned ${((turned * 180) / Math.PI).toFixed(0)}° right in 11.5 s`)
  assert.ok(turned > 0.5)
})

test('lands and stops; a hard arrival is a crash', () => {
  const m = cruising(200, CRUISE)
  // gentle: come down on reduced power, then round out by easing the bar forward near the ground
  for (let t = 0; t < 300 && !m.onGround && !m.crashed; t += DT) {
    fly(m, DT, { throttle: m.throttleFor(m.u > 2 ? 2400 : 2200), pitch: m.u > 3 ? -0.3 : -0.75 })
  }
  assert.equal(m.crashed, null)
  assert.equal(m.onGround, true)
  fly(m, 40, { brake: 1 })
  assert.equal(m.v, 0)

  const hard = cruising(300, CRUISE)
  fly(hard, 60, { throttle: 0, pitch: 0.8 })
  assert.match(hard.crashed ?? '', /^Heavy landing/)
})

// A runway that rises to the north at the given gradient (0.04 = 4%).
const sloped = (gradient: number): World => ({ groundHeight: (_e, n) => 300 + n * gradient, wind: { e: 0, n: 0 } })

function groundRoll(world: World, headingDeg: number): number {
  const m = new FlightModel(QUIK_R)
  m.reset(0, 0, headingDeg, world)
  let t = 0
  while (m.onGround && t < 90) {
    fly(m, DT, { throttle: 1, pitch: m.v > 18 ? -0.6 : 0 }, world)
    t += DT
  }
  assert.equal(m.onGround, false, 'should get airborne')
  return Math.hypot(m.e, m.n)
}

test('the brake stops it from 70 mph in about 5 seconds', () => {
  const stop = (brake: number) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, flat)
    m.v = 70 / MPH
    let t = 0
    while (m.v > 0.1 && t < 120) {
      fly(m, DT, { brake })
      t += DT
    }
    assert.ok(m.onGround)
    return { t, run: m.n }
  }
  const braked = stop(1)
  const rolling = stop(0)
  console.log(`  brake on: ${braked.t.toFixed(1)} s and ${braked.run.toFixed(0)} m; left to roll: ${rolling.t.toFixed(0)} s and ${rolling.run.toFixed(0)} m`)
  assert.ok(braked.t > 4.5 && braked.t < 5.5)
  assert.ok(rolling.t > 3 * braked.t)
})

test('the surface matters: grass lengthens the take-off a little, wet grass lengthens the stop a lot', () => {
  const on = (kind: SurfaceKind, wet: boolean): World => ({ ...flat, surface: () => ground(kind, wet) })
  const takeOff = (world: World) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, world)
    while (m.onGround && m.n < 500) fly(m, DT, { throttle: 1, pitch: -1 }, world)
    return m.n
  }
  const stop = (world: World) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, world)
    m.v = 50 / MPH // a landing roll, braking all the way
    while (m.v > 0.1 && m.n < 2000) fly(m, DT, { brake: 1 }, world)
    return m.n
  }
  const rows: [string, number, number][] = []
  for (const wet of [false, true]) {
    for (const kind of ['hard', 'short-grass', 'long-grass'] as SurfaceKind[]) {
      rows.push([`${wet ? 'wet' : 'dry'} ${kind}`, takeOff(on(kind, wet)), stop(on(kind, wet))])
    }
  }
  for (const [name, off, stopped] of rows) console.log(`  ${name.padEnd(16)} take-off roll ${off.toFixed(0)} m, stop from 50 mph ${stopped.toFixed(0)} m`)
  const [hard, short, long, , wetShort, wetLong] = rows
  assert.ok(hard[1] < short[1] && short[1] < long[1], 'longer grass, longer take-off roll')
  assert.ok(hard[2] < short[2], 'a hard runway stops shortest')
  assert.ok(long[2] < short[2], 'long grass drags more than short, so it stops a little sooner')
  assert.ok(wetShort[2] > short[2] * 1.5 && wetLong[2] > long[2] * 1.5, 'wet grass takes much longer to stop on')
  // firm sand, as on a beach at low tide: a little more roll than a hard runway, and it stops between hard and wet grass
  const sand: [number, number] = [takeOff(on('sand', false)), stop(on('sand', false))]
  console.log(`  ${'firm sand'.padEnd(16)} take-off roll ${sand[0].toFixed(0)} m, stop from 50 mph ${sand[1].toFixed(0)} m`)
  assert.ok(sand[0] > hard[1] && sand[1] > hard[2] && sand[1] < wetShort[2])
  // with no surface given, it is long dry grass, as before
  assert.ok(Math.abs(stop(flat) - long[2]) < 0.01)
})
test('throttle closed, easing the bar out slows the descent at first, then it carries on down more slowly', () => {
  const m = cruising(2000, CRUISE)
  fly(m, 60, { throttle: 0 })
  const before = m.climb * FPM
  const speedBefore = m.ias * MPH
  let best = -Infinity
  let under65: number | null = null
  for (let t = 0; t < 30; t += DT) {
    fly(m, DT, { pitch: -0.3 * Math.min(1, t / 0.5) }) // a third of the way out, over half a second
    best = Math.max(best, m.climb * FPM)
    if (under65 === null && m.ias * MPH < 65) under65 = t
  }
  console.log(`  from ${before.toFixed(0)} ft/min at ${speedBefore.toFixed(0)} mph: eases to ${best.toFixed(0)} ft/min at best, under 65 mph after ${under65?.toFixed(1)} s, then ${(m.climb * FPM).toFixed(0)} ft/min at ${(m.ias * MPH).toFixed(0)} mph`)
  assert.ok(best > before + 300, 'the descent slows at first')
  assert.ok(best < 150, 'but it does not turn into a climb')
  assert.ok(under65 !== null && under65 < 10, 'the speed comes off within a few seconds')
  assert.ok(m.climb * FPM < -400 && m.ias * MPH < 65, 'and it carries on down, slower')
})

test('equal movements of the bar give equal changes of speed', () => {
  const speeds = [0, -0.25, -0.5, -0.75].map((bar) => {
    const at = cruising(2000, CRUISE)
    fly(at, 60, { throttle: 0, pitch: bar })
    return at.ias * MPH
  })
  console.log(`  bar at neutral, a quarter, half and three-quarters out: ${speeds.map((v) => v.toFixed(0)).join(', ')} mph`)
  const steps = speeds.slice(1).map((v, i) => speeds[i] - v)
  for (const step of steps) assert.ok(Math.abs(step - steps[0]) < 1.5)
  assert.ok(speeds[1] < 65, 'a quarter out is slow enough for final')
})
test('a sloping runway: longer take-off uphill, shorter downhill', () => {
  const level = groundRoll(sloped(0), 0)
  const up = groundRoll(sloped(0.04), 0)
  const down = groundRoll(sloped(0.04), 180)
  console.log(`  ground roll: level ${level.toFixed(0)} m, 4% uphill ${up.toFixed(0)} m, 4% downhill ${down.toFixed(0)} m`)
  assert.ok(up > level * 1.06 && down < level * 0.96)
})

test('a sloping runway: rolls away on a steep slope without the brake, and stops shorter landing uphill', () => {
  const hill = sloped(0.06)
  const steep = sloped(0.1) // steeper than grass alone will hold
  const parked = new FlightModel(QUIK_R)
  parked.reset(0, 0, 180, steep) // pointing downhill
  fly(parked, 5, { brake: 1 }, steep)
  assert.equal(parked.v, 0, 'brake holds it')
  fly(parked, 5, {}, steep)
  assert.ok(parked.v > 0.5, 'rolls away downhill with the brake off')

  const rollout = (headingDeg: number) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, headingDeg, hill)
    m.v = 22 // just touched down at about 50 mph
    let t = 0
    while (m.v > 0 && t < 120) {
      fly(m, DT, { brake: 0.5, pitch: 1 }, hill)
      t += DT
    }
    return Math.hypot(m.e, m.n)
  }
  const up = rollout(0)
  const down = rollout(180)
  console.log(`  landing roll on 6%: uphill ${up.toFixed(0)} m, downhill ${down.toFixed(0)} m`)
  assert.ok(up < down * 0.8)
})

test('landing on rising ground is judged against the ground, not the horizon', () => {
  // flying level into a 6% upslope at 60 mph meets the ground at about 1.6 m/s: firm but fine
  const hill = sloped(0.06)
  const m = new FlightModel(QUIK_R)
  m.reset(0, -400, 0, hill)
  m.onGround = false
  m.u = hill.groundHeight(0, -400) + 6
  m.v = 27
  m.rpm = 2850
  for (let t = 0; t < 30 && !m.onGround && !m.crashed; t += DT) {
    fly(m, DT, { throttle: m.throttleFor(2850), pitch: -0.35 }, hill)
  }
  assert.equal(m.crashed, null)
  assert.equal(m.onGround, true)
})

test('landing into wind: once the wheels are down it stays down, slows and stops', () => {
  // Into a wind the model used to keep its airspeed as ground speed at touchdown, which was
  // enough to fly again, and each touch added the wind once more: it skipped along at 80 mph
  // for ever with the brake doing nothing. Seen landing on Pilling Sands into 5 kt.
  for (const [windKt, tail] of [[5, false], [15, false], [8, true]] as const) {
    const wind = (windKt * 0.514444) * (tail ? -1 : 1)
    const world: World = { groundHeight: () => 0, wind: { e: 0, n: -wind }, surface: () => ground('sand', false) }
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, world)
    m.onGround = false
    m.u = 4 / FT
    m.v = 70 / MPH
    m.gamma = -0.03
    let down = -1
    let again = 0
    let fastest = 0
    let t = 0
    for (; t < 30 && !(down >= 0 && m.v < 0.1); t += DT) {
      fly(m, DT, { brake: down >= 0 ? 1 : 0 }, world)
      assert.equal(m.crashed, null)
      if (m.onGround && down < 0) down = t
      if (down >= 0) {
        if (!m.onGround) again += DT
        fastest = Math.max(fastest, m.v * MPH)
      }
    }
    console.log(`  ${windKt} kt ${tail ? 'tailwind' : 'headwind'}: down at ${(70 - (tail ? -1 : 1) * windKt * 1.15).toFixed(0)} mph over the ground, stopped ${(t - down).toFixed(1)} s later`)
    assert.ok(down >= 0 && again === 0, 'it does not fly again')
    assert.ok(Math.abs(fastest - (70 - (tail ? -1 : 1) * windKt * 1.15078)) < 2.5, 'ground speed at touchdown is airspeed less the headwind')
    assert.ok(t - down < 8, 'and the brake stops it')
    // stopped, the airspeed indicator reads the wind on the nose
    assert.ok(Math.abs(m.ias * MPH - Math.max(0, wind * MPH)) < 1)
  }
})

// The landing the owner flies: throttle closed, round out, then the bar goes slowly forward as the
// speed comes off, so the wheels touch as slowly as it will fly with the bar on the front strut.

/** Settled in the glide at `mph` with the throttle closed, then put at a height above flat ground. */
function gliding(mph: number, heightFt: number, spec = QUIK_R): FlightModel {
  const m = new FlightModel(spec)
  m.reset(0, 0, 0, flat)
  m.onGround = false
  m.u = 900
  m.v = mph / MPH
  m.gamma = -0.08
  fly(m, 12, { pitch: m.barFor(mph / MPH, 0) })
  m.u = heightFt / FT
  m.n = 0
  return m
}

test('the hold-off: a practised pilot floats it for a few seconds and touches at under 40 mph with the bar on the strut', () => {
  const m = gliding(58, 40)
  // He sees things a quarter of a second late, never brings the bar back, and moves it no
  // faster than 60% of its travel a second. Above a foot and a half he accepts some sink,
  // less the lower he is; at that height he accepts none.
  const hold = 1.5 / FT
  const seen: [number, number, number][] = []
  let bar = m.barFor(58 / MPH, 0)
  let began = -1
  let onStrut = -1
  let highest = 0
  let lowest = Infinity
  let t = 0
  for (; t < 60 && !m.onGround && !m.crashed; t += DT) {
    seen.push([m.u, m.climb, m.ias])
    const [h, climb, ias] = seen[Math.max(0, seen.length - 1 - Math.round(0.25 / DT))]
    const want = -Math.max(0, 0.6 * (h - hold))
    if (climb < want) {
      if (began < 0) began = t
      const aim = m.barFor(ias, 0) - 0.5 * (want - climb) - 0.3 * Math.max(0, hold - h)
      if (aim < bar) bar = Math.max(-1, aim, bar - 0.6 * DT)
    }
    if (bar <= -1 && onStrut < 0) onStrut = t
    fly(m, DT, { pitch: bar })
    if (began >= 0) {
      lowest = Math.min(lowest, m.u)
      highest = Math.max(highest, m.u - lowest)
    }
  }
  const down = m.touchdown!
  console.log(
    `  ${(t - began).toFixed(1)} s and ${m.n.toFixed(0)} m from 40 ft; bar on the strut ${onStrut < 0 ? 'never' : (t - onStrut).toFixed(1) + ' s before the wheels'}; ` +
      `down at ${(down.airMs * MPH).toFixed(0)} mph, ${(down.sinkMs * FPM).toFixed(0)} ft/min; went back up ${(highest * FT).toFixed(1)} ft at most`,
  )
  assert.equal(m.crashed, null)
  assert.ok(onStrut >= 0, 'the bar gets to the front strut')
  assert.ok(down.airMs * MPH < 40 && down.airMs * MPH > 32, 'touches about as slowly as it will fly')
  assert.ok(down.sinkMs * FPM < 150, 'and gently')
  assert.ok(highest * FT < 1, 'without ballooning')
  assert.ok(t - began > 2.5 && t - began < 6, 'after a float of a few seconds, not ten')
})

test('the hold-off: a steady push with no correcting settles on if it is slow, and balloons only a little if it is hurried', () => {
  // levelled off at 2 ft at 58 mph; the bar then goes to the strut at a steady rate
  const push = (seconds: number, spec = QUIK_R) => {
    const m = gliding(58, 2, spec)
    m.gamma = 0
    const from = m.barFor(58 / MPH, 0)
    let top = 0
    for (let t = 0; t < 60 && !m.onGround && !m.crashed; t += DT) {
      fly(m, DT, { pitch: Math.max(-1, from + (-1 - from) * (t / seconds)) })
      top = Math.max(top, m.u * FT)
    }
    return { top, mph: m.touchdown!.airMs * MPH, sink: m.touchdown!.sinkMs * FPM, crashed: m.crashed }
  }
  // first as the wing itself behaves, without the help near the ground
  const bare = { ...QUIK_R, flareAssist: 0 }
  const [hurried, brisk, slow] = [3, 4.5, 6].map((s) => push(s, bare))
  console.log(`  bar to the strut over 3, 4.5 and 6 s: up to ${[hurried, brisk, slow].map((p) => p.top.toFixed(0)).join(', ')} ft; down at ${[hurried, brisk, slow].map((p) => `${p.mph.toFixed(0)} mph ${p.sink.toFixed(0)} ft/min`).join(', ')}`)
  assert.ok(slow.top < 2.5 && slow.sink < 200 && slow.mph < 40, 'slowly: it settles on at minimum speed')
  assert.ok(brisk.top < 6 && brisk.crashed === null, 'a little quick: a small balloon and a firm arrival')
  // (before the bar pushed back, this went up to 27 ft, ran out of speed and broke the undercarriage)
  assert.ok(hurried.top < 10 && hurried.crashed === null, 'hurried: a balloon, but not to the height of a house')
  // and with the help with the hold-off, which is how it is flown: no balloon, and no worse than firm
  const [h, b, s] = [3, 4.5, 6].map((seconds) => push(seconds))
  console.log(`  with the help: up to ${[h, b, s].map((p) => p.top.toFixed(0)).join(', ')} ft; down at ${[h, b, s].map((p) => `${p.mph.toFixed(0)} mph ${p.sink.toFixed(0)} ft/min`).join(', ')}`)
  assert.ok(h.top < 2.5 && b.top < 2.5, 'it floats level and does not go back up')
  assert.ok(h.sink < 300 && b.sink < 300, 'and settles from where it was')
  assert.ok(Math.abs(s.sink - slow.sink) < 5 && Math.abs(s.mph - slow.mph) < 1, 'a push made at the right rate is not changed')
})

test('slow, with the throttle closed, it comes down quickly: the wing drags hard near the stall', () => {
  const sinks = [-0.5, -0.75].map((bar) => {
    const m = cruising(3000, CRUISE)
    fly(m, 60, { throttle: 0, pitch: bar })
    return { mph: m.ias * MPH, sink: -m.climb * FPM }
  })
  console.log(`  ${sinks.map((s) => `${s.sink.toFixed(0)} ft/min at ${s.mph.toFixed(0)} mph`).join(', ')}`)
  assert.ok(sinks[0].sink > 450 && sinks[0].sink < 600)
  assert.ok(sinks[1].sink > 600 && sinks[1].sink < 800, 'at 42 mph it is coming down faster than at 52, not slower')
})

test('wheels skimming after a fast touchdown is one landing; coming a few feet back up is a bounce', () => {
  // from the glide at 58 mph, at `at` ft the bar goes to `to` over `over` seconds and is held there
  const land = (at: number, to: number, over: number, spec = QUIK_R) => {
    const m = gliding(58, 40, spec)
    const from = m.barFor(58 / MPH, 0)
    let bar = from
    let began = -1
    let t = 0
    for (; t < 60 && !m.onGround && !m.crashed; t += DT) {
      if (began < 0 && m.u * FT < at) began = t
      if (began >= 0) bar = from + (to - from) * Math.min(1, (t - began) / over)
      fly(m, DT, { pitch: bar })
    }
    // the six seconds after the first touch: how often it touches again, and how high it gets
    const first = m.touchdown!.count
    let rose = 0
    let bounces = 0
    let top = 0
    let count = first
    for (t = 0; t < 6 && !m.crashed; t += DT) {
      fly(m, DT, { pitch: bar })
      if (!m.onGround) rose = Math.max(rose, m.u)
      if (m.touchdown!.count !== count) {
        count = m.touchdown!.count
        if (rose > BOUNCE_M) bounces++
        top = Math.max(top, rose)
        rose = 0
      }
    }
    return { touches: count - first + 1, bounces, top: Math.max(top, rose) * FT, crashed: m.crashed }
  }
  const fast = land(12, -0.5, 1.5)
  // the bar rammed out at 6 ft: without the help with the hold-off it goes back up; with it, it stays down
  const ballooned = land(6, -1, 1, { ...QUIK_R, flareAssist: 0 })
  const helped = land(6, -1, 1)
  console.log(`  bar half out, on at 57 mph: ${fast.touches} touches, never more than ${(fast.top * 12).toFixed(0)} in up, ${fast.bounces} bounces; bar rammed out at 6 ft: back up ${ballooned.top.toFixed(1)} ft, ${ballooned.bounces} bounce (with the help: ${helped.top.toFixed(1)} ft, ${helped.bounces})`)
  assert.ok(fast.touches > 1 && fast.top < 0.5, 'it skims')
  assert.equal(fast.bounces, 0)
  assert.equal(ballooned.bounces, 1)
  assert.equal(helped.bounces, 0)
})
