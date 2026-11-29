// Checks on the low cloud: how much there is, that it drifts with the wind, and that the
// view whites out inside it. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { Clouds } from '../src/clouds.ts'

/** Where each puff has been put, as [x, y, z] in the world's axes. */
const places = (clouds: Clouds): number[][] => {
  const flat = Array.from((clouds as unknown as { places: THREE.BufferAttribute }).places.array as Float32Array)
  const count = (clouds.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount
  return Array.from({ length: count }, (_, i) => flat.slice(i * 3, i * 3 + 3))
}

test('cloud: none by default, more for each step of cover, and always the same sky for the same cover', () => {
  const clouds = new Clouds()
  assert.equal(clouds.mesh.visible, false)
  const counts = (['few', 'scattered', 'broken'] as const).map((cover) => {
    clouds.setCover(cover)
    clouds.update(0.1, { e: 0, n: 0 }, new THREE.Vector3(0, 0, 0))
    return places(clouds).length
  })
  console.log(`  puffs for few, scattered and broken: ${counts.join(', ')}`)
  assert.ok(counts[0] > 0 && counts[1] > counts[0] && counts[2] > counts[1])
  const again = new Clouds()
  again.setCover('broken')
  again.update(0.1, { e: 0, n: 0 }, new THREE.Vector3(0, 0, 0))
  assert.deepEqual(places(again), places(clouds))
  clouds.setCover('none')
  assert.equal(clouds.mesh.visible, false)
})

test('cloud: sits at the level it is given, stays round the aircraft, and drifts with the wind', () => {
  const clouds = new Clouds()
  clouds.setCover('scattered')
  clouds.setLevel(300)
  const eye = new THREE.Vector3(5000, 100, -2000)
  clouds.update(0.1, { e: 0, n: 0 }, eye)
  const before = places(clouds)
  for (const [x, y, z] of before) {
    assert.ok(Math.abs(y - 300) < 60, 'within 60 m of the level')
    assert.ok(Math.abs(x - eye.x) <= 3000.5 && Math.abs(z - eye.z) <= 3000.5, 'within the square round the aircraft')
  }
  // ten seconds of a wind blowing to the east at 5 m/s and to the north at 2
  for (let i = 0; i < 100; i++) clouds.update(0.1, { e: 5, n: 2 }, eye)
  const after = places(clouds)
  const moved = after.map((p, i) => [p[0] - before[i][0], p[2] - before[i][2]]).filter(([dx, dz]) => Math.abs(dx) < 1000 && Math.abs(dz) < 1000)
  assert.ok(moved.length > after.length * 0.9, 'all but any that went round the edge')
  for (const [dx, dz] of moved) {
    assert.ok(Math.abs(dx - 50) < 0.1, '50 m to the east')
    assert.ok(Math.abs(dz + 20) < 0.1, '20 m to the north, which is towards -z')
  }
})

test('cloud: clear air outside, white inside, and it comes and goes over a moment', () => {
  const clouds = new Clouds()
  clouds.setCover('scattered')
  clouds.setLevel(300)
  // well above the layer: clear
  const eye = new THREE.Vector3(0, 900, 0)
  for (let i = 0; i < 30; i++) clouds.update(0.1, { e: 0, n: 0 }, eye)
  assert.equal(clouds.veil, 0)
  // into the middle of a puff
  const [x, y, z] = places(clouds)[0]
  eye.set(x, y, z)
  clouds.update(0.1, { e: 0, n: 0 }, eye)
  assert.ok(clouds.veil > 0 && clouds.veil < 0.5, 'it does not snap to white')
  for (let i = 0; i < 30; i++) clouds.update(0.1, { e: 0, n: 0 }, eye)
  console.log(`  in the middle of a puff the view is ${Math.round(clouds.veil * 100)}% whited out`)
  assert.ok(clouds.veil > 0.95)
  // and out the top again
  eye.y = 900
  for (let i = 0; i < 30; i++) clouds.update(0.1, { e: 0, n: 0 }, eye)
  assert.ok(clouds.veil < 0.01)
})
