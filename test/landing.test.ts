// Checks on how landings are graded. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUIK_R } from '../src/sim/aircraft.ts'
import { FlightModel, type Touchdown, type World } from '../src/sim/flightModel.ts'
import { gradeLanding, rollOut, spotOn } from '../src/sim/landing.ts'

const MPH = 2.23694
const FPM = 196.85
const FT = 3.28084
const DT = 1 / 120
// a 400 m runway lying east-west, 15 m wide
const runway = { name: '09/27', widthM: 15, ends: [[0, 0], [400, 0]] as [[number, number], [number, number]] }
const down = (over: Partial<Touchdown>): Touchdown => ({ count: 1, e: 300, n: 0, heading: (270 * Math.PI) / 180, sinkMs: 0.5, airMs: 45 / MPH, groundMs: 40 / MPH, driftMs: 0, bankRad: 0, ...over })

test('the grade goes by how fast the wheels met the ground', () => {
  const grades = [80, 200, 300, 380, 480, 650].map((fpm) => gradeLanding(down({ sinkMs: fpm / FPM }), QUIK_R, spotOn(down({}), [runway])).grade)
  assert.deepEqual(grades, ['gentle', 'good', 'firm', 'heavy', 'damaging', 'crash'])
})

test('it says where on the runway, taken the way the aircraft was pointing', () => {
  // heading west, 100 m in from the east end and 3 m north of the middle: that is to the right
  const t = down({ e: 300, n: 3 })
  const spot = spotOn(t, [runway])!
  assert.equal(spot.number, '27')
  assert.ok(Math.abs(spot.alongM - 100) < 1e-6 && Math.abs(spot.rightM - 3) < 1e-6)
  const report = gradeLanding(t, QUIK_R, spot)
  assert.equal(report.title, 'Landing: gentle')
  assert.match(report.lines[0], /100 ft\/min down at 45 mph \(40 mph over the ground\)/)
  assert.match(report.lines[1], /100 m into runway 27, 3 m right of the middle, 300 m left/)
  assert.deepEqual(report.remarks, [])
  // in the field beside it
  assert.equal(spotOn(down({ n: 60 }), [runway]), null)
  assert.ok(gradeLanding(down({ n: 60 }), QUIK_R, null).remarks.includes('not on a runway'))
})

test('drift, bank, bouncing, speed and landing long are remarked on, and the first three mark it down', () => {
  const spot = spotOn(down({}), [runway])
  // a light crosswind's drift is only remarked on; from about 8 kt across it marks the landing down
  assert.equal(gradeLanding(down({ driftMs: 1.6 }), QUIK_R, spot).remarks.length, 0)
  assert.equal(gradeLanding(down({ driftMs: 3 }), QUIK_R, spot).grade, 'gentle')
  assert.match(gradeLanding(down({ driftMs: 3 }), QUIK_R, spot).remarks[0], /drifting right at 7 mph/)
  assert.equal(gradeLanding(down({ driftMs: 5 }), QUIK_R, spot).grade, 'firm')
  assert.match(gradeLanding(down({ driftMs: -8 }), QUIK_R, spot).remarks[0], /sliding left at 18 mph: a heavy side load/)
  assert.equal(gradeLanding(down({ bankRad: 0.3 }), QUIK_R, spot).grade, 'heavy')
  assert.equal(gradeLanding(down({}), QUIK_R, spot, 1).grade, 'firm')
  assert.equal(gradeLanding(down({}), QUIK_R, spot, 3).grade, 'heavy')
  assert.ok(gradeLanding(down({ airMs: 75 / MPH }), QUIK_R, spot).remarks.some((r) => r.startsWith('very fast')))
  assert.ok(gradeLanding(down({ e: 150 }), QUIK_R, spotOn(down({ e: 150 }), [runway])).remarks.some((r) => r.startsWith('long')))
  // a gentle arrival stays gentle whatever the speed: speed is a remark, not a mark
  assert.equal(gradeLanding(down({ airMs: 75 / MPH }), QUIK_R, spot).grade, 'gentle')
})

test('the model records the touchdown: a flared landing is gentle, an unflared one is not', () => {
  const flat: World = { groundHeight: () => 0, wind: { e: 0, n: 0 } }
  const land = (flare: boolean) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, flat)
    m.onGround = false
    m.u = 150 / FT
    m.v = 58 / MPH
    m.gamma = -0.09
    const approach = m.barFor(58 / MPH, 0)
    for (let t = 0; t < 60 && !m.onGround && !m.crashed; t += DT) {
      // rounding out from 15 ft: ease the bar out as it sinks, to arrive at well under 1 ft a second
      const want = -(0.15 + m.u * 0.45)
      const pitch = flare && m.u < 15 / FT ? Math.max(-1, Math.min(approach, approach + 0.7 * (m.climb - want))) : approach
      m.step(DT, { pitch, roll: 0, throttle: 0, steer: 0, brake: 0 }, flat)
    }
    return m
  }
  const flared = land(true)
  const plain = land(false)
  assert.ok(flared.touchdown && plain.touchdown)
  const a = gradeLanding(flared.touchdown!, QUIK_R, null)
  const b = gradeLanding(plain.touchdown!, QUIK_R, null)
  console.log(`  flared: ${a.grade}, ${a.lines[0]}; not flared: ${plain.crashed ?? b.grade}, ${b.lines[0]}`)
  assert.ok(['gentle', 'good'].includes(a.grade))
  assert.ok(['heavy', 'damaging', 'crash'].includes(b.grade))
  assert.ok(flared.touchdown!.sinkMs < plain.touchdown!.sinkMs * 0.6)
})

test('ground effect: close to the ground the wing is helped, and well clear of it is not', () => {
  const flat: World = { groundHeight: () => 0, wind: { e: 0, n: 0 } }
  const at = (ft: number) => {
    const m = new FlightModel(QUIK_R)
    m.reset(0, 0, 0, flat)
    m.onGround = false
    m.u = ft / FT
    m.v = 50 / MPH
    m.step(DT, { pitch: 0, roll: 0, throttle: 0, steer: 0, brake: 0 }, flat)
    return m.cushion
  }
  const [low, mid, high] = [1, 5, 60].map(at)
  console.log(`  help from the ground at 1, 5 and 60 ft: ${(low * 100).toFixed(0)}%, ${(mid * 100).toFixed(0)}%, ${(high * 100).toFixed(0)}% off the drag due to lift`)
  assert.ok(low > 0.1 && low < 0.2 && mid < low && mid > 0 && high === 0)
})

test('the height ticks: none above 30 ft, then faster and higher all the way down', async () => {
  const { tickFor } = await import('../src/heightCue.ts')
  assert.equal(tickFor(31), null)
  const at = [29, 20, 10, 5, 2, 0].map((ft) => tickFor(ft)!)
  console.log(`  at 29, 20, 10, 5, 2 and 0 ft: a tick every ${at.map((t) => t.every.toFixed(2)).join(', ')} s`)
  for (let i = 1; i < at.length; i++) {
    assert.ok(at[i].every <= at[i - 1].every && at[i].hz > at[i - 1].hz)
  }
  assert.ok(Math.abs(at[2].every - 1 / 3) < 0.01, 'three a second at 10 ft')
  assert.equal(at[5].every, 0.1)
})

test('runway edge markers: a pair at each end and every 20 m or so between, just outside the edges', async () => {
  // counted from the mesh they are built into: each marker is a box of five faces
  const THREE = await import('three')
  const { AirfieldObjects, MARKER_EVERY_M } = await import('../src/objects.ts')
  const objects = new AirfieldObjects(() => 0)
  objects.set({ runways: [{ name: '18/36', widthM: 12, ends: [[0, 450], [0, 0]] }] } as never)
  const mesh = objects.group.children[0] as InstanceType<typeof THREE.Mesh>
  const at = mesh.geometry.attributes.position
  const boxes = at.count / 20
  const gaps = Math.round(450 / MARKER_EVERY_M)
  assert.equal(boxes, (gaps + 1) * 2)
  let widest = 0
  let tallest = -Infinity
  for (let i = 0; i < at.count; i++) {
    widest = Math.max(widest, Math.abs(at.getX(i)))
    tallest = Math.max(tallest, at.getY(i))
  }
  console.log(`  ${boxes} markers on a 450 m runway, out to ${widest.toFixed(1)} m from the middle, ${tallest.toFixed(1)} m high`)
  assert.ok(widest > 6.2 && widest < 7, 'outside a 12 m runway, but only just')
  assert.ok(Math.abs(tallest - 0.3) < 0.01)
})

test('the drawn runway: a strip of small squares over a grass or hard runway, none over a beach', async () => {
  const { buildRunwaySurface } = await import('../src/runwaySurface.ts')
  let footings = 0
  const footingAt = () => footings++
  const grass = buildRunwaySurface({ name: '18/36', widthM: 12, ends: [[0, 0], [0, 450]], confirmed: true, surface: 'short-grass' }, () => 100, footingAt)!
  const at = grass.mesh.geometry.attributes.position
  assert.equal(grass.footing.length, at.count, 'every corner stands on a footing')
  let longest = 0
  let highest = -Infinity
  for (let i = 0; i < at.count; i++) {
    highest = Math.max(highest, at.getY(i))
    if (i > 0 && at.getX(i) === at.getX(i - 1)) longest = Math.max(longest, Math.abs(at.getZ(i) - at.getZ(i - 1)))
  }
  console.log(`  a 450 m by 12 m runway: ${at.count} corners, ${(highest - 100).toFixed(2)} m above the ground`)
  assert.ok(at.count > 300 && at.count < 1200)
  assert.ok(highest - 100 > 0.03 && highest - 100 < 0.15, 'just clear of the ground')
  assert.equal(buildRunwaySurface({ name: '09/27', widthM: 30, ends: [[0, 0], [600, 0]], confirmed: true, surface: 'sand' }, () => 0, footingAt), null)
})

test('where runways cross, it is the one the aircraft was going along', () => {
  // a second runway, 11/29, crossing the first 40 m in from its east end; listed first, as Oxenhope's is
  const crossing = { name: '11/29', widthM: 15, ends: [[190, 150], [470, -90]] as [[number, number], [number, number]] }
  // heading west along 09/27, touching down where the two overlap
  const t = down({ e: 356, n: 2 })
  assert.equal(spotOn(t, [crossing, runway])!.number, '27')
  assert.equal(spotOn(t, [runway, crossing])!.number, '27')
  // and heading along the other one at the same place, it is the other one
  const along29 = down({ e: 356, n: 2, heading: Math.atan2(190 - 470, 150 + 90) + 2 * Math.PI })
  assert.equal(spotOn(along29, [runway, crossing])!.number, '29')
  // crabbed into a crosswind, it goes by the way it was travelling, not the way the nose pointed
  const crabbed = down({ e: 356, n: 2, heading: (250 * Math.PI) / 180, groundMs: 17, driftMs: 17 * Math.tan((20 * Math.PI) / 180) })
  assert.equal(spotOn(crabbed, [crossing, runway])!.number, '27')
})

test('coming down before the runway is called short of it, and comes first', () => {
  // heading west for 27, whose start is the east end at 400: 25 m and 120 m before it
  for (const short of [25, 120]) {
    const t = down({ e: 400 + short })
    const spot = spotOn(t, [runway])!
    assert.equal(spot.number, '27')
    assert.ok(Math.abs(spot.alongM + short) < 1e-6)
    const report = gradeLanding(t, QUIK_R, spot)
    assert.equal(report.remarks[0], `${short} m short of the runway`)
    assert.match(report.lines[1], new RegExp(`${short} m short of runway 27`))
  }
  // 200 m out is a field, and so is 100 m out when not heading for the runway
  assert.equal(spotOn(down({ e: 600 }), [runway]), null)
  assert.equal(spotOn(down({ e: 500, heading: (200 * Math.PI) / 180 }), [runway]), null)
})

test('a wind from behind is remarked on', () => {
  const spot = spotOn(down({}), [runway])
  // 45 mph through the air and 55 over the ground: about 9 kt behind
  const report = gradeLanding(down({ airMs: 45 / MPH, groundMs: 55 / MPH }), QUIK_R, spot)
  assert.ok(report.remarks.some((r) => /^downwind: about 9 kt of wind behind you/.test(r)), report.remarks.join('; '))
  // into wind, or with a knot or two behind, nothing is said
  assert.deepEqual(gradeLanding(down({ airMs: 45 / MPH, groundMs: 46 / MPH }), QUIK_R, spot).remarks, [])
})

test('the roll-out is followed along the runway landed on', () => {
  const spot = spotOn(down({ e: 300 }), [runway])!
  // still on it, 250 m in with 150 m left
  assert.deepEqual(rollOut(spot, 150, 0), { alongM: 250, leftM: 150, off: null })
  // off the far (west) end, and off the side
  assert.equal(rollOut(spot, -5, 0).off, 'end')
  assert.equal(rollOut(spot, 100, 12).off, 'side')
})
