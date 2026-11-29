// Checks on the wind turbines: that far-off blades are drawn wide enough to be seen.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bladeWidening } from '../src/features.ts'

test('a turbine close to is drawn as it is; a far one has wider blades, within reason', () => {
  // the turbine by the quarry north of Oxenhope: a 29 m rotor, a mile from the top of runway 29
  const radius = 14.5
  assert.equal(bladeWidening(300, radius), 1, 'true to life close to')
  const fromTheRunway = bladeWidening(1611, radius)
  console.log(`  a 29 m rotor from 1,611 m: blades drawn ${fromTheRunway.toFixed(1)} times as wide`)
  assert.ok(fromTheRunway > 1.5 && fromTheRunway < 3)
  // what the eye is given: the blade's width half-way along, as an angle, never under about a pixel of the headset
  const seen = (0.062 * radius * fromTheRunway) / 1611
  assert.ok(seen >= 0.0011, 'at least a milliradian wide to the eye')
  // a big one a long way off needs less help than a small one
  assert.ok(bladeWidening(3500, 40) < bladeWidening(3500, 10))
  assert.equal(bladeWidening(20000, 10), 4, 'never more than four times life size')
})
