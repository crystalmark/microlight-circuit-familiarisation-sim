// Screenshots for showing what is wrong: the parts that need no browser and no graphics, so
// that the dev server (vite.config.ts) and the tests can use them too.
//
// A screenshot is the picture the pilot was looking at and a note of where they were when
// it was taken, so that whoever looks at it afterwards can go and stand in the same place.
// The pictures show Esri's photos or Google's tiles, so the folder they go in is kept out
// of git.

/** What is noted with each picture. Positions are metres east and north of the pack's centre. */
export interface ShotInfo {
  airfield: string
  /** Which ground was showing. */
  ground: 'own' | 'google'
  /** Taken in the headset or on the page. */
  view: 'headset' | 'page'
  /** Where the aircraft was: east, north, and height above sea level, metres. */
  at: [number, number, number]
  /** The same place on the National Grid, metres. */
  bng: [number, number]
  /** Height of the wheels above the ground, feet. */
  aglFt: number
  /** Which way the aircraft pointed, degrees from grid north. */
  headingDeg: number
  /** Where the pilot's eyes were: east, north, height above sea level, metres. */
  eye: [number, number, number]
  /** Which way they were looking, degrees from grid north, and how far above the horizon. */
  lookDeg: number
  lookUpDeg: number
  /** Frames a second at the time. */
  fps: number
  /** Whatever the page's address said after the question mark: the options the sim was run with. */
  options: string
  /** The read-out's own line about the ground: tiles loaded, memory, triangles. */
  status: string
}

/** The biggest picture that is accepted, bytes. */
export const SHOT_MAX_BYTES = 4 * 1024 * 1024
/** No more than this many are kept: after that the oldest have to be cleared out by hand. */
export const SHOT_MAX_KEPT = 400

const number = (v: unknown, least: number, most: number): number => {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.round(Math.min(most, Math.max(least, n)) * 10) / 10
}
const numbers = <T extends number[]>(v: unknown, length: number, most: number): T =>
  Array.from({ length }, (_, i) => number(Array.isArray(v) ? v[i] : undefined, -most, most)) as T
/** Plain text of a sensible length: nothing that could be taken for anything else. */
const text = (v: unknown, most: number): string => String(v ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, most)

/**
 * What came with a picture, put into shape: every figure a real number within reason, every
 * piece of text short and plain. Anything else that was sent is dropped. Throws if it does
 * not say which airfield.
 */
export function tidyShotInfo(raw: unknown): ShotInfo {
  const r = (raw ?? {}) as Record<string, unknown>
  const airfield = String(r.airfield ?? '')
  if (!/^[a-z0-9-]{1,40}$/.test(airfield)) throw new Error('which airfield?')
  return {
    airfield,
    ground: r.ground === 'google' ? 'google' : 'own',
    view: r.view === 'headset' ? 'headset' : 'page',
    at: numbers(r.at, 3, 100000),
    bng: numbers(r.bng, 2, 2000000),
    aglFt: number(r.aglFt, -1000, 100000),
    headingDeg: number(r.headingDeg, 0, 360),
    eye: numbers(r.eye, 3, 100000),
    lookDeg: number(r.lookDeg, 0, 360),
    lookUpDeg: number(r.lookUpDeg, -90, 90),
    fps: number(r.fps, 0, 1000),
    options: text(r.options, 300),
    status: text(r.status, 200),
  }
}

/** True for the start of a JPEG picture. */
export const isJpeg = (bytes: Uint8Array): boolean => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff

/**
 * True for an address on this machine or on the home network round it, which is where the
 * headset is. A screenshot is taken from nowhere else.
 */
export function isNearby(address: string): boolean {
  const a = address.replace(/^::ffff:/, '').replace(/%.*$/, '').toLowerCase()
  if (a === '::1' || a.startsWith('fe80:') || /^f[cd][0-9a-f]{2}:/.test(a)) return true
  const parts = a.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false
  const [p, q] = parts
  return p === 127 || p === 10 || (p === 192 && q === 168) || (p === 172 && q >= 16 && q <= 31) || (p === 169 && q === 254)
}

/** The name a picture is kept under: when it was taken, by the computer's own clock, and where. */
export function shotName(when: Date, airfield: string): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`
  return `${day}_${two(when.getHours())}-${two(when.getMinutes())}-${two(when.getSeconds())}_${airfield}`
}
