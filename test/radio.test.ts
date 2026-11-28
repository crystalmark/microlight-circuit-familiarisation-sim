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
