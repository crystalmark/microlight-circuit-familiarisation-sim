// The ground is a set of square grids of heights, one inside the next, each four times as
// wide as the one inside it and as many times coarser. Where one meets the next, the finer
// has to come to the coarser one's surface exactly, or there is a crack to see through.

import { gridHeight, type HeightGrid } from './runwayGround.ts'

export interface Ring extends HeightGrid {
  size: number
}

/** One ring's heights as the pack holds them: `grid` points a side, as whole numbers to be scaled. */
export interface RingHeights {
  size: number
  grid: number
  heightMin: number
  heightScale: number
}

/** A ring from the pack's numbers, taking every `decimate`th point each way. */
export function makeRing(r: RingHeights, raw: Uint16Array, decimate: number): Ring {
  const n = (r.grid - 1) / decimate + 1
  const h = new Float32Array(n * n)
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      h[row * n + col] = r.heightMin + raw[row * decimate * r.grid + col * decimate] * r.heightScale
    }
  }
  return { size: r.size, half: r.size / 2, n, cell: r.size / (n - 1), h }
}

/** The finer ring is brought to the coarser one's surface over this many of the coarser one's cells. */
export const JOIN_CELLS = 3

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/**
 * Make a ring's outer edge follow the coarser ring round it, so there are no cracks.
 *
 * Only the outermost row used to be moved, all the way, and the row next to it not at all.
 * The coarser ring knows nothing of what lies between its points, so the two differ: by a
 * few centimetres on a level airfield, by metres on a hillside, and by more at the
 * headset's quality, where every ring keeps only every other point. All of that difference
 * was packed into the one outermost cell: at Crosland Moor a step of 2.6 m in 4 m, half a
 * kilometre out, and 8.9 m at two kilometres. It showed as a crease running round the
 * airfield. Now the difference is taken up gradually over a band a few of the coarser
 * cells wide: all of it at the edge, so the two still meet exactly, and none at the
 * band's inner side.
 */
export function stitch(inner: Ring, outer: HeightGrid) {
  const n = inner.n
  const band = Math.max(1, Math.min(Math.floor((n - 1) / 4), Math.round((JOIN_CELLS * outer.cell) / inner.cell)))
  for (let row = 0; row < n; row++) {
    const fromRowEdge = Math.min(row, n - 1 - row)
    for (let col = 0; col < n; col++) {
      const from = Math.min(fromRowEdge, col, n - 1 - col)
      if (from >= band) {
        // straight to the far side of the middle, which is left as it is
        if (fromRowEdge >= band) col = Math.max(col, n - 1 - band)
        continue
      }
      const share = ease(1 - from / band)
      const i = row * n + col
      const there = gridHeight(outer, -inner.half + col * inner.cell, inner.half - row * inner.cell)
      inner.h[i] += (there - inner.h[i]) * share
    }
  }
}
