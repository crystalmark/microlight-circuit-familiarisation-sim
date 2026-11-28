import assert from 'node:assert/strict'
import { test } from 'node:test'
import { directions } from '../src/circuit.ts'
import { radioCalls, shortCallsign, stationFor, tidyCallsign, wrapCall } from '../src/radio.ts'

const runway = { name: '11/29', widthM: 18, ends: [[400, -150], [-400, 150]] as [[number, number], [number, number]], circuit: { hand: 'left' as const, heightFt: 500 } }
const [d29, d11] = directions(runway)

test('an air/ground station: the first call is in full, the rest start with the short callsign', () => {
  const calls = radioCalls(stationFor('East Fortune', { station: 'East Fortune Radio', frequency: '118.755' }), 'G-ABCD', d29, 1500)
  console.log(`  ${calls.inbound}\n  ${calls.legs.overhead}\n  ${calls.legs.downwind}\n  ${calls.legs.final}`)
  assert.equal(shortCallsign('G-ABCD'), 'G-CD')
  assert.match(calls.inbound, /^East Fortune Radio, G-ABCD, flexwing, .*request airfield information$/)
  assert.equal(calls.legs.overhead, 'G-CD, overhead, 1,500 ft, descending dead side, runway 29')
  assert.equal(calls.legs.downwind, 'G-CD, downwind, runway 29, to land')
  assert.equal(calls.legs.final, 'G-CD, final, runway 29, to land')
  assert.equal(calls.departure, 'G-CD, ready for departure, runway 29')
  assert.equal(calls.legs.crosswind, undefined, 'nothing is said turning crosswind after take-off')
})

test('nobody on the ground: every call names the place and gives the whole callsign', () => {
  const station = stationFor('Oxenhope')
  assert.deepEqual(station, { name: 'Oxenhope Traffic', frequency: '135.480', assumed: true })
  const calls = radioCalls(station, 'g-abcd', d29, 1500)
  console.log(`  ${calls.inbound}\n  ${calls.departure}\n  ${calls.legs.downwind}`)
  for (const call of [calls.inbound, calls.departure, ...Object.values(calls.legs)]) assert.match(call, /^Oxenhope Traffic, G-ABCD, /)
  assert.match(calls.inbound, /joining overhead for runway 29$/)
})

test('a right-hand circuit is said; a left-hand one is not', () => {
  const right = { ...d11, hand: 'right' as const }
  const station = stationFor('East Fortune', { station: 'East Fortune Radio', frequency: '118.755' })
  assert.equal(radioCalls(station, 'G-ABCD', right, 1500).legs.downwind, 'G-CD, downwind right-hand, runway 11, to land')
  assert.doesNotMatch(radioCalls(station, 'G-ABCD', d29, 1500).legs.downwind!, /hand/)
})

test('a long call is broken at its commas for the sign', () => {
  const lines = wrapCall('Pilling Sands Traffic, G-ABCD, overhead, 1,200 ft, descending dead side, runway 27')
  assert.ok(lines.length >= 2 && lines.every((l) => l.length <= 44), lines.join(' | '))
  assert.equal(lines.join(' '), 'Pilling Sands Traffic, G-ABCD, overhead, 1,200 ft, descending dead side, runway 27')
})

test('the key words for a sign leave out the station and the callsign', () => {
  const calls = radioCalls(stationFor('Troutbeck', { station: 'Troutbeck Traffic', frequency: '135.480' }), 'G-ABCD', d29, 1500)
  console.log(`  ${Object.values(calls.brief.legs).join(' | ')} | ${calls.brief.departure}`)
  assert.equal(calls.brief.legs.downwind, 'downwind, runway 29, to land')
  assert.equal(calls.brief.legs.base, 'base leg')
  for (const words of [calls.brief.departure, ...Object.values(calls.brief.legs)]) {
    assert.ok(words.length <= 34, words)
    assert.doesNotMatch(words, /Troutbeck|G-C/)
  }
  // and the full call for the map is the same words with who is calling in front
  assert.equal(calls.legs.downwind, `Troutbeck Traffic, G-ABCD, ${calls.brief.legs.downwind}`)
  assert.equal(calls.vacated, 'Troutbeck Traffic, G-ABCD, runway vacated')
})

test('a typed callsign is tidied, and nonsense is turned away', () => {
  assert.equal(tidyCallsign(' g-abcd '), 'G-ABCD')
  assert.equal(tidyCallsign('g mzzz!'), 'GMZZZ')
  assert.equal(tidyCallsign('-'), null)
  assert.equal(tidyCallsign(''), null)
  assert.equal(tidyCallsign(null), null)
  assert.equal(shortCallsign('G-MZZZ'), 'G-ZZ')
})

test('the plaque: the call that is due follows the flight, and stays until the next one', async () => {
  const { circuitPath } = await import('../src/circuit.ts')
  const { RadioPrompter } = await import('../src/radioPrompt.ts')
  const calls = radioCalls(stationFor('Troutbeck'), 'G-ABCD', d29, 1500)
  const path = circuitPath(d29)
  const on = (leg: string) => path.find((p) => p.leg === leg)!
  const prompter = new RadioPrompter()
  assert.equal(prompter.update(0.2, { e: 400, n: -150, u: 0, v: 0, onGround: true }), null, 'no guidance, no call')
  prompter.setGuidance({ kind: 'circuit', path, runwayHeight: 0, calls })
  const waiting = prompter.update(0.2, { e: 400, n: -150, u: 0, v: 0, onGround: true })!
  assert.equal(waiting.when, 'Before take-off')
  assert.match(waiting.call, /^Troutbeck Traffic, G-ABCD, lining up runway 29/)
  // climbing out there is nothing new to say, so the last call stays
  const up = on('upwind')
  assert.equal(prompter.update(0.2, { e: up.e, n: up.n, u: up.aal, v: 28, onGround: false })!.when, 'Before take-off')
  const dw = on('downwind')
  const downwind = prompter.update(0.2, { e: dw.e, n: dw.n, u: dw.aal, v: 30, onGround: false })!
  console.log(`  ${downwind.when}: ${downwind.call}`)
  assert.equal(downwind.call, 'Troutbeck Traffic, G-ABCD, downwind, runway 29, to land')
  assert.equal(downwind.fresh, true)
  const later = prompter.update(13, { e: dw.e, n: dw.n, u: dw.aal, v: 30, onGround: false })!
  assert.equal(later.call, downwind.call)
  assert.equal(later.fresh, false, 'no longer marked as new')
  const fin = on('final')
  assert.match(prompter.update(0.2, { e: fin.e, n: fin.n, u: fin.aal, v: 26, onGround: false })!.call, /final, runway 29, to land$/)
  // rolling out fast it still says final; slowed down, runway vacated
  assert.match(prompter.update(0.2, { e: 300, n: -110, u: 0, v: 15, onGround: true })!.call, /final/)
  assert.match(prompter.update(0.2, { e: 0, n: 0, u: 0, v: 3, onGround: true })!.call, /runway vacated$/)
  // and after a while on the ground, the next flight's first call
  prompter.update(31, { e: 0, n: 0, u: 0, v: 3, onGround: true })
  assert.equal(prompter.update(0.2, { e: 0, n: 0, u: 0, v: 0, onGround: true })!.when, 'Before take-off')
})
