// Checks on how one ring of ground is joined to the coarser one round it. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JOIN_CELLS, makeRing, stitch, type Ring } from '../src/rings.ts'
import { gridHeight } from '../src/runwayGround.ts'

// rolling ground with something sharper on it that a coarse grid cannot hold
const land = (e: number, n: number) => 100 + 30 * Math.sin(e / 300) * Math.cos(n / 260) + 4 * Math.sin(e / 6.5) * Math.sin(n / 5.5)

function ring(size: number, points: number): Ring {
  const n = points
  const cell = size / (n - 1)
  const h = new Float32Array(n * n)
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) h[row * n + col] = land(-size / 2 + col * cell, size / 2 - row * cell)
  return { size, half: size / 2, n, cell, h }
}

test('a ring is read from the pack, whole or every other point', () => {
  const raw = Uint16Array.from({ length: 25 }, (_, i) => i * 10)
  const whole = makeRing({ size: 400, grid: 5, heightMin: 50, heightScale: 0.1 }, raw, 1)
  assert.deepEqual([whole.n, whole.cell, whole.half], [5, 100, 200])
  assert.ok(Math.abs(whole.h[6] - 56) < 1e-4)
  const half = makeRing({ size: 400, grid: 5, heightMin: 50, heightScale: 0.1 }, raw, 2)
  assert.deepEqual([half.n, half.cell], [3, 200])
  assert.ok(Math.abs(half.h[4] - whole.h[12]) < 1e-6, 'the middle point is the same point')
})

test('where two rings meet there is no gap, and the difference is taken up gradually, not in one cell', () => {
  // as the headset has them: 4 m cells inside 16 m cells
  const inner = ring(1024, 257)
  const outer = ring(4096, 257)
  const before = inner.h.slice()
  stitch(inner, outer)
  const n = inner.n
  const band = (JOIN_CELLS * outer.cell) / inner.cell
  let gap = 0
  let edgeMove = 0
  let worstShare = 0
  let touchedInside = 0
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col
      const from = Math.min(row, col, n - 1 - row, n - 1 - col)
      const there = gridHeight(outer, -inner.half + col * inner.cell, inner.half - row * inner.cell)
      const moved = inner.h[i] - before[i]
      if (from === 0) {
        gap = Math.max(gap, Math.abs(inner.h[i] - there))
        edgeMove = Math.max(edgeMove, Math.abs(moved))
      } else if (from >= band) {
        touchedInside = Math.max(touchedInside, Math.abs(moved))
      } else if (Math.abs(there - before[i]) > 0.5) {
        // how much of the way to the coarser ring this point was taken; and its neighbour one further in
        const share = moved / (there - before[i])
        const inward = row === from ? i + n : row === n - 1 - from ? i - n : col === from ? i + 1 : i - 1
        const [r2, c2] = [Math.floor(inward / n), inward % n]
        const there2 = gridHeight(outer, -inner.half + c2 * inner.cell, inner.half - r2 * inner.cell)
        const share2 = Math.abs(there2 - before[inward]) > 0.5 ? (inner.h[inward] - before[inward]) / (there2 - before[inward]) : share
        worstShare = Math.max(worstShare, Math.abs(share - share2))
      }
    }
  }
  console.log(`  the edge is moved up to ${edgeMove.toFixed(2)} m to meet the coarser ring; no cell takes more than ${(worstShare * 100).toFixed(0)}% of that (it was 100% in the outermost)`)
  assert.ok(gap < 1e-4, 'the edge lies exactly on the coarser ring')
  assert.ok(edgeMove > 2, 'and there was a real difference to take up')
  assert.ok(worstShare < 0.15)
  assert.equal(touchedInside, 0, 'inside the band nothing is changed: the airfield itself is as surveyed')
})
