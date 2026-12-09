// Checks on the airfield files themselves: that each airfield's own circuits go the way they
// say, end lined up with the runway, and that the places not to fly over are well formed.
// Run: npm test
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { circuitPath, directions, type Pattern } from '../src/circuit.ts'

type Point = [number, number]
interface Airfield {
  id: string
  runways: { name: string; widthM?: number; endsBng: [Point, Point]; circuit?: { heightFt: number; hand: Record<string, 'left' | 'right'> }; emergencyOnly?: boolean }[]
  patterns?: { runway: string; hand: 'left' | 'right'; heightFt: number; cornersBng: Point[] }[]
  avoidAreas?: { name: string; radiusM: number; pointsBng: Point[] }[]
  radio?: { station: string; frequency: string }
}

const dir = new URL('../airfields/', import.meta.url)
const airfields: Airfield[] = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))

/** Twice the area of a closed shape: positive when it goes round anticlockwise seen from above. */
const turning = (pts: Point[]) => pts.reduce((sum, p, i) => sum + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0)
const bearing = (a: Point, b: Point) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

test("each airfield's own circuits go round the way they say and line up with the runway", () => {
  let checked = 0
  for (const field of airfields) {
    if (!field.patterns) continue
    const patterns: Pattern[] = field.patterns.map((p) => ({ ...p, corners: p.cornersBng }))
    const all = field.runways.filter((r) => !r.emergencyOnly).flatMap((r) => directions({ name: r.name, ends: r.endsBng, circuit: r.circuit }, patterns).map((d) => ({ d, r })))
    for (const p of field.patterns) {
      const mine = all.filter(({ d }) => d.pattern && Number.parseInt(d.number, 10) === Number.parseInt(p.runway, 10))
      assert.ok(mine.length > 0, `${field.id}: no runway ${p.runway} for its circuit`)
      for (const { d, r } of mine) {
        const where = `${field.id} runway ${d.number}`
        assert.equal(d.hand, p.hand, where)
        // the runway's own setting, which the map page shows, must agree
        if (r.circuit) assert.equal(r.circuit.hand[d.number], p.hand, `${where}: the runway's setting and its circuit disagree`)
        // a left-hand circuit goes round anticlockwise
        const round = turning([d.from, d.to, ...p.cornersBng])
        assert.ok(p.hand === 'left' ? round > 0 : round < 0, `${where}: drawn ${round > 0 ? 'left' : 'right'}-hand but called ${p.hand}-hand`)
        // the first corner is ahead of the take-off, the last behind the landing, each within 30 degrees of the runway's line
        const first = p.cornersBng[0]
        const last = p.cornersBng[p.cornersBng.length - 1]
        assert.ok(apart(bearing(d.to, first), d.heading) < 30, `${where}: the climb-out turns ${apart(bearing(d.to, first), d.heading).toFixed(0)} degrees off the runway at once`)
        assert.ok(apart(bearing(last, d.from), d.heading) < 30, `${where}: the final is ${apart(bearing(last, d.from), d.heading).toFixed(0)} degrees off the runway`)
        // and the sim can make a path of it: all real numbers, starting and ending at the runway
        const path = circuitPath(d)
        assert.ok(path.length > 20, where)
        assert.ok(path.every((q) => Number.isFinite(q.e) && Number.isFinite(q.n) && Number.isFinite(q.aal)), `${where}: the path has a gap in it`)
        const top = Math.max(...path.map((q) => q.aal))
        assert.ok(Math.abs(top - p.heightFt * 0.3048) < 5, `${where}: the path tops out at ${(top / 0.3048).toFixed(0)} ft, not ${p.heightFt}`)
        checked++
      }
    }
  }
  console.log(`  ${checked} runway directions with their own circuits`)
  assert.ok(checked >= 4)
})

test('places not to fly over have a name, a size and somewhere to be', () => {
  let areas = 0
  for (const field of airfields) {
    const ends = field.runways.flatMap((r) => r.endsBng)
    const mid: Point = [ends.reduce((s, p) => s + p[0], 0) / ends.length, ends.reduce((s, p) => s + p[1], 0) / ends.length]
    for (const a of field.avoidAreas ?? []) {
      const where = `${field.id}: ${a.name}`
      assert.ok(a.name.length > 2, where)
      assert.ok(a.radiusM >= 50 && a.radiusM <= 2000, where)
      assert.ok(a.pointsBng.length >= 1, where)
      // within 8 km of the runways: further off it is not this airfield's business, and is more likely a slip of the pen
      for (const p of a.pointsBng) assert.ok(Math.hypot(p[0] - mid[0], p[1] - mid[1]) < 8000, `${where} is ${(Math.hypot(p[0] - mid[0], p[1] - mid[1]) / 1000).toFixed(1)} km away`)
      // and not on top of a runway
      for (const r of field.runways) {
        const c: Point = [(r.endsBng[0][0] + r.endsBng[1][0]) / 2, (r.endsBng[0][1] + r.endsBng[1][1]) / 2]
        for (const p of a.pointsBng) assert.ok(Math.hypot(p[0] - c[0], p[1] - c[1]) > a.radiusM, `${where} covers runway ${r.name}`)
      }
      areas++
    }
  }
  console.log(`  ${areas} places`)
})

test('no building that has been found for an airfield stands on one of its runways', () => {
  // Buildings are kept as metres from the centre they were found round. If that and the
  // runways ever part company (Sherburn's were once 512 m out), a hangar lands on a runway.
  const objects = new URL('../objects/', import.meta.url)
  let checked = 0
  for (const field of airfields) {
    const folder = new URL(`${field.id}/`, objects)
    if (!existsSync(new URL('buildings.json', folder))) continue
    const centre: Point = JSON.parse(readFileSync(new URL('meta.json', folder), 'utf8')).centreBng
    const buildings: number[][] = JSON.parse(readFileSync(new URL('buildings.json', folder), 'utf8'))
    for (const r of field.runways) {
      const [a, b] = r.endsBng
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
      for (const [e, n, , , long, wide] of buildings) {
        const de = centre[0] + e - a[0]
        const dn = centre[1] + n - a[1]
        const along = de * u[0] + dn * u[1]
        const off = Math.abs(dn * u[0] - de * u[1])
        assert.ok(!(along > 0 && along < length && off < (r.widthM ?? 10) / 2), `${field.id}: a building ${long} m by ${wide} m stands on runway ${r.name}, ${along.toFixed(0)} m along`)
      }
    }
    checked += buildings.length
  }
  console.log(`  ${checked} buildings`)
  assert.ok(checked > 1000)
})

test('a radio frequency is written as it is said: three figures, a point, three figures', () => {
  for (const field of airfields) if (field.radio) assert.match(field.radio.frequency, /^1[1-3]\d\.\d{3}$/, field.id)
})
