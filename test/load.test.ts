// Checks on the weights on board: the aircraft, the pilot and the petrol. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_LOAD, QUIK_R, loadedKg, quikR, tidyLoad } from '../src/sim/aircraft.ts'
import { FlightModel, type World } from '../src/sim/flightModel.ts'

const MPH = 2.23694
const DT = 1 / 120
const calm: World = { groundHeight: () => 0, wind: { e: 0, n: 0 } }

test('the default load is the owner\'s own, and is the weight the model is fitted at', () => {
  // 235 kg empty, 90 kg of pilot and kit, 30 litres at 0.72 kg a litre
  assert.ok(Math.abs(loadedKg(DEFAULT_LOAD) - 346.6) < 0.01)
  assert.equal(quikR(1).massKg, QUIK_R.soloMassKg)
  assert.equal(quikR(2).massKg, QUIK_R.mtowKg)
})

test('what is typed is tidied: blanks and nonsense fall back, and each figure is kept in range', () => {
  assert.deepEqual(tidyLoad(null), DEFAULT_LOAD)
  assert.deepEqual(tidyLoad({ emptyKg: '', pilotKg: 'heavy', fuelL: undefined }), DEFAULT_LOAD)
  assert.deepEqual(tidyLoad({ emptyKg: '240', pilotKg: 72.5, fuelL: '50' }), { emptyKg: 240, pilotKg: 72.5, fuelL: 50 })
  assert.deepEqual(tidyLoad({ emptyKg: 1000, pilotKg: 5, fuelL: -3 }), { emptyKg: 300, pilotKg: 40, fuelL: 0 })
})

test('a heavier load takes longer to get off, and a lighter one less', () => {
  const offIn = (load: typeof DEFAULT_LOAD) => {
    const m = new FlightModel(quikR(1, load))
    m.reset(0, 0, 0, calm)
    let t = 0
    for (; t < 30 && m.onGround; t += DT) m.step(DT, { pitch: -1, roll: 0, throttle: 1, steer: 0, brake: 0 }, calm)
    return { t, mph: m.v * MPH, kg: quikR(1, load).massKg }
  }
  const light = offIn({ emptyKg: 235, pilotKg: 65, fuelL: 10 })
  const usual = offIn(DEFAULT_LOAD)
  const heavy = offIn({ emptyKg: 235, pilotKg: 110, fuelL: 65 })
  console.log(`  off in ${[light, usual, heavy].map((r) => `${r.t.toFixed(1)} s at ${r.mph.toFixed(0)} mph (${r.kg.toFixed(0)} kg)`).join(', ')}`)
  assert.ok(light.t < usual.t - 0.2 && heavy.t > usual.t + 0.4)
  assert.ok(light.mph < usual.mph && heavy.mph > usual.mph, 'and leaves the ground faster')
})

test('with a passenger it is at maximum weight, or over it if the pilot and fuel already are', () => {
  assert.equal(quikR(2, { emptyKg: 235, pilotKg: 90, fuelL: 30 }).massKg, 409)
  assert.ok(quikR(2, { emptyKg: 260, pilotKg: 140, fuelL: 65 }).massKg > 409)
})
