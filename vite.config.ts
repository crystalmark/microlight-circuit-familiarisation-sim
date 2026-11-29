import { readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { defineConfig, type Plugin } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

// `npm run dev`        http://localhost:5173, for working on the Mac
// `npm run dev:quest`  https on the local network, port 5174. The headset's
//                      browser only allows VR on https pages.
export default defineConfig(({ mode }) => ({
  plugins: [airfieldApi(), ...(mode === 'quest' ? [basicSsl()] : [])],
  server: mode === 'quest' ? { host: true, port: 5174, strictPort: true } : { port: 5173, strictPort: true },
}))

type Point = [number, number]
interface SavedRunway {
  name: string
  widthM: number
  ends: Point[]
  surface: string
  circuit?: { heightFt: number; hand: Record<string, string> }
}
const SURFACES = ['hard', 'short-grass', 'long-grass', 'sand']

/**
 * Lets the map page (/map.html) save where the runways, windsocks, walls and fences are.
 * POST /api/airfields/<id> with { runways: [{ name, widthM, ends }], start: { position, heading },
 * windsocks: [{ position, heightM }], barriers: [{ kind, heightM, points }] },
 * positions in metres east/north of the pack centre. Updates both the scenery
 * pack (so the sim picks it up on reload) and airfields/<id>.json (so a re-bake keeps it).
 * Only answers requests from this Mac: its own browser, whichever of the Mac's addresses the
 * page was opened at. (It used to know the Mac only as localhost, so the map page opened on
 * the Mac at the address given for the headset could not save, and said only "404".)
 */
function airfieldApi(): Plugin {
  const point = (v: unknown): Point => {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
      throw new Error('expected [east, north]')
    }
    return [Math.round(v[0] * 10) / 10, Math.round(v[1] * 10) / 10]
  }
  // an optional list from the request, capped in length
  const list = (v: unknown, max: number): any[] => {
    if (v === undefined) return []
    if (!Array.isArray(v) || v.length > max) throw new Error('list missing or too long')
    return v
  }
  return {
    name: 'airfield-api',
    configureServer(server) {
      server.middlewares.use('/api/airfields', (req, res) => {
        const id = (req.url ?? '').split('?')[0].replace(/^\//, '')
        // where the request came from, without the wrapping an IPv4 address gets on an IPv6 socket
        const from = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '').replace(/%.*$/, '')
        // this Mac's own addresses, looked up each time as the network one can change
        const own = new Set(['127.0.0.1', '::1'])
        for (const list of Object.values(networkInterfaces())) for (const at of list ?? []) own.add(at.address.replace(/%.*$/, ''))
        if (req.method !== 'POST' || !/^[a-z0-9-]+$/.test(id)) {
          res.statusCode = 404
          res.end()
          return
        }
        if (!own.has(from)) {
          res.statusCode = 403
          res.end('Only a browser on the Mac the sim runs on can save. Open the map page there.')
          return
        }
        let body = ''
        req.on('data', (chunk) => (body += chunk))
        req.on('end', () => {
          try {
            const input = JSON.parse(body)
            if (!Array.isArray(input.runways) || input.runways.length < 1 || input.runways.length > 8) {
              throw new Error('expected 1 to 8 runways')
            }
            const runways = input.runways.map((r: { name: unknown; widthM: unknown; ends: unknown[]; surface?: unknown; circuit?: { heightFt?: unknown; hand?: Record<string, unknown> } }) => {
              const widthM = Number(r.widthM)
              if (!(widthM > 0 && widthM < 200)) throw new Error('bad width')
              const surface = SURFACES.includes(String(r.surface)) ? String(r.surface) : 'long-grass'
              const saved: SavedRunway = { name: String(r.name).slice(0, 12), widthM, ends: [point(r.ends[0]), point(r.ends[1])], surface }
              // the circuit, if one has been set: a height and which way round for each runway number
              const heightFt = Number(r.circuit?.heightFt)
              if (r.circuit && heightFt >= 200 && heightFt <= 3000) {
                const hand: Record<string, string> = {}
                for (const [number, way] of Object.entries(r.circuit.hand ?? {}).slice(0, 2)) {
                  if (/^\d{1,2}[LRCG]?$/.test(number) && (way === 'left' || way === 'right')) hand[number] = way
                }
                saved.circuit = { heightFt, hand }
              }
              return saved
            })
            const windsocks = list(input.windsocks, 10).map((w) => {
              const heightM = Number(w.heightM)
              if (!(heightM >= 2 && heightM <= 15)) throw new Error('bad windsock height')
              return { position: point(w.position), heightM }
            })
            const barriers = list(input.barriers, 500).map((b) => {
              const heightM = Number(b.heightM)
              if (!['wall', 'fence', 'hedge'].includes(b.kind)) throw new Error('bad barrier kind')
              if (!(heightM >= 0.3 && heightM <= 10)) throw new Error('bad barrier height')
              const points = list(b.points, 500).map(point)
              if (points.length < 2) throw new Error('a wall or fence needs at least two points')
              return { kind: b.kind as string, heightM, points }
            })
            const start = point(input.start.position)
            const heading = Number(input.start.heading)
            if (!Number.isFinite(heading)) throw new Error('bad heading')

            const packPath = `public/scenery/${id}/pack.json`
            const pack = JSON.parse(readFileSync(packPath, 'utf8'))
            // a runway marked for emergency use only stays so: the map page does not know about that
            const emergency = new Set<string>((pack.runways ?? []).filter((r: { emergencyOnly?: boolean }) => r.emergencyOnly).map((r: { name: string }) => r.name))
            const kept = (r: SavedRunway) => (emergency.has(r.name) ? { emergencyOnly: true } : {})
            pack.runways = runways.map((r: SavedRunway) => ({ ...r, ...kept(r), confirmed: true }))
            pack.start = { position: start, heading }
            pack.windsocks = windsocks
            pack.barriers = barriers
            writeFileSync(packPath, JSON.stringify(pack, null, 1))

            const [ce, cn]: Point = pack.centreBng
            const bng = (p: Point): Point => [Math.round((p[0] + ce) * 10) / 10, Math.round((p[1] + cn) * 10) / 10]
            const cfgPath = `airfields/${id}.json`
            const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
            cfg.runways = runways.map((r: SavedRunway) => ({ name: r.name, widthM: r.widthM, surface: r.surface, ...(r.circuit ? { circuit: r.circuit } : {}), ...kept(r), confirmed: true, endsBng: r.ends.map(bng) }))
            cfg.start = { bng: bng(start), heading }
            cfg.windsocks = windsocks.map((w) => ({ bng: bng(w.position), heightM: w.heightM }))
            cfg.barriers = barriers.map((b) => ({ kind: b.kind, heightM: b.heightM, pointsBng: b.points.map(bng) }))
            writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n')

            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ ok: true }))
          } catch (err) {
            res.statusCode = 400
            res.end(String(err))
          }
        })
      })
    },
  }
}
