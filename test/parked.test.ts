// Checks on the aircraft parked beside a strip: that each stands on its wheels, is the size
// of the real thing, that the same number always gives the same aircraft, and that an
// airfield's file can say how one looks.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { parkedFlexwing, parkedThreeAxis } from '../src/parked.ts'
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

test('an airfield can say how a parked flexwing looks', () => {
  const plain = colours(parkedFlexwing(2))
  const own = colours(parkedFlexwing(2, { top: '#f4f4f0', edge: '#f4f4f0', under: '#a4dd2c', pod: '#d3262c' }))
  assert.notEqual(own, plain)
  for (const hex of [0xa4dd2c, 0xd3262c]) assert.ok(own.split(',').includes(String(hex)), 'the colours asked for are worn')
  // a colour that is not one is passed over, not drawn black
  assert.equal(colours(parkedFlexwing(2, { pod: 'red' })), plain)
  // a cover is one more thing to draw
  const count = (craft: THREE.Group) => {
    let n = 0
    craft.traverse((o) => void ((o as THREE.Mesh).isMesh && n++))
    return n
  }
  assert.equal(count(parkedFlexwing(2, { cover: '#17191c' })), count(parkedFlexwing(2)) + 1)
  // so are a faired mast and tip fins, and neither puts anything under the ground or wider than the wing
  const dressed = parkedFlexwing(2, { mast: '#f0b61a', fins: '#f4f4f0' })
  assert.equal(count(dressed), count(parkedFlexwing(2)) + 2)
  dressed.updateMatrixWorld(true)
  const size = new THREE.Box3().setFromObject(dressed)
  assert.ok(Math.abs(size.min.y) < 0.02 && size.max.x - size.min.x < 2 * HALF_SPAN + 0.3)
})

test('a wing parked tip-down rests that tip just clear of the ground', () => {
  for (const side of ['left', 'right'] as const) {
    const craft = parkedFlexwing(1, { tipDown: side })
    craft.updateMatrixWorld(true)
    // the sail is the one mesh with a colour for each of its three parts
    let sail: THREE.Mesh | null = null
    craft.traverse((o) => {
      if (Array.isArray((o as THREE.Mesh).material)) sail = o as THREE.Mesh
    })
    const size = new THREE.Box3().setFromObject(sail!)
    assert.ok(size.min.y > 0.05 && size.min.y < 0.25, `the low tip is ${size.min.y.toFixed(2)} m up`)
    assert.ok(size.max.y > 3.5, 'and the other is well up in the air')
    // the pilot's left is -x: the nose is towards -z
    const tip = new THREE.Vector3()
    const at = sail!.geometry.attributes.position
    let low = Infinity
    for (let i = 0; i < at.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(sail!.matrixWorld)
      if (p.y < low) {
        low = p.y
        tip.copy(p)
      }
    }
    assert.equal(Math.sign(tip.x), side === 'left' ? -1 : 1)
  }
})

test('a parked three-axis stands on its wheels with its wing over the cabin', () => {
  const craft = parkedThreeAxis({ pod: '#f1ead6' })
  craft.updateMatrixWorld(true)
  const size = new THREE.Box3().setFromObject(craft)
  console.log(`  ${(size.max.x - size.min.x).toFixed(1)} m across, ${(size.max.z - size.min.z).toFixed(1)} m long, ${size.max.y.toFixed(1)} m high, lowest point ${size.min.y.toFixed(2)} m`)
  assert.ok(Math.abs(size.min.y) < 0.02, 'the wheels are on the ground')
  assert.ok(size.max.x - size.min.x > 9 && size.max.x - size.min.x < 10, 'a microlight wing')
  assert.ok(size.max.z - size.min.z > 5.5 && size.max.z - size.min.z < 7)
  assert.ok(colours(craft).split(',').includes(String(0xf1ead6)))
})
