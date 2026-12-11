// Checks that the pictures a frame needs are sent to the graphics chip before the frame is
// begun, and only when they are new or have been redrawn.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { EarlyTextures } from '../src/earlyTextures.ts'

const picture = () => {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1)
  texture.needsUpdate = true
  return texture
}
const sender = () => {
  const got: THREE.Texture[] = []
  return { got, initTexture: (t: THREE.Texture) => void got.push(t) }
}

test('a picture is sent once, and again each time it is redrawn', () => {
  const scene = new THREE.Scene()
  const map = picture()
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map })))
  const early = new EarlyTextures()
  const to = sender()
  assert.equal(early.send(to, scene), 1)
  assert.equal(early.send(to, scene), 0)
  map.needsUpdate = true
  assert.equal(early.send(to, scene), 1)
  assert.deepEqual(to.got, [map, map])
})

test('pictures handed to a shader are found, and one shared by two things is sent once', () => {
  const scene = new THREE.Scene()
  const map = picture()
  const lettering = picture()
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ uniforms: { uMap: { value: map }, uLettering: { value: lettering }, uScale: { value: 2 } } })))
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), [new THREE.MeshLambertMaterial({ map }), new THREE.MeshLambertMaterial({ alphaMap: lettering })]))
  const to = sender()
  assert.equal(new EarlyTextures().send(to, scene), 2)
})

test('what is hidden is left until it shows, and a picture with nothing in it yet is not sent', () => {
  const scene = new THREE.Scene()
  const group = new THREE.Group()
  const map = picture()
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map })))
  scene.add(group, new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() })))
  group.visible = false
  const early = new EarlyTextures()
  const to = sender()
  assert.equal(early.send(to, scene), 0)
  group.visible = true
  assert.equal(early.send(to, scene), 1)
})
