import { DEFAULT_HEIGHT_FT, circuitPath, directions, type Hand } from './circuit'
import type { BarrierKind, Pack, PackRing } from './scenery'

// Top-down map of a scenery pack for marking what is really on the ground:
// runways, windsocks, and walls, fences and hedges.
// Positions are metres east/north of the pack centre, the same as the sim uses.

type Point = [number, number]
type Tool = 'runways' | 'windsock' | 'barriers'
interface Runway {
  name: string
  widthM: number
  /** hard, short-grass, long-grass or sand */
  surface: string
  /** The circuit, once someone has set it: its height, and which way round when taking off from end A and from end B. */
  circuit: { heightFt: number; hands: [Hand, Hand] } | null
  ends: [Point, Point]
  /** False while the name is still the one worked out from the direction. */
  nameEdited: boolean
}
interface Windsock {
  position: Point
  heightM: number
}
interface Barrier {
  kind: BarrierKind
  heightM: number
  points: Point[]
}

const FT = 3.28084
const KIND: Record<BarrierKind, { label: string; heightM: number; colour: string; dash: number[] }> = {
  wall: { label: 'Wall', heightM: 1.3, colour: '#e6dfd2', dash: [] },
  fence: { label: 'Fence', heightM: 1.2, colour: '#ffb347', dash: [7, 5] },
  hedge: { label: 'Hedge', heightM: 2, colour: '#6fdc6f', dash: [] },
}
const HINTS: Record<Tool, string> = {
  runways: 'Click the map to put a runway end there, or drag an end.',
  windsock: 'Click the map where the windsock stands, or drag it.',
  barriers: 'Pick wall, fence or hedge, then click along its line on the map. Drag any point to adjust it.',
}
/** What each tool shows when nothing can be changed (see `maySave`). */
const LOOKS: Record<Tool, string> = {
  runways: 'Tap a runway end to see that runway.',
  windsock: 'Where the windsocks stand.',
  barriers: 'The walls, fences and hedges drawn so far.',
}

const id = new URLSearchParams(location.search).get('airfield') ?? 'oxenhope'
const base = `/scenery/${id}`
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T

const canvas = $<HTMLCanvasElement>('#map')
const ctx = canvas.getContext('2d')!

/** Degrees clockwise from north, going from a to b. */
const bearing = (a: Point, b: Point) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360
const number = (deg: number) => String(Math.round(deg / 10) % 36 || 36).padStart(2, '0')
const deg = (d: number) => `${String(Math.round(d) % 360).padStart(3, '0')}°`
const autoName = (ends: [Point, Point]) => {
  const ab = bearing(ends[0], ends[1])
  return [number(ab), number((ab + 180) % 360)].sort().join('/')
}
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const lineLength = (points: Point[]) => points.slice(1).reduce((sum, p, i) => sum + dist(p, points[i]), 0)

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`could not load ${url}`))
    img.src = url
  })
}

/** Ground height lookup straight from a ring's height grid. */
async function loadHeights(ring: PackRing) {
  const raw = new Uint16Array(await (await fetch(`${base}/${ring.heights}`)).arrayBuffer())
  const n = ring.grid
  const half = ring.size / 2
  const cell = ring.size / (n - 1)
  return {
    half,
    at(e: number, north: number): number {
      const x = Math.min(n - 1.001, Math.max(0, (e + half) / cell))
      const y = Math.min(n - 1.001, Math.max(0, (half - north) / cell))
      const c = Math.floor(x)
      const r = Math.floor(y)
      const h = (row: number, col: number) => ring.heightMin + raw[row * n + col] * ring.heightScale
      const top = h(r, c) + (h(r, c + 1) - h(r, c)) * (x - c)
      const bottom = h(r + 1, c) + (h(r + 1, c + 1) - h(r + 1, c)) * (x - c)
      return top + (bottom - top) * (y - r)
    },
  }
}

/**
 * Whether this browser may save. The dev server only takes a save from a browser on the
 * computer it runs on (see `airfieldApi` in vite.config.ts), so anywhere else, the headset
 * above all, the page is view-only from the start: an hour's careful editing there used to
 * end in "Not saved". No answer, or a server that knows nothing of saving, is a no as well.
 */
async function maySave(): Promise<boolean> {
  try {
    const res = await fetch(`/api/airfields/${id}`, { cache: 'no-store' })
    return res.ok && (await res.json()).canSave === true
  } catch {
    return false
  }
}

async function main() {
  // `?view=1` shows the page view-only anywhere, to see what the headset gets
  const canEdit = new URLSearchParams(location.search).get('view') !== '1' && (await maySave())
  document.body.classList.toggle('view-only', !canEdit)
  $('#viewOnly').hidden = canEdit
  const pack: Pack = await (await fetch(`${base}/pack.json`)).json()
  const [photos, heights] = await Promise.all([
    Promise.all([loadImage(`${base}/${pack.rings[0].photo}`), loadImage(`${base}/${pack.rings[1].photo}`)]),
    Promise.all([loadHeights(pack.rings[0]), loadHeights(pack.rings[1])]),
  ])
  const groundHeight = (p: Point) => {
    const ring = Math.abs(p[0]) <= heights[0].half && Math.abs(p[1]) <= heights[0].half ? heights[0] : heights[1]
    return ring.at(p[0], p[1])
  }

  // ---- what is being edited
  const runways: Runway[] = pack.runways.map((r) => {
    const ends: [Point, Point] = [[...r.ends[0]], [...r.ends[1]]]
    const dirs = directions({ name: r.name, ends, circuit: r.circuit })
    const circuit = r.circuit ? { heightFt: dirs[0].heightFt, hands: [dirs[0].hand, dirs[1].hand] as [Hand, Hand] } : null
    return { name: r.name, widthM: r.widthM, surface: r.surface ?? 'long-grass', circuit, ends, nameEdited: r.name !== autoName(ends) }
  })
  if (!runways.length) runways.push({ name: '09/27', widthM: 15, surface: 'short-grass', circuit: null, ends: [[-150, 0], [150, 0]], nameEdited: false })
  const windsocks: Windsock[] = (pack.windsocks ?? []).map((w) => ({ position: [...w.position], heightM: w.heightM }))
  const barriers: Barrier[] = (pack.barriers ?? []).map((b) => ({ ...b, points: b.points.map((p) => [...p] as Point) }))

  let tool: Tool = 'runways'
  let current = 0 // the runway being edited
  let active = 0 // which of its ends the next click moves
  let sock = 0 // the windsock being edited
  let line = -1 // the wall, fence or hedge being edited
  let drawing = false // true while clicks add points to that line

  // the sim starts at whichever runway end is nearest to where it starts now
  const start = { runway: 0, end: 0 }
  let best = Infinity
  runways.forEach((r, i) =>
    r.ends.forEach((p, e) => {
      if (dist(p, pack.start.position) < best) {
        best = dist(p, pack.start.position)
        start.runway = i
        start.end = e
      }
    }),
  )

  const nameInput = $<HTMLInputElement>('#name')
  const widthInput = $<HTMLInputElement>('#width')
  const surfaceInput = $<HTMLSelectElement>('#surface')
  const circuitHeightInput = $<HTMLInputElement>('#circuitHeight')
  const handInputs = [$<HTMLSelectElement>('#handA'), $<HTMLSelectElement>('#handB')]
  /** A runway's two directions with its circuit as set here (or the usual one, if it has not been). */
  const directionsOf = (r: Runway) => {
    // the airfield's own published circuit, where it has one, comes before anything set here
    const plain = directions({ name: r.name, ends: r.ends }, pack.patterns)
    return plain.map((d, i) => (d.pattern ? d : r.circuit ? { ...d, hand: r.circuit.hands[i], heightFt: r.circuit.heightFt, assumed: false } : d))
  }
  const sockHeight = $<HTMLInputElement>('#sockHeight')
  const lineKind = $<HTMLSelectElement>('#lineKind')
  const lineHeight = $<HTMLInputElement>('#lineHeight')
  $('#title').textContent = `${pack.name}: airfield map`
  $<HTMLAnchorElement>('#fly').href = `/?airfield=${id}`

  // view: which point is at the middle of the canvas, and how many screen pixels to a metre
  const view = { e: (runways[0].ends[0][0] + runways[0].ends[1][0]) / 2, n: (runways[0].ends[0][1] + runways[0].ends[1][1]) / 2, scale: 1.2 }
  const toScreen = (p: Point): Point => [
    canvas.clientWidth / 2 + (p[0] - view.e) * view.scale,
    canvas.clientHeight / 2 - (p[1] - view.n) * view.scale,
  ]
  const toWorld = (x: number, y: number): Point => [
    view.e + (x - canvas.clientWidth / 2) / view.scale,
    view.n - (y - canvas.clientHeight / 2) / view.scale,
  ]

  // ---- drawing the map
  function drawRunway(i: number) {
    const r = runways[i]
    const mine = tool === 'runways' && i === current
    const [a, b] = [toScreen(r.ends[0]), toScreen(r.ends[1])]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const ux = (b[0] - a[0]) / len
    const uy = (b[1] - a[1]) / len
    const halfW = (r.widthM / 2) * view.scale

    // a strip of the runway's width between its two ends
    ctx.beginPath()
    ctx.moveTo(a[0] - uy * halfW, a[1] + ux * halfW)
    ctx.lineTo(b[0] - uy * halfW, b[1] + ux * halfW)
    ctx.lineTo(b[0] + uy * halfW, b[1] - ux * halfW)
    ctx.lineTo(a[0] + uy * halfW, a[1] - ux * halfW)
    ctx.closePath()
    ctx.fillStyle = mine ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.08)'
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = mine ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 255, 255, 0.55)'
    ctx.stroke()

    // the selected runway's two circuits, one colour each
    if (mine) {
      directionsOf(r).forEach((d, k) => {
        ctx.beginPath()
        circuitPath(d).forEach((p, j) => {
          const [x, y] = toScreen([p.e, p.n])
          if (j === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.setLineDash([8, 6])
        ctx.lineWidth = 1.5
        ctx.strokeStyle = k === 0 ? 'rgba(120, 220, 255, 0.9)' : 'rgba(255, 200, 110, 0.9)'
        ctx.stroke()
        ctx.setLineDash([])
      })
    }

    // arrow: the take-off direction, on the runway the sim starts from
    if (i === start.runway) {
      const dir = start.end === 0 ? 1 : -1
      const s = start.end === 0 ? a : b
      const reach = Math.min(60, len * 0.4)
      const tip: Point = [s[0] + ux * dir * reach, s[1] + uy * dir * reach]
      ctx.strokeStyle = ctx.fillStyle = '#4ad66d'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(s[0], s[1])
      ctx.lineTo(tip[0], tip[1])
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(tip[0] + ux * dir * 10, tip[1] + uy * dir * 10)
      ctx.lineTo(tip[0] - uy * 7, tip[1] + ux * 7)
      ctx.lineTo(tip[0] + uy * 7, tip[1] - ux * 7)
      ctx.closePath()
      ctx.fill()
    }

    // name, beside the middle of the strip
    label(r.name, (a[0] + b[0]) / 2 - uy * (halfW + 14), (a[1] + b[1]) / 2 + ux * (halfW + 14), mine)

    // the two ends: only handles while the runway tool is in use
    if (tool !== 'runways') return
    ;[a, b].forEach((p, e) => {
      ctx.beginPath()
      ctx.arc(p[0], p[1], mine ? 11 : 8, 0, Math.PI * 2)
      ctx.fillStyle = mine && e === active ? '#ffd23f' : mine ? '#ffffff' : 'rgba(255, 255, 255, 0.7)'
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = '#14181c'
      ctx.stroke()
      ctx.fillStyle = '#14181c'
      ctx.font = `700 ${mine ? 13 : 10}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('AB'[e], p[0], p[1] + 0.5)
    })
  }

  function label(text: string, x: number, y: number, strong: boolean) {
    ctx.font = '600 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(20, 24, 28, 0.85)'
    ctx.strokeText(text, x, y)
    ctx.fillStyle = strong ? '#ffffff' : 'rgba(255, 255, 255, 0.75)'
    ctx.fillText(text, x, y)
  }

  function drawBarrier(i: number) {
    const b = barriers[i]
    if (!b.points.length) return
    const mine = tool === 'barriers' && i === line
    const style = KIND[b.kind]
    const pts = b.points.map(toScreen)
    for (const pass of [0, 1]) {
      // dark underlay first, so the line shows against any ground
      ctx.beginPath()
      pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
      ctx.setLineDash(pass ? style.dash : [])
      ctx.lineWidth = (mine ? 4 : 2.5) + (pass ? 0 : 3)
      ctx.strokeStyle = pass ? style.colour : 'rgba(20, 24, 28, 0.7)'
      ctx.stroke()
    }
    ctx.setLineDash([])
    if (tool !== 'barriers') return
    pts.forEach((p) => {
      ctx.beginPath()
      ctx.arc(p[0], p[1], mine ? 6 : 3.5, 0, Math.PI * 2)
      ctx.fillStyle = mine ? '#ffd23f' : style.colour
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = '#14181c'
      ctx.stroke()
    })
  }

  function drawSock(i: number) {
    const mine = tool === 'windsock' && i === sock
    const [x, y] = toScreen(windsocks[i].position)
    ctx.beginPath()
    ctx.arc(x, y, mine ? 12 : 9, 0, Math.PI * 2)
    ctx.fillStyle = mine ? '#ffd23f' : '#ffffff'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#14181c'
    ctx.stroke()
    // a little orange sock
    ctx.beginPath()
    ctx.moveTo(x - 6, y - 4)
    ctx.lineTo(x + 7, y - 1.5)
    ctx.lineTo(x + 7, y + 1.5)
    ctx.lineTo(x - 6, y + 4)
    ctx.closePath()
    ctx.fillStyle = '#ff6a13'
    ctx.fill()
    label('Windsock', x, y + 22, mine)
  }

  function draw() {
    const dpr = devicePixelRatio || 1
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#14181c'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingQuality = 'high'
    // wider photo underneath, detailed one on top
    for (const i of [1, 0]) {
      const half = pack.rings[i].size / 2
      const [x0, y0] = toScreen([-half, half])
      ctx.drawImage(photos[i], x0, y0, half * 2 * view.scale, half * 2 * view.scale)
    }

    // places not to fly over, from the airfield's file: red patches, each with its name
    ctx.lineCap = ctx.lineJoin = 'round'
    for (const area of pack.avoidAreas ?? []) {
      const pts = area.points.map(toScreen)
      const r = Math.max(3, area.radiusM * view.scale)
      ctx.fillStyle = ctx.strokeStyle = 'rgba(235, 60, 40, 0.35)'
      ctx.beginPath()
      if (pts.length === 1) {
        ctx.arc(pts[0][0], pts[0][1], r, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.lineWidth = 2 * r
        ctx.moveTo(pts[0][0], pts[0][1])
        for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1])
        ctx.stroke()
      }
      if (r > 12) label(area.name, pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length, false)
    }
    ctx.lineCap = 'butt'
    ctx.lineJoin = 'miter'

    // whatever is being edited goes on top
    const last = <T>(n: number, pick: number) => [...Array(n).keys()].sort((a, b) => Number(a === pick) - Number(b === pick)) as T[]
    for (const i of last<number>(runways.length, current)) drawRunway(i)
    for (const i of last<number>(barriers.length, line)) drawBarrier(i)
    for (const i of last<number>(windsocks.length, sock)) drawSock(i)

    // scale bar and north
    const barM = [1000, 500, 200, 100, 50, 20, 10].find((m) => m * view.scale < 160) ?? 10
    ctx.fillStyle = 'rgba(20, 24, 28, 0.75)'
    ctx.fillRect(12, h - 44, barM * view.scale + 20, 32)
    ctx.fillStyle = '#fff'
    ctx.fillRect(22, h - 22, barM * view.scale, 3)
    ctx.font = '12px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(`${barM} m   north is up`, 22, h - 28)
  }

  // ---- side panel
  function listButtons(host: HTMLElement, labels: string[], picked: number, onPick: (i: number) => void) {
    host.replaceChildren(
      ...labels.map((text, i) => {
        const b = document.createElement('button')
        b.textContent = text
        b.classList.toggle('active', i === picked)
        b.addEventListener('click', () => onPick(i))
        return b
      }),
    )
  }

  function refreshRunways() {
    const r = runways[current]
    if (!r.nameEdited) r.name = autoName(r.ends)
    const length = dist(r.ends[0], r.ends[1])
    const ab = bearing(r.ends[0], r.ends[1])
    const ba = (ab + 180) % 360
    const hA = groundHeight(r.ends[0])
    const hB = groundHeight(r.ends[1])
    $('#current').textContent = `Runway ${r.name}`
    if (document.activeElement !== nameInput) nameInput.value = r.name
    if (document.activeElement !== widthInput) widthInput.value = String(r.widthM)
    surfaceInput.value = r.surface
    const dirs = directionsOf(r)
    if (document.activeElement !== circuitHeightInput) circuitHeightInput.value = String(dirs[0].heightFt)
    dirs.forEach((d, i) => {
      $(i === 0 ? '#handALabel' : '#handBLabel').textContent = `Circuit for runway ${d.number}`
      handInputs[i].value = d.hand
    })
    $('#circuitNote').textContent = r.circuit ? '' : `Not set yet: the sim assumes left-hand at ${DEFAULT_HEIGHT_FT.toLocaleString('en-GB')} ft. Change either to set it.`
    $('#length').textContent = `${length.toFixed(0)} m (${(length * FT).toFixed(0)} ft)`
    // the runway's own numbers, which need not be what its bearing would give today: an old
    // airfield keeps the numbers it was painted with, though magnetic north has moved since
    $('#dirAB').textContent = `${deg(ab)}  runway ${dirs[0].number}`
    $('#dirBA').textContent = `${deg(ba)}  runway ${dirs[1].number}`
    $('#heightA').textContent = `${(hA * FT).toFixed(0)} ft`
    $('#heightB').textContent = `${(hB * FT).toFixed(0)} ft`
    const pct = length > 1 ? ((hB - hA) / length) * 100 : 0
    $('#slope').textContent = `${Math.abs(pct).toFixed(1)}% ${pct > 0.05 ? 'uphill' : pct < -0.05 ? 'downhill' : 'level'}`
    $('#endA').classList.toggle('active', active === 0)
    $('#endB').classList.toggle('active', active === 1)
    listButtons($('#runways'), runways.map((x, i) => x.name || `Runway ${i + 1}`), current, (i) => selectRunway(i, 0))
    $('#starts').replaceChildren(
      ...runways.flatMap((x, i) =>
        [0, 1].map((e) => {
          const from = x.ends[e]
          const to = x.ends[1 - e]
          const row = document.createElement('label')
          const radio = document.createElement('input')
          radio.type = 'radio'
          radio.name = 'start'
          radio.checked = i === start.runway && e === start.end
          radio.addEventListener('change', () => {
            start.runway = i
            start.end = e
            draw()
          })
          const text = document.createElement('span')
          text.textContent = ` ${x.name}: end ${'AB'[e]}, taking off on ${directionsOf(x)[e].number} (${deg(bearing(from, to))})`
          row.append(radio, text)
          return row
        }),
      ),
    )
    $<HTMLButtonElement>('#remove').disabled = runways.length < 2
  }

  function refreshSocks() {
    sock = Math.min(sock, windsocks.length - 1)
    listButtons($('#socks'), windsocks.map((_, i) => `Windsock ${i + 1}`), sock, (i) => ((sock = i), refresh()))
    $('#sockEdit').hidden = !windsocks.length
    $('#addSock').hidden = !windsocks.length // the first one is placed by clicking the map
    if (windsocks[sock] && document.activeElement !== sockHeight) sockHeight.value = String(windsocks[sock].heightM)
  }

  function refreshBarriers() {
    const names = barriers.map((b, i) => `${KIND[b.kind].label} ${i + 1}: ${lineLength(b.points).toFixed(0)} m, ${b.heightM} m high`)
    listButtons($('#lines'), names, line, (i) => ((line = i), (drawing = false), refresh()))
    if (!barriers.length) $('#lines').textContent = 'Nothing yet.'
    const picked = barriers[line]
    $('#lineEdit').hidden = !picked || drawing
    $('#drawing').hidden = !drawing
    if (picked) {
      lineKind.value = picked.kind
      if (document.activeElement !== lineHeight) lineHeight.value = String(picked.heightM)
      $('#drawingText').textContent =
        `Drawing a ${KIND[picked.kind].label.toLowerCase()}: ${picked.points.length} point${picked.points.length === 1 ? '' : 's'}, ` +
        `${lineLength(picked.points).toFixed(0)} m. Click along it, then press Finish.`
    }
  }

  function refresh() {
    document.querySelectorAll<HTMLButtonElement>('.tools button').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool))
    for (const t of ['runways', 'windsock', 'barriers']) $(`#panel-${t}`).hidden = t !== tool
    $('#hint').textContent = `${(canEdit ? HINTS : LOOKS)[tool]} Scroll to zoom, drag the map to move it.`
    refreshRunways()
    refreshSocks()
    refreshBarriers()
    // view only: the figures can be read but not altered (the lists are made afresh each time)
    if (!canEdit) for (const field of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('aside input, aside select')) field.disabled = true
    draw()
  }

  function selectRunway(runway: number, end: number) {
    current = runway
    active = end
    nameInput.blur()
    refresh()
  }

  /** Stop adding points; a line with fewer than two points is not a line. */
  function finishLine() {
    if (drawing && barriers[line] && barriers[line].points.length < 2) {
      barriers.splice(line, 1)
      line = -1
    }
    drawing = false
  }

  function startLine(kind: BarrierKind) {
    finishLine()
    barriers.push({ kind, heightM: KIND[kind].heightM, points: [] })
    line = barriers.length - 1
    drawing = true
    refresh()
  }

  // ---- mouse and touch
  // A press counts as a click, not a drag, if it ends close to where it began, or ends
  // quickly without going far. A mouse hardly moves during a click, but a finger does, and
  // the ray from a headset controller swings a good way as the trigger is squeezed: the
  // page used to take that for dragging the map and never placed anything.
  /** Further than this from where it went down, in pixels, a press has become a drag. */
  const SLOP = 12
  /** A press that ends within this long, having gone no further than QUICK_REACH, is still a click. */
  const QUICK_MS = 350
  const QUICK_REACH = 40
  let drag: {
    move: ((p: Point) => void) | null
    /** where the pointer was last, and where and when it went down */
    x: number
    y: number
    x0: number
    y0: number
    t0: number
    /** the furthest it has been from where it went down */
    reach: number
    dragging: boolean
    /** how things stood when it went down, to put back if it turns out to be a click */
    view0: { e: number; n: number }
    undo: (() => void) | null
  } | null = null
  const local = (e: PointerEvent): Point => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const near = (p: Point, x: number, y: number, px = 16) => {
    const s = toScreen(p)
    return Math.hypot(s[0] - x, s[1] - y) < px
  }
  /** Indexes with the picked one first, so the thing being edited wins when two handles overlap. */
  const pickedFirst = (n: number, pick: number) => [...Array(n).keys()].sort((a, b) => Number(b === pick) - Number(a === pick))

  /** If a handle of the current tool is under the pointer, select it and return how to move it. */
  function grab(x: number, y: number): ((p: Point) => void) | null {
    if (tool === 'runways') {
      for (const i of pickedFirst(runways.length, current)) {
        const end = runways[i].ends.findIndex((p) => near(p, x, y))
        if (end < 0) continue
        current = i
        active = end
        return (p) => (runways[i].ends[end] = p)
      }
    } else if (tool === 'windsock') {
      for (const i of pickedFirst(windsocks.length, sock)) {
        if (!near(windsocks[i].position, x, y)) continue
        sock = i
        return (p) => (windsocks[i].position = p)
      }
    } else {
      for (const i of pickedFirst(barriers.length, line)) {
        const k = barriers[i].points.findIndex((p) => near(p, x, y, 10))
        if (k < 0) continue
        if (i !== line) drawing = false
        line = i
        return (p) => (barriers[i].points[k] = p)
      }
    }
    return null
  }

  /** A click on bare map: what it does depends on the tool. */
  function click(p: Point) {
    if (!canEdit) return
    if (tool === 'runways') {
      runways[current].ends[active] = p
      active = 1 - active
    } else if (tool === 'windsock') {
      if (windsocks[sock]) windsocks[sock].position = p
      else {
        windsocks.push({ position: p, heightM: 5 })
        sock = windsocks.length - 1
      }
    } else if (drawing && barriers[line]) {
      barriers[line].points.push(p)
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = local(e)
    // view only: a press on a handle still picks that runway, windsock or wall, but moves nothing
    const held = grab(x, y)
    const move = canEdit ? held : null
    drag = { move, x, y, x0: x, y0: y, t0: performance.now(), reach: 0, dragging: false, view0: { e: view.e, n: view.n }, undo: null }
    canvas.setPointerCapture(e.pointerId)
    refresh()
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return
    const [x, y] = local(e)
    drag.reach = Math.max(drag.reach, Math.hypot(x - drag.x0, y - drag.y0))
    if (!drag.dragging && drag.reach > SLOP) {
      drag.dragging = true
      if (drag.move) {
        // remember where the handle was, in case this turns out to be a wobbly click on it
        const before = toWorld(drag.x0, drag.y0)
        const move = drag.move
        drag.undo = () => move(before)
      }
    }
    if (drag.dragging) {
      if (drag.move) drag.move(toWorld(x, y))
      else {
        view.e -= (x - drag.x) / view.scale
        view.n += (y - drag.y) / view.scale
      }
    }
    drag.x = x
    drag.y = y
    refresh()
  })
  const release = (cancelled: boolean) => {
    if (!drag) return
    const quick = performance.now() - drag.t0 < QUICK_MS && drag.reach < QUICK_REACH
    if (!cancelled && (!drag.dragging || quick)) {
      // a click: put back anything the wobble moved, and act where the press began
      view.e = drag.view0.e
      view.n = drag.view0.n
      drag.undo?.()
      if (!drag.move) click(toWorld(drag.x0, drag.y0))
    }
    drag = null
    refresh()
  }
  canvas.addEventListener('pointerup', () => release(false))
  canvas.addEventListener('pointercancel', () => release(true))
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const [x, y] = [e.offsetX, e.offsetY]
      const before = toWorld(x, y)
      view.scale = Math.min(12, Math.max(0.15, view.scale * Math.exp(-e.deltaY * 0.0015)))
      const after = toWorld(x, y)
      view.e += before[0] - after[0]
      view.n += before[1] - after[1]
      draw()
    },
    { passive: false },
  )
  addEventListener('resize', draw)
  addEventListener('keydown', (e) => {
    if (!canEdit || !drawing || e.target instanceof HTMLInputElement) return
    if (e.key === 'Enter' || e.key === 'Escape') finishLine()
    else if (e.key === 'Backspace') barriers[line]?.points.pop()
    else return
    refresh()
  })

  // ---- buttons and inputs
  document.querySelectorAll<HTMLButtonElement>('.tools button').forEach((b) =>
    b.addEventListener('click', () => {
      finishLine()
      tool = b.dataset.tool as Tool
      refresh()
    }),
  )

  $('#endA').addEventListener('click', () => selectRunway(current, 0))
  $('#endB').addEventListener('click', () => selectRunway(current, 1))
  nameInput.addEventListener('input', () => {
    runways[current].name = nameInput.value.trim()
    runways[current].nameEdited = true
    refresh()
  })
  const setCircuit = () => {
    const heightFt = Number(circuitHeightInput.value)
    if (!(heightFt >= 200 && heightFt <= 3000)) return
    runways[current].circuit = { heightFt, hands: [handInputs[0].value as Hand, handInputs[1].value as Hand] }
    refresh()
  }
  circuitHeightInput.addEventListener('change', setCircuit)
  for (const input of handInputs) input.addEventListener('change', setCircuit)
  surfaceInput.addEventListener('change', () => {
    runways[current].surface = surfaceInput.value
  })
  widthInput.addEventListener('input', () => {
    const w = Number(widthInput.value)
    if (w >= 5 && w <= 100) runways[current].widthM = w
    draw()
  })
  $('#add').addEventListener('click', () => {
    // a new 300 m east-west strip in the middle of what you are looking at; click to place its ends
    runways.push({ name: '', widthM: 15, surface: 'short-grass', circuit: null, ends: [[view.e - 150, view.n], [view.e + 150, view.n]], nameEdited: false })
    selectRunway(runways.length - 1, 0)
  })
  $('#remove').addEventListener('click', () => {
    if (runways.length < 2) return
    runways.splice(current, 1)
    if (start.runway === current) Object.assign(start, { runway: 0, end: 0 })
    else if (start.runway > current) start.runway--
    selectRunway(Math.min(current, runways.length - 1), 0)
  })

  $('#addSock').addEventListener('click', () => {
    windsocks.push({ position: [view.e, view.n], heightM: 5 })
    sock = windsocks.length - 1
    refresh()
  })
  $('#removeSock').addEventListener('click', () => {
    windsocks.splice(sock, 1)
    sock = Math.max(0, sock - 1)
    refresh()
  })
  sockHeight.addEventListener('input', () => {
    const h = Number(sockHeight.value)
    if (windsocks[sock] && h >= 2 && h <= 15) windsocks[sock].heightM = h
  })

  $('#drawWall').addEventListener('click', () => startLine('wall'))
  $('#drawFence').addEventListener('click', () => startLine('fence'))
  $('#drawHedge').addEventListener('click', () => startLine('hedge'))
  $('#finish').addEventListener('click', () => (finishLine(), refresh()))
  $('#undoPoint').addEventListener('click', () => (barriers[line]?.points.pop(), refresh()))
  $('#extend').addEventListener('click', () => ((drawing = true), refresh()))
  $('#removeLine').addEventListener('click', () => {
    barriers.splice(line, 1)
    line = -1
    drawing = false
    refresh()
  })
  lineKind.addEventListener('change', () => {
    if (!barriers[line]) return
    barriers[line].kind = lineKind.value as BarrierKind
    refresh()
  })
  lineHeight.addEventListener('input', () => {
    const h = Number(lineHeight.value)
    if (barriers[line] && h >= 0.3 && h <= 10) barriers[line].heightM = h
    refresh()
  })

  $('#save').addEventListener('click', async () => {
    const status = $('#status')
    status.className = ''
    status.textContent = 'Saving…'
    finishLine()
    refresh()
    try {
      const from = runways[start.runway].ends[start.end]
      const to = runways[start.runway].ends[1 - start.end]
      const res = await fetch(`/api/airfields/${id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          runways: runways.map((r) => {
            const dirs = directionsOf(r)
            const circuit = r.circuit ? { heightFt: r.circuit.heightFt, hand: { [dirs[0].number]: dirs[0].hand, [dirs[1].number]: dirs[1].hand } } : undefined
            return { name: r.name, widthM: r.widthM, surface: r.surface, circuit, ends: r.ends }
          }),
          start: { position: from, heading: Math.round(bearing(from, to)) },
          windsocks,
          barriers: barriers.filter((b) => b.points.length >= 2),
        }),
      })
      if (!res.ok) throw new Error((await res.text()) || `server said ${res.status}`)
      const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
      status.textContent =
        `Saved ${count(runways.length, 'runway', 'runways')}, ${count(windsocks.length, 'windsock', 'windsocks')} and ` +
        `${count(barriers.length, 'wall or fence', 'walls and fences')}. Reload the sim to see them.`
    } catch (err) {
      status.className = 'error'
      status.textContent = `Not saved: ${(err as Error).message}`
    }
  })

  Object.assign(window, { map: { runways, windsocks, barriers, view, start, refresh } })
  refresh()
}

main().catch((err) => {
  document.querySelector('#status')!.textContent = `Could not load: ${err.message}`
  console.error(err)
})
