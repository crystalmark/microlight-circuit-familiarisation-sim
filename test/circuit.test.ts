// Checks on the circuit's shape and heights. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { circuitPath, describeCircuit, describeJoin, directions, finalGradient, finalStart, joinIsTextbook, LegTracker, nearestOnPath, overheadJoinPath, type Leg, type Pattern } from '../src/circuit.ts'

const FT = 0.3048
// a 500 m runway lying east-west, west end first
const runway = { name: '09/27', ends: [[0, 0], [500, 0]] as [[number, number], [number, number]] }

test('a runway has two directions, numbered from its name, left-hand at 1,000 ft unless told otherwise', () => {
  const [east, west] = directions(runway)
  assert.equal(east.number, '09')
  assert.equal(west.number, '27')
  assert.deepEqual(east.from, [0, 0])
  assert.deepEqual(west.from, [500, 0])
  assert.equal(east.hand, 'left')
  assert.equal(east.heightFt, 1000)
  assert.ok(east.assumed)
  assert.match(describeCircuit(east), /runway 09, left-hand at 1,000 ft \(assumed\)/)
})

test('a saved circuit is used: 24 left-hand and 06 right-hand lie on the same side', () => {
  const strip = { name: '06/24', ends: [[0, 0], [435, 236]] as [[number, number], [number, number]], circuit: { heightFt: 1000, hand: { '06': 'right', '24': 'left' } as const } }
  const [six, twentyFour] = directions(strip)
  assert.equal(six.number, '06')
  assert.equal(six.hand, 'right')
  assert.equal(twentyFour.hand, 'left')
  assert.ok(!six.assumed && !twentyFour.assumed)
  // both downwind legs are to the south-east of the strip
  for (const d of [six, twentyFour]) {
    const downwind = circuitPath(d).filter((p) => p.leg === 'downwind')
    const mid = downwind[Math.floor(downwind.length / 2)]
    assert.ok(mid.e - mid.n > 500, `downwind for ${d.number} is to the south-east`)
  }
})

test('taking off east, a left-hand circuit goes round to the north and comes back to the start of the runway', () => {
  const [east] = directions(runway)
  const path = circuitPath(east)
  const first = path[0]
  const last = path[path.length - 1]
  assert.deepEqual([first.e, first.n], [0, 0])
  assert.ok(Math.hypot(last.e, last.n) < 0.001, 'ends where it began')
  const downwind = path.filter((p) => p.leg === 'downwind')
  assert.ok(downwind.every((p) => p.n > 900), 'downwind leg is well to the north')
  assert.ok(downwind[0].e > downwind[downwind.length - 1].e, 'and is flown westwards')
  // legs come in order
  const order = path.map((p) => p.leg).filter((leg, i, all) => leg !== all[i - 1])
  assert.deepEqual(order, ['upwind', 'crosswind', 'downwind', 'base', 'final'])
  // and a right-hand one goes round to the south
  const right = circuitPath({ ...east, hand: 'right' }).filter((p) => p.leg === 'downwind')
  assert.ok(right.every((p) => p.n < -900))
})

test('heights: climbs to circuit height, holds it, and comes down to the runway', () => {
  const [east] = directions(runway)
  const path = circuitPath({ ...east, heightFt: 600 })
  const top = 600 * FT
  assert.equal(path[0].aal, 0)
  assert.equal(path[path.length - 1].aal, 0)
  assert.ok(path.every((p) => p.aal >= 0 && p.aal <= top + 1e-9))
  const level = path.filter((p) => Math.abs(p.aal - top) < 1e-6)
  assert.ok(level.length > 20, 'a good stretch is flown level')
  assert.ok(level.some((p) => p.leg === 'downwind'))
  // never steeper than the aircraft can manage
  for (let i = 1; i < path.length; i++) {
    const slope = (path[i].aal - path[i - 1].aal) / (path[i].along - path[i - 1].along)
    assert.ok(slope < 0.125 && slope > -0.115)
  }
  const size = (h: number) => Math.max(...circuitPath({ ...east, heightFt: h }).map((p) => p.n))
  console.log(`  600 ft circuit: ${(path[path.length - 1].along / 1000).toFixed(1)} km round, downwind ${size(600).toFixed(0)} m out; 1,000 ft: downwind ${size(1000).toFixed(0)} m out`)
  assert.ok(size(1000) > size(600), 'a higher circuit is a wider one')
})

test('overhead join: round the overhead 1,000 ft above the circuit, down on the dead side, across the upwind end, then downwind', () => {
  const [east] = directions(runway) // landing eastwards, left-hand: circuit to the north, dead side to the south
  const path = overheadJoinPath(east)
  const order = path.map((p) => p.leg).filter((leg, i, all) => leg !== all[i - 1])
  assert.deepEqual(order, ['overhead', 'deadside', 'join', 'downwind', 'base', 'final'])
  assert.match(describeJoin(east), /overhead at 2,000 ft, down on the dead side to a left-hand circuit at 1,000 ft/)

  // the overhead is level at 2,000 ft, passes over the start of the runway, and turns left like the circuit
  const overhead = path.filter((p) => p.leg === 'overhead')
  assert.ok(overhead.every((p) => Math.abs(p.aal - 2000 * FT) < 1e-6))
  assert.ok(Math.hypot(overhead[0].e, overhead[0].n) < 1e-6)
  let turned = 0
  for (let i = 2; i < overhead.length; i++) {
    const a = [overhead[i - 1].e - overhead[i - 2].e, overhead[i - 1].n - overhead[i - 2].n]
    const b = [overhead[i].e - overhead[i - 1].e, overhead[i].n - overhead[i - 1].n]
    turned += Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])
  }
  assert.ok(turned > 6, 'a full turn to the left')

  // the dead side is the side away from the circuit, and it only ever comes down there
  const deadside = path.filter((p) => p.leg === 'deadside')
  assert.ok(deadside.every((p) => p.n < 1), 'south of the runway')
  assert.ok(Math.min(...deadside.map((p) => p.n)) < -500)
  for (let i = 1; i < path.length; i++) {
    const slope = (path[i].aal - path[i - 1].aal) / (path[i].along - path[i - 1].along)
    assert.ok(slope < 1e-9 && slope > -0.115, 'never climbs, never steeper than the aircraft manages')
  }

  // it crosses the far end of the runway level at circuit height, going north towards the circuit
  const join = path.filter((p) => p.leg === 'join')
  assert.ok(join.every((p) => Math.abs(p.aal - 1000 * FT) < 1e-6))
  assert.ok(join.filter((p) => p.n < 900).every((p) => Math.abs(p.e - 500) < 1), 'straight across the far end until the turn downwind')
  assert.ok(join[0].n < 0 && join[join.length - 1].n > 500)

  // then it is the circuit: downwind to the north, flown westwards, and down to the start of the runway
  const downwind = path.filter((p) => p.leg === 'downwind' && Math.abs(p.n - 1200) < 1)
  assert.ok(downwind.length > 20 && downwind[0].e > downwind[downwind.length - 1].e)
  const last = path[path.length - 1]
  assert.ok(Math.hypot(last.e, last.n) < 1e-6 && last.aal === 0)
  const dead = Math.min(...deadside.map((p) => p.n))
  console.log(`  ${(last.along / 1000).toFixed(1)} km in all; overhead circle ${(Math.max(...overhead.map((p) => p.e)) / 2).toFixed(0)} m radius; dead side reaches ${(-dead).toFixed(0)} m out`)

  // a right-hand circuit puts the dead side to the north
  const right = overheadJoinPath({ ...east, hand: 'right' }).filter((p) => p.leg === 'deadside')
  assert.ok(right.every((p) => p.n > -1))
})

test('the nearest point of a path takes height into account', () => {
  const [east] = directions(runway)
  const path = overheadJoinPath(east)
  // over the start of the runway: at 2,000 ft you are in the overhead, at 150 ft you are on final
  assert.equal(nearestOnPath(path, 0, 0, 2000 * FT)!.point.leg, 'overhead')
  assert.equal(nearestOnPath(path, -400, 0, 150 * FT)!.point.leg, 'final')
  assert.ok(nearestOnPath(path, 0, 0, 2000 * FT)!.distance < 1)
})

test("an airfield's own circuit is used in place of the rectangle: East Fortune's flexwing circuits", () => {
  // runways and circuit corners as in the East Fortune pack: all four circuits lie south of the runways
  const main = { name: '11/29', ends: [[-252.1, 52.2], [109.1, -15.1]] as [[number, number], [number, number]] }
  const cross = { name: '07/25', ends: [[-110.3, -70.0], [149.1, 8.9]] as [[number, number], [number, number]] }
  const round: [number, number][] = [[-448, 90], [-505, -425], [654, -668], [728, -130]]
  const other: [number, number][] = [[-483, -285], [-505, -425], [654, -668], [760, 150]]
  const flex = { heightFt: 500, note: 'Flexwings', overheadJoin: false }
  const patterns: Pattern[] = [
    { runway: '29', hand: 'left', ...flex, corners: round },
    { runway: '11', hand: 'right', ...flex, finalTurnMinFt: 200, corners: [...round].reverse() },
    { runway: '25', hand: 'left', ...flex, corners: other },
    { runway: '07', hand: 'right', ...flex, corners: [...other].reverse() },
  ]
  const all = [...directions(main, patterns), ...directions(cross, patterns)]
  assert.deepEqual(all.map((d) => `${d.number} ${d.hand} ${d.heightFt}`), ['11 right 500', '29 left 500', '07 right 500', '25 left 500'])
  assert.match(describeCircuit(all[1]), /runway 29, left-hand at 500 ft, the airfield's own circuit for flexwings/)
  for (const d of all) {
    const path = circuitPath(d)
    const order = path.map((p) => p.leg).filter((leg, i, list) => leg !== list[i - 1])
    assert.deepEqual(order, ['upwind', 'crosswind', 'downwind', 'base', 'final'], `legs in order for ${d.number}`)
    const first = path[0]
    const last = path[path.length - 1]
    assert.ok(Math.hypot(first.e - d.from[0], first.n - d.from[1]) < 1e-6)
    // it ends at the start of the runway, except on 11, where the 200 ft rule means landing long
    const long = Math.hypot(last.e - d.from[0], last.n - d.from[1])
    assert.ok(d.number === '11' ? long > 50 && long < 190 : long < 1e-6)
    assert.equal(last.aal, 0)
    // it starts straight down the runway, and never goes north of the road or west of the white posts
    const roll = path.filter((p) => p.along < 200)
    const [ux, uy] = [d.to[0] - d.from[0], d.to[1] - d.from[1]]
    assert.ok(roll.every((p) => Math.abs((p.e - d.from[0]) * uy - (p.n - d.from[1]) * ux) / Math.hypot(ux, uy) < 1), 'the take-off roll stays on the runway')
    assert.ok(path.every((p) => p.e > -520 && p.e < 780 && p.n < 175 && p.n > -690), 'stays inside the published circuit')
    assert.ok(Math.max(...path.map((p) => p.aal)) <= 500 * FT + 1e-6)
    const downwind = path.filter((p) => p.leg === 'downwind')
    assert.ok(downwind.every((p) => p.n < -380), 'downwind is the south side')
    const turn = path.find((p) => p.leg === 'final')!
    console.log(`  ${d.number}: ${(last.along / 1000).toFixed(1)} km round, ${(turn.aal / FT).toFixed(0)} ft at the turn onto a ${(last.along - turn.along).toFixed(0)} m final, 1 in ${(1 / finalGradient(path)).toFixed(1)}, touching down ${long.toFixed(0)} m along the runway`)
    if (d.number === '11') assert.ok(turn.aal >= 200 * FT - 1e-6, 'not below 200 ft at the final turn for 11')
  }
})

test('an airfield can give its own overhead join height: Troutbeck joins at 1,500 ft for an 800 ft circuit', () => {
  const strip = { name: '18/36', ends: [[0, 0], [0, 430]] as [[number, number], [number, number]], circuit: { heightFt: 800, hand: { '36': 'right', '18': 'left' } as const } }
  const north = { ...directions(strip)[0], joinFt: 1500 }
  assert.equal(north.number, '36')
  assert.equal(north.hand, 'right')
  const path = overheadJoinPath(north)
  assert.ok(path.filter((p) => p.leg === 'overhead').every((p) => Math.abs(p.aal - 1500 * FT) < 1e-6))
  assert.ok(path.filter((p) => p.leg === 'downwind' && p.along > 0).some((p) => Math.abs(p.aal - 800 * FT) < 1e-6))
  assert.match(describeJoin(north), /overhead at 1,500 ft, down on the dead side to a right-hand circuit at 800 ft/)
})

test('a limited dead side: East Fortune joins at 1,500 ft and comes down between the runway and the railway', () => {
  // runway 11/29 and its flexwing circuit as in the pack; the railway is about 750 m north of the runway
  const main = { name: '11/29', ends: [[-252.1, 52.2], [109.1, -15.1]] as [[number, number], [number, number]] }
  const round: [number, number][] = [[-448, 90], [-505, -425], [654, -668], [728, -130]]
  const patterns: Pattern[] = [
    { runway: '29', hand: 'left', heightFt: 500, corners: round },
    { runway: '11', hand: 'right', heightFt: 500, finalTurnMinFt: 200, corners: [...round].reverse() },
  ]
  for (const plain of directions(main, patterns)) {
    const d = { ...plain, joinFt: 1500, deadsideMaxM: 600 }
    const path = overheadJoinPath(d)
    const order = path.map((p) => p.leg).filter((leg, i, all) => leg !== all[i - 1])
    assert.deepEqual(order, ['overhead', 'deadside', 'join', 'downwind', 'base', 'final'])
    assert.ok(path.filter((p) => p.leg === 'overhead').every((p) => Math.abs(p.aal - 1500 * FT) < 1e-6))
    // distance north of the runway's line, for every point of the descent: on the dead side, and short of the railway
    const [a, b] = main.ends
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const north = (p: { e: number; n: number }) => ((p.e - a[0]) * -(b[1] - a[1]) + (p.n - a[1]) * (b[0] - a[0])) / len
    const dead = path.filter((p) => p.leg === 'deadside')
    assert.ok(dead.every((p) => north(p) > -1 && north(p) < 601), `runway ${d.number}: the descent stays between the runway and the railway`)
    // it takes more than one pass to lose 1,000 ft in that space, and it is never too steep
    assert.ok(dead[dead.length - 1].along - dead[0].along > 2700)
    for (let i = 1; i < path.length; i++) {
      const slope = (path[i].aal - path[i - 1].aal) / (path[i].along - path[i - 1].along)
      if (path[i].leg !== 'final') assert.ok(slope < 1e-9 && slope > -0.115)
    }
    // level at circuit height across the upwind end, then the airfield's own circuit to the south
    assert.ok(path.filter((p) => p.leg === 'join').every((p) => Math.abs(p.aal - 500 * FT) < 1e-6))
    assert.ok(path.filter((p) => p.leg === 'downwind').some((p) => p.n < -400))
    console.log(`  runway ${d.number}: ${((dead[dead.length - 1].along - dead[0].along) / 1000).toFixed(1)} km of descent on the dead side, never more than ${Math.max(...dead.map(north)).toFixed(0)} m north of the runway`)
  }
})

test('a grass runway beside a hard one keeps its own name: 01G/19G', async () => {
  const { directions } = await import('../src/circuit.ts')
  const [north, south] = directions({ name: '01G/19G', ends: [[0, 0], [100, 570]], circuit: { heightFt: 800, hand: { '01G': 'left', '19G': 'right' } } })
  assert.equal(north.number, '01G')
  assert.equal(south.number, '19G')
  assert.equal(north.hand, 'left')
  assert.equal(south.hand, 'right')
  assert.equal(north.assumed, false)
})

test('on a sloping airfield the circuit is level above the airfield and the final comes down to its own threshold', () => {
  // the airfield's elevation is 13 m above the start of this runway (its low end)
  const [east] = directions(runway)
  const flat = circuitPath(east)
  const low = circuitPath({ ...east, raiseM: 13 })
  const top = (path: typeof flat) => Math.max(...path.map((p) => p.aal))
  assert.ok(Math.abs(top(flat) - 1000 * FT) < 1e-6)
  assert.ok(Math.abs(top(low) - (1000 * FT + 13)) < 1e-6, 'the level legs are 1,000 ft above the airfield, so 13 m more above the low end')
  assert.equal(low[low.length - 1].aal, 0, 'and the final still ends on the ground at the start of the runway')
  const join = overheadJoinPath({ ...east, raiseM: 13 })
  assert.ok(Math.abs(Math.max(...join.map((p) => p.aal)) - (2000 * FT + 13)) < 1e-6)
  assert.equal(joinIsTextbook(east), true)
  assert.equal(joinIsTextbook({ ...east, joinFt: 1500 }), false)
  assert.match(describeJoin(east), /textbook join/)
})

test('a practice approach starts on the glide to a point 90 m in, worked from the ground there', () => {
  const [east] = directions(runway)
  const path = circuitPath(east)
  const level = finalStart(east, path, 100, () => 100)
  assert.deepEqual([level.e, level.n, level.outM, level.note], [-300, 0, 300, ''])
  assert.ok(Math.abs(level.u - (100 + 390 / 10.5)) < 1e-6)
  // a runway that falls away at 5%: the aiming point is 4.5 m below the threshold, and the start goes by it
  const falling = (e: number) => 100 - Math.max(0, e) * 0.05
  const down = finalStart(east, path, 100, falling)
  assert.ok(down.u < level.u - 2, 'lower than for a level runway: it is aimed at lower ground')
  assert.ok(down.u - 300 / 10.5 >= 100 + 6 - 1e-6, 'and still clears the threshold')
  // a bank 20 m high, 150 m before the runway: the start is raised to clear it, and says so
  const bank = (e: number) => (Math.abs(e + 150) < 20 ? 120 : 100)
  const over = finalStart(east, path, 100, bank)
  const lineAtBank = over.u - 150 / 10.5
  console.log(`  a 20 m bank 150 m out: ${over.note}; the line passes ${(lineAtBank - 120).toFixed(1)} m over it`)
  assert.ok(lineAtBank - 120 >= 5.9)
  assert.match(over.note, /higher, to clear the ground/)
})

test("where the airfield's own final is short, the practice approach starts where its final turn ends", () => {
  const main = { name: '11/29', ends: [[-252.1, 52.2], [109.1, -15.1]] as [[number, number], [number, number]] }
  const round: [number, number][] = [[-448, 90], [-505, -425], [654, -668], [728, -130]]
  const patterns: Pattern[] = [{ runway: '11', hand: 'right', heightFt: 500, finalTurnMinFt: 200, corners: [...round].reverse() }]
  const d11 = directions(main, patterns)[0]
  const from = finalStart(d11, circuitPath(d11), 37, () => 37)
  console.log(`  East Fortune 11: ${from.outM.toFixed(0)} m out at ${((from.u - 37) / FT).toFixed(0)} ft, 1 in ${(1 / from.slope).toFixed(1)}. ${from.note}`)
  assert.ok(from.outM > 120 && from.outM < 260)
  // the turn itself is made not below 200 ft; lined up at the end of it, a little of that has gone
  assert.ok((from.u - 37) / FT > 150 && (from.u - 37) / FT <= 200)
  assert.match(from.note, /airfield's own final.*steeper than it glides/)
})

test('which leg is being flown goes by the way the aircraft is going, not only by what is near', () => {
  const [east] = directions(runway)
  const join = overheadJoinPath(east)
  // taking off along the runway and climbing straight out, with the overhead join showing
  const tracker = new LegTracker()
  const seen = new Set<Leg | null>()
  seen.add(tracker.update(join, { e: 0, n: 0, aal: 0, onGround: true }, 350))
  for (let e = 5; e <= 1500; e += 5) seen.add(tracker.update(join, { e, n: 0, aal: Math.max(0, (e - 120) * 0.12), onGround: e < 120 }, 350))
  assert.deepEqual([...seen], [null], 'neither "final" at lift-off nor "crosswind join" on the climb-out')
  // flying the join itself, every leg is named in turn
  tracker.reset()
  const order: Leg[] = []
  for (const p of join) {
    const leg = tracker.update(join, { e: p.e, n: p.n, aal: p.aal, onGround: false }, 350)
    if (leg && leg !== order[order.length - 1]) order.push(leg)
  }
  assert.deepEqual(order, ['overhead', 'deadside', 'join', 'downwind', 'base', 'final'])
  // and a circuit from take-off: the climb-out, then round to final
  const circuit = circuitPath(east)
  tracker.reset()
  tracker.update(circuit, { e: 0, n: 0, aal: 0, onGround: true }, 350)
  const round: Leg[] = []
  for (const p of circuit) {
    const leg = tracker.update(circuit, { e: p.e, n: p.n, aal: p.aal, onGround: p.aal === 0 && p.along < 200 }, 350)
    if (leg && leg !== round[round.length - 1]) round.push(leg)
  }
  assert.deepEqual(round, ['upwind', 'crosswind', 'downwind', 'base', 'final'])
})
