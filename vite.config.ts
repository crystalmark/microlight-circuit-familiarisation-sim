import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server, Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { defineConfig, type Plugin } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { isJpeg, isNearby, SHOT_MAX_BYTES, SHOT_MAX_KEPT, shotName, tidyShotInfo } from './src/shots.ts'

// `npm run dev`        http://localhost:5173, for working at the computer
// `npm run dev:quest`  https on the local network, port 5174. The headset's
//                      browser only allows VR on https pages.
export default defineConfig(({ mode }) => ({
  plugins: [airfieldApi(), shotsApi(), ...(mode === 'quest' ? [basicSsl(), visitors(), plainToSecure()] : [])],
  server: mode === 'quest' ? { host: true, port: 5174, strictPort: true } : { port: 5173, strictPort: true },
}))

/**
 * Says in the server's own output who has opened the page from another machine, and when a
 * secure connection from one could not be set up. When the headset "cannot reach the
 * server" this tells the three cases apart: nothing arriving at all (the network, or the
 * wrong address), connections arriving but refused by the headset's browser (the
 * certificate warning has to be accepted again), and pages being served (look in the
 * headset's browser for the fault).
 */
function visitors(): Plugin {
  const stamp = () => new Date().toTimeString().slice(0, 8)
  const from = (address: string | undefined) => (address ?? '?').replace(/^::ffff:/, '')
  const local = (address: string | undefined) => /^(127\.|::1$)/.test(from(address))
  return {
    name: 'visitors',
    configureServer(server) {
      const refused = new Map<string, number>()
      server.httpServer?.on('tlsClientError', (err: Error & { code?: string }, socket: { remoteAddress?: string }) => {
        if (local(socket.remoteAddress)) return
        const who = from(socket.remoteAddress)
        const count = (refused.get(who) ?? 0) + 1
        refused.set(who, count)
        // the first few, and then now and again: a browser showing a certificate warning tries over and over
        if (count <= 3 || count % 20 === 0) console.log(`${stamp()} ${who} connected, but no secure connection was made (${err.code ?? err.message})${count > 1 ? `, ${count} times now` : ''}`)
      })
      server.middlewares.use((req, _res, next) => {
        const path = (req.url ?? '').split('?')[0]
        if (!local(req.socket.remoteAddress) && (path === '/' || path.endsWith('.html'))) console.log(`${stamp()} ${from(req.socket.remoteAddress)} opened ${req.url}`)
        next()
      })
    },
  }
}

/**
 * Sends a browser that asks in plain http on to https, on the same port.
 *
 * The headset's server speaks only https, because the headset's browser allows VR on
 * nothing else. But a browser given a bare address, or one it has filled in from its
 * history, asks in plain http, and a secure server answers that with nothing at all: the
 * Quest's browser shows "empty response" and it looks as if the server were down. So each
 * new connection is looked at before the secure server gets it. A secure one starts with
 * the byte 22 and is passed on untouched; anything else is plain http and is answered with
 * a redirect to the same address on https.
 */
function plainToSecure(): Plugin {
  return {
    name: 'plain-to-secure',
    configureServer(server) {
      const secure = server.httpServer as unknown as Server | null
      if (!secure) return
      const handlers = secure.listeners('connection') as ((socket: Socket) => void)[]
      secure.removeAllListeners('connection')
      secure.on('connection', (socket: Socket) => {
        const drop = () => socket.destroy()
        socket.on('error', drop)
        // a connection that never says anything is not kept for ever
        socket.setTimeout(30000, drop)
        const first = () => {
          if (socket.destroyed) return
          const head = socket.read(1) as Buffer | null
          if (head === null) {
            if (!socket.readableEnded) socket.once('readable', first)
            return
          }
          // put back, so whoever deals with the connection sees all of it
          socket.unshift(head)
          if (head[0] === 22) {
            socket.removeListener('error', drop)
            socket.setTimeout(0)
            socket.removeAllListeners('timeout')
            for (const handle of handlers) handle.call(secure, socket)
            return
          }
          // all that has arrived so far, which is the whole request unless it is an odd one (read() gives it a piece at a time)
          const pieces: Buffer[] = []
          for (let piece = socket.read() as Buffer | null; piece !== null && pieces.length < 64; piece = socket.read() as Buffer | null) pieces.push(piece)
          const asked = Buffer.concat(pieces).toString('latin1')
          const path = /^[A-Z]+ (\/[\x21-\x7e]*) HTTP\//.exec(asked)?.[1] ?? '/'
          const named = /^host: *([a-z0-9.\-[\]:]+) *$/im.exec(asked)?.[1]
          const to = `https://${named ?? `${socket.localAddress?.replace(/^::ffff:/, '')}:${socket.localPort}`}${path}`
          const page = `<!doctype html><meta charset="utf-8"><title>Flexwing sim</title><p>The sim is at <a href="${to.replace(/[<>"&]/g, '')}">${to.replace(/[<>"&]/g, '')}</a> (https, not http).</p>`
          socket.end(`HTTP/1.1 302 Found\r\nLocation: ${to}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(page)}\r\nConnection: close\r\n\r\n${page}`)
          console.log(`${new Date().toTimeString().slice(0, 8)} ${(socket.remoteAddress ?? '?').replace(/^::ffff:/, '')} asked in plain http: sent on to ${to}`)
        }
        socket.once('readable', first)
      })
    },
  }
}

/**
 * Keeps the screenshots the sim takes (K on the page; A or X held down in the headset).
 * POST /api/shots with a JPEG as the body and a note of where it was taken in the `x-shot`
 * header. Each is written to shots/ as a picture and a .json beside it, named by the time.
 *
 * Unlike saving the map, this has to answer the headset, which is another machine. So it
 * takes only what it must: a JPEG of limited size from an address on the home network,
 * under a name of its own making, into the one folder, and no more than a few hundred.
 * The pictures show Esri's photos or Google's tiles, so shots/ is kept out of git.
 */
function shotsApi(): Plugin {
  return {
    name: 'shots-api',
    configureServer(server) {
      server.middlewares.use('/api/shots', (req, res) => {
        const refuse = (code: number, why: string) => {
          res.statusCode = code
          res.end(why)
        }
        if (req.method !== 'POST') return refuse(404, '')
        if (!isNearby(req.socket.remoteAddress ?? '')) return refuse(403, 'Screenshots are only taken from this network.')
        const chunks: Buffer[] = []
        let size = 0
        req.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size <= SHOT_MAX_BYTES) chunks.push(chunk)
        })
        req.on('end', () => {
          try {
            if (size > SHOT_MAX_BYTES) throw new Error('the picture is too big')
            const picture = Buffer.concat(chunks)
            if (!isJpeg(picture)) throw new Error('not a JPEG picture')
            const info = tidyShotInfo(JSON.parse(decodeURIComponent(String(req.headers['x-shot'] ?? ''))))
            mkdirSync('shots', { recursive: true })
            const kept = readdirSync('shots').filter((f) => f.endsWith('.jpg')).length
            if (kept >= SHOT_MAX_KEPT) throw new Error(`shots/ already holds ${kept} pictures: clear some out`)
            let name = shotName(new Date(), info.airfield)
            for (let k = 2; existsSync(`shots/${name}.jpg`); k++) name = `${shotName(new Date(), info.airfield)}-${k}`
            writeFileSync(`shots/${name}.jpg`, picture)
            writeFileSync(`shots/${name}.json`, JSON.stringify({ taken: new Date().toISOString(), ...info }, null, 1) + '\n')
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ ok: true, name, kept: kept + 1 }))
          } catch (err) {
            refuse(400, err instanceof Error ? err.message : String(err))
          }
        })
      })
    },
  }
}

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
 * Only answers requests from this computer: its own browser, whichever of the computer's
 * addresses the page was opened at. (It used to know the computer only as localhost, so the
 * map page opened on it at the address given for the headset could not save, and said only
 * "404".)
 * GET /api/airfields/<id> says whether the browser asking may save ({ canSave }), so that the
 * page can show itself as view-only elsewhere, such as in the headset, before any time is
 * spent editing there.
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
        // this computer's own addresses, looked up each time as the network one can change
        const own = new Set(['127.0.0.1', '::1'])
        for (const list of Object.values(networkInterfaces())) for (const at of list ?? []) own.add(at.address.replace(/%.*$/, ''))
        if (req.method === 'GET' && /^[a-z0-9-]+$/.test(id)) {
          res.setHeader('content-type', 'application/json')
          res.setHeader('cache-control', 'no-store')
          res.end(JSON.stringify({ canSave: own.has(from) }))
          return
        }
        if (req.method !== 'POST' || !/^[a-z0-9-]+$/.test(id)) {
          res.statusCode = 404
          res.end()
          return
        }
        if (!own.has(from)) {
          res.statusCode = 403
          res.end('Only a browser on the computer the sim runs on can save. Open the map page there.')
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
