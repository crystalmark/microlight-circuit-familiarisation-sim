// Checks on the flexwings parked beside a strip: that each stands on its wheels, is the size
// of the real thing, and that the same number always gives the same aircraft.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { parkedFlexwing } from '../src/parked.ts'
import { HALF_SPAN } from '../src/wingShape.ts'

const colours = (craft: THREE.Group) => {
  const seen: number[] = []
  craft.traverse((o) => {
    const m = (o as THREE.Mesh).material
    for (const one of Array.isArray(m) ? m : m ? [m] : []) seen.push((one as THREE.MeshLambertMaterial).color.getHex())
  })
  return seen.join(',')
}

test('a parked flexwing stands on its wheels and is as wide as the one you fly', () => {
  const craft = parkedFlexwing(0)
  craft.updateMatrixWorld(true)
  const size = new THREE.Box3().setFromObject(craft)
  console.log(`  ${(size.max.x - size.min.x).toFixed(1)} m across, ${(size.max.z - size.min.z).toFixed(1)} m long, ${size.max.y.toFixed(1)} m high, lowest point ${size.min.y.toFixed(2)} m`)
  assert.ok(Math.abs(size.min.y) < 0.02, 'the wheels are on the ground, not in it or over it')
  assert.ok(Math.abs(size.max.x - size.min.x - 2 * HALF_SPAN) < 0.3, 'the span of the real wing')
  assert.ok(size.max.y > 2.2 && size.max.y < 3.2, 'the wing is over head height, on its mast')
  // the nose of the wing is towards -z, ahead of the wheels
  assert.ok(size.min.z < -1.3)
})

test('the same number gives the same aircraft, and the next a different one', () => {
  assert.equal(colours(parkedFlexwing(3)), colours(parkedFlexwing(3)))
  assert.notEqual(colours(parkedFlexwing(3)), colours(parkedFlexwing(4)))
  // any whole number will do, below nought as well
  assert.equal(colours(parkedFlexwing(-1)), colours(parkedFlexwing(7)))
})
