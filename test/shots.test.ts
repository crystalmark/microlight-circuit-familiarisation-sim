// Checks on what the dev server will take as a screenshot: who from, what, and under what name.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isJpeg, isNearby, shotName, tidyShotInfo } from '../src/shots.ts'

test('a screenshot is taken from this machine or the home network, and from nowhere else', () => {
  for (const near of ['127.0.0.1', '::1', '::ffff:192.168.86.40', '192.168.1.7', '10.0.0.12', '172.20.3.4', 'fe80::1c2b:3d4e%en0', 'fd12:3456::1']) assert.ok(isNearby(near), near)
  for (const far of ['8.8.8.8', '172.32.0.1', '193.168.1.1', '2a00:1450:4009::200e', '', 'localhost', '192.168.1', '192.168.1.999']) assert.ok(!isNearby(far), far)
})

test('only a JPEG is kept', () => {
  assert.ok(isJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16])))
  assert.ok(!isJpeg(Uint8Array.from([0x89, 0x50, 0x4e, 0x47])), 'a PNG')
  assert.ok(!isJpeg(new TextEncoder().encode('<script>')))
  assert.ok(!isJpeg(new Uint8Array(0)))
})

test('what comes with a picture is put into shape, and anything else dropped', () => {
  const info = tidyShotInfo({
    airfield: 'rufforth-east',
    ground: 'google',
    view: 'headset',
    at: [309.123, 116.94, 15.93],
    bng: [454453.1, 451188.9],
    aglFt: 0.2,
    headingDeg: 228.04,
    eye: [309.1, 116.9, 17.2],
    lookDeg: 231.7,
    lookUpDeg: -4.26,
    fps: 71.6,
    options: '?airfield=rufforth-east',
    status: 'Google 3D ground: 264 tiles',
    extra: { anything: 'else' },
  })
  assert.deepEqual(info.at, [309.1, 116.9, 15.9])
  assert.equal(info.ground, 'google')
  assert.equal(info.view, 'headset')
  assert.equal(info.lookUpDeg, -4.3)
  assert.ok(!('extra' in info))
})

test('figures that are not figures and text that is not plain are made harmless', () => {
  const info = tidyShotInfo({ airfield: 'fife', at: ['x', Infinity], headingDeg: 9999, fps: 'fast', options: 'a\nb<\u0000>' + 'z'.repeat(500), ground: '../etc', view: 7 })
  assert.deepEqual(info.at, [0, 0, 0])
  assert.equal(info.headingDeg, 360)
  assert.equal(info.fps, 0)
  assert.equal(info.ground, 'own')
  assert.equal(info.view, 'page')
  assert.equal(info.options.length, 300)
  assert.ok(!/[\n\u0000]/.test(info.options))
})

test('a picture that does not say which airfield, or names one oddly, is refused', () => {
  assert.throws(() => tidyShotInfo({}))
  assert.throws(() => tidyShotInfo({ airfield: '../../etc/passwd' }))
  assert.throws(() => tidyShotInfo({ airfield: 'Fife Airport' }))
  assert.throws(() => tidyShotInfo(null))
})

test('a picture is named by when it was taken and where', () => {
  assert.equal(shotName(new Date(2026, 11, 4, 9, 5, 7), 'fife'), '2026-12-04_09-05-07_fife')
})
