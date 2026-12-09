// Checks on when the Enter VR button may be pressed.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GIVE_UP_S, SETTLED_S, VrGate } from '../src/vrGate.ts'

const loading = (progress: number, matched = true, ready = true) => ({ ready, matched, progress })

test('nothing may be entered until the sim itself has loaded', () => {
  const gate = new VrGate()
  assert.deepEqual(gate.update(0.25, false, null), { open: false, label: 'LOADING' })
  assert.equal(gate.update(0.25, false, loading(1)).open, false)
})

test('on the sim’s own ground the button opens as soon as the sim has started', () => {
  assert.equal(new VrGate().update(0.25, true, null).open, true)
})

test('on Google’s ground it waits for the ground to arrive, saying how far it has got', () => {
  const gate = new VrGate()
  assert.deepEqual(gate.update(0.25, true, loading(1, false, false)), { open: false, label: 'LOADING GROUND' }, 'nothing asked for yet is not "all arrived"')
  assert.deepEqual(gate.update(0.25, true, loading(0.05, false, false)), { open: false, label: 'LOADING GROUND 5%' }, 'the first tiles on their way')
  assert.deepEqual(gate.update(0.25, true, loading(0.3, false)), { open: false, label: 'LOADING GROUND 30%' })
  assert.deepEqual(gate.update(0.25, true, loading(0.636)), { open: false, label: 'LOADING GROUND 63%' })
  // finer tiles asked for: the loading drops back, the figure does not
  assert.deepEqual(gate.update(0.25, true, loading(0.4)), { open: false, label: 'LOADING GROUND 63%' })
  // all there, but only just: not yet
  assert.equal(gate.update(0.25, true, loading(1)).label, 'LOADING GROUND 99%')
  // and it has to be at the runway's height as well
  for (let t = 0; t < SETTLED_S * 2; t += 0.25) assert.equal(gate.update(0.25, true, loading(1, false)).open, false, 'not matched to the runway')
  let open = false
  for (let t = 0; t <= SETTLED_S && !open; t += 0.25) open = gate.update(0.25, true, loading(1)).open
  assert.ok(open, 'all arrived, matched, and stayed so')
})

test('once open it stays open, though more tiles are asked for as you look about', () => {
  const gate = new VrGate()
  for (let t = 0; t <= SETTLED_S + 0.5; t += 0.25) gate.update(0.25, true, loading(1))
  assert.equal(gate.update(0.25, true, loading(0.1)).open, true)
})

test('a new lot of Google’s ground is waited for afresh', () => {
  const gate = new VrGate()
  const first = loading(1)
  for (let t = 0; t <= SETTLED_S + 0.5; t += 0.25) gate.update(0.25, true, first, first)
  assert.equal(gate.update(0.25, true, first, first).open, true)
  assert.equal(gate.update(0.25, true, null, null).open, true, 'back on the sim’s own ground')
  const second = loading(0.2)
  assert.deepEqual(gate.update(0.25, true, second, second), { open: false, label: 'LOADING GROUND 20%' })
})

test('if the loading never settles the button opens anyway after a while', () => {
  const gate = new VrGate()
  let t = 0
  while (!gate.update(0.25, true, loading(0.5, false)).open) {
    t += 0.25
    assert.ok(t < GIVE_UP_S + 1, 'still shut')
  }
  assert.ok(t >= GIVE_UP_S - 1)
})
