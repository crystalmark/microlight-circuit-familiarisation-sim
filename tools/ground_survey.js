// A check of one airfield on Google's ground. Not part of the sim: it is run by hand from the
// browser's console, and a reload puts everything back.
//
// It answers two questions. Does everything the sim adds (windsocks, fences, runway markers,
// buildings, trees, wind turbines) stand on the ground as Google draws it, and go on doing so
// as the tiles under it change? And are the sim's own buildings and trees hidden where Google
// has modelled the place in 3D, and kept where Google has only a photo?
//
//   1. `npm run dev`, with a Google key in .env.local
//   2. open http://localhost:5173/?airfield=fife&ground=google&q=low&tilesmb=500
//      (q=low and tilesmb=500 are what a headset gets: coarse tiles come back sooner)
//   3. in the console:   await import('/tools/ground_survey.js')
//   4. two to three minutes later:   __report()
//
// Keep the tab in front, and run no more than two tabs at once: with four loading together
// Google refuses tiles for a while (error 429) and the survey reports "not matched".
//
// What it does: stops the flight, waits 22 s for the ground to settle, then moves the aircraft
// round a circuit of the first runway at 150 m, in 80 m hops every 0.45 s (about six times
// real speed, which is harder on the tile loading than flying is). It looks at the state of
// things on the downwind leg, and 1, 3 and 10 seconds after turning final at 60 m. Then it
// visits up to two wind turbines within 3.5 km, to see whether Google has a mast of its own
// there and whether the sim's has been moved onto it. The camera looks straight ahead
// throughout, so "in view" means ahead of the aircraft.
//
// It also clears the remembered choice of ground, so the next plain load of the page is on
// the sim's own scenery.
//
// `__report()` says it in words. `__brief()` is one terse line a step, for comparing runs:
//   120MB 100% miss0        tile memory in use, how much has loaded, tiles that failed
//   bld N flA suB seenC x y buildings within 1.5 km sounded; A stand more than 1.5 m above the
//                           drawn ground and B below it; C of those are in view; x and y are
//                           the worst above and below, in metres
//   uN                      how many are still waiting to be stood again
//   hidAir[cell:p/f/n ...]  airfield squares whose buildings are hidden: of f looks on fine
//                           tiles, p found Google's surface standing proud; n buildings
//   visAir[...]             the same for airfield squares still shown; hidN: other squares hidden
//   trees hidA/B air[...]   squares of trees hidden, of those within 1.8 km (v shown, H hidden)
//   foot N offA w seenB/x   posts, markers and windsocks sounded; A more than 1 m off, the worst
//                           by w metres; B of those in view, the worst by x; noneN: no ground
//                           met under them
//   socks[...]              each windsock's distance off the drawn ground, in metres
//   feat N offA w mastM     turbines and aircraft on show; M turbines moved onto Google's mast
//   fit a,b                 worst difference along each runway between Google's ground as
//                           placed and the sim's own, in metres
//
// The frames are driven from here and not by the browser, so that it also runs in a pane the
// browser treats as a background page.
const R = (window.__survey = { done: false, at: 'start' })
window.__frames = 0
window.requestAnimationFrame = (cb) => {
  const t0 = performance.now()
  const ch = new MessageChannel()
  const go = () => {
    if (performance.now() - t0 < 25) ch.port2.postMessage(0)
    else {
      window.__frames++
      cb(performance.now())
    }
  }
  ch.port1.onmessage = go
  ch.port2.postMessage(0)
  return 0
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
window.__brief = () => {
  const R = window.__survey
  return JSON.stringify({ a: new URLSearchParams(location.search).get('airfield'), done: R.done, at: R.at, err: R.error, air: R.air, steps: (R.steps || []).map((x) => [x.label, x.mb + 'MB', (x.load || 100) + '%', 'miss' + x.miss, '| bld', x.bld.looked, 'fl' + x.bld.fl, 'su' + x.bld.su, 'seen' + x.bld.bIn, x.bld.wF, x.bld.wS, 'u' + x.bld.urgent, 'hidAir[' + x.bld.hidAir + ']', 'visAir[' + x.bld.visAir + ']', 'hid' + x.bld.hid, '| trees', x.trees, '| foot', x.foot.n, 'off' + x.foot.off, x.foot.worst, 'seen' + x.foot.offIn + '/' + x.foot.worstIn, 'none' + x.foot.none, 'u' + x.foot.urgent, 'socks[' + x.foot.socks + ']', '| feat', x.feat ? [x.feat.n, 'off' + x.feat.off, x.feat.worst, 'mast' + x.feat.onMast].join(' ') : '-', '| fit', x.fit].join(' ')), turbines: (R.turbines || []).map((t) => [t.away + 'm', 'hub' + t.hub, 'tile' + t.across, 'hunted' + t.hunted, 'mast:' + (t.mast ? t.mast.join('/') : 'none'), 'grid' + t.gridTall + '/' + t.gridMax, t.secs + 's'].join(' ')) })
}
window.__report = () => {
  const R = window.__survey
  const name = new URLSearchParams(location.search).get('airfield') ?? 'the airfield'
  if (R.error) return `${name}: could not run: ${R.error}`
  if (!R.done) return `${name}: still running (${R.at})`
  const cells = (list) => (list ? list.split(' ').map((x) => x.split(':')[0]).join('  ') : '')
  const last = R.steps[R.steps.length - 1]
  const lines = [`${name} on Google's ground`]
  if (!R.air || R.air === 'no landscape') lines.push("The sim has no buildings of its own at this airfield, so there is nothing to hide and nothing here says whether Google has it in 3D (tools/google_3d_check.py does).")
  else {
    lines.push(last.bld.hidAir ? `Buildings hidden in airfield squares ${cells(last.bld.hidAir)}: Google has modelled them.` : "No airfield square's buildings are hidden: Google has only a photo there.")
    if (last.bld.visAir) lines.push(`Buildings shown in airfield squares ${cells(last.bld.visAir)}.`)
    lines.push(`Trees: ${last.trees.split(' ')[0].replace('hid', '').replace('/', ' of ')} squares within 1.8 km hidden.`)
  }
  for (const x of R.steps) {
    const tiles = `${x.mb} MB of tiles, ${x.load || 100}% loaded${+x.miss ? `, ${x.miss} failed` : ''}`
    const bld = x.bld.looked ? `buildings off the ground by more than 1.5 m: ${x.bld.fl + x.bld.su} of ${x.bld.looked}, ${x.bld.bIn} in view` : 'no buildings to check'
    const foot = `posts and markers off by more than 1 m: ${x.foot.off} of ${x.foot.n}, ${x.foot.offIn} in view${x.foot.offIn ? ` (worst ${x.foot.worstIn} m)` : ''}`
    const socks = x.foot.socks ? `windsocks off by ${x.foot.socks} m` : 'no windsocks'
    lines.push(`${x.label}: ${tiles}; ${bld}; ${foot}; ${socks}`)
  }
  for (const t of R.turbines || []) lines.push(`Turbine ${t.away} m away: ${t.mast ? `moved ${Math.round(Math.hypot(t.mast[0], t.mast[1]))} m onto Google's own mast` : 'Google has no mast there, so it stays where the survey put it'}`)
  const clean = last.bld.bIn === 0 && last.foot.offIn === 0 && (last.foot.socks || '').split(',').every((s) => s === '' || Math.abs(+s) <= 1)
  lines.push(clean ? 'Ten seconds after turning final, nothing in view is off the ground.' : `Ten seconds after turning final, things in view are still off the ground${+(last.load || 100) < 100 ? ' (tiles were still loading)' : ''}.`)
  return lines.join('\n')
}
const r1 = (x) => +x.toFixed(1)
;(async () => {
  try {
    let t0 = performance.now()
    while (!(window.sim && window.sim.google && window.sim.google() && window.sim.google().matched) && performance.now() - t0 < 70000) await wait(500)
    const s = window.sim
    const g = s && s.google && s.google()
    localStorage.removeItem('ground')
    if (!g || !g.matched) {
      R.error = 'not matched: ' + (g ? g.status : 'no google ground')
      R.done = true
      return
    }
    const L = s.landscape, O = s.objects, F = s.features
    const sum = (label) => {
      const me = [s.model.e, s.model.n]
      const out = { label, mb: (g.status.match(/(\d+) of/) || [])[1], load: (g.status.match(/(\d+)% loaded/) || [])[1], miss: (g.status.match(/(\d+) did not load/) || [])[1] || 0 }
      let looked = 0, fl = 0, su = 0, wF = 0, wS = 0, urgent = 0, bIn = 0
      const cam = s.camera
      cam.updateMatrixWorld(true)
      const V3 = cam.position.constructor
      const inView = (e, n, h) => { const q = new V3(e, h, -n).project(cam); return q.z < 1 && Math.abs(q.x) < 1 && Math.abs(q.y) < 1 }
      const hidAir = [], hid = [], visAir = []
      if (L) for (const p of L.patches) {
        if (!p.base) continue
        if (Math.hypot(p.centre[0] - me[0], p.centre[1] - me[1]) > 1800) continue
        if (!p.mesh.visible) {
          const seen = p.seen.filter((r) => r)
          const fine = seen.filter((r) => r.across < 400)
          ;(p.airfield ? hidAir : hid).push(p.cell + ':' + fine.filter((r) => r.proud > 2.5).length + '/' + fine.length + '/' + p.stood.length)
          continue
        }
        if (p.airfield) {
          const fine = p.seen.filter((r) => r && r.across < 400)
          visAir.push(p.cell + ':' + fine.filter((r) => r.proud > 2.5).length + '/' + fine.length + '/' + p.stood.length)
        }
        urgent += p.urgent.length
        for (const b of p.stood) {
          if (Math.hypot(b.e - me[0], b.n - me[1]) > 1500) continue
          const t = g.surfaceAt(b.e, b.n)
          if (!t) continue
          looked++
          const f = b.lift - (t.height - b.own)
          if (f > 1.5) fl++
          if (f < -1.5) su++
          if (Math.abs(f) > 1.5 && inView(b.e, b.n, t.height)) bIn++
          wF = Math.max(wF, f)
          wS = Math.min(wS, f)
        }
      }
      let hidT = 0, visT = 0
      const airT = []
      if (L) for (const p of L.patches) {
        if (p.base || Math.hypot(p.centre[0] - me[0], p.centre[1] - me[1]) > 1800) continue
        if (p.mesh.visible) visT++
        else hidT++
        if (p.airfield) {
          const fine = p.seen.filter((r) => r && r.across < 400)
          airT.push(p.cell + ':' + (p.mesh.visible ? 'v' : 'H') + fine.filter((r) => r.proud > Math.max(2.5, r.height * 0.5)).length + '/' + fine.length)
        }
      }
      out.trees = 'hid' + hidT + '/' + (hidT + visT) + ' air[' + airT.join(' ') + ']'
      out.bld = { looked, fl, su, bIn, wF: r1(wF), wS: r1(wS), urgent, hidAir: hidAir.join(' '), visAir: visAir.join(' '), hid: hid.length }
      let n = 0, off = 0, worst = 0, unread = 0, refused = 0, offIn = 0, worstIn = 0
      for (const f of O.footings) {
        const t = g.surfaceAt(f.e, f.n)
        if (!t) { unread++; continue }
        n++
        const d = f.lift - (t.height - f.own)
        if (Math.abs(d) > 1) off++
        if (Math.abs(d) > 1 && inView(f.e, f.n, t.height)) { offIn++; if (Math.abs(d) > Math.abs(worstIn)) worstIn = d }
        if (Math.abs(d) > Math.abs(worst)) worst = d
      }
      out.foot = { n, off, offIn, worstIn: r1(worstIn), worst: r1(worst), none: unread, refused, urgent: O.urgent.length, socks: O.sockFootings.map((k) => { const t = g.surfaceAt(k.e, k.n); return t ? r1(k.lift - (t.height - k.own)) : null }).join(',') }
      if (F) {
        let fo = 0, fw = 0, fn = 0
        for (const st of F.standing) {
          if (st.mast) continue
          const t = g.surfaceAt(st.e, st.n)
          if (!t || t.across > 800) continue
          fn++
          const d = st.thing.position.y - t.height
          if (Math.abs(d) > 1.5) fo++
          if (Math.abs(d) > Math.abs(fw)) fw = d
        }
        out.feat = { n: fn, off: fo, worst: r1(fw), onMast: F.standing.filter((x) => x.mast).length }
      }
      // how well Google's ground has been matched to the sim's along the runways
      const fits = []
      for (const rw of s.scenery.pack.runways || []) {
        const [a, b] = rw.ends
        let worstFit = 0
        for (let k = 0; k <= 4; k++) {
          const e = a[0] + ((b[0] - a[0]) * k) / 4, nn = a[1] + ((b[1] - a[1]) * k) / 4
          const h = g.heightAt(e, nn)
          if (h === null) continue
          const d = h - s.scenery.groundHeight(e, nn)
          if (Math.abs(d) > Math.abs(worstFit)) worstFit = d
        }
        fits.push(r1(worstFit))
      }
      out.fit = fits.join(',')
      return out
    }
    R.steps = []
    R.air = L ? L.patches.filter((p) => p.base && p.airfield).map((p) => p.cell + ':' + p.stood.length).join(' ') : 'no landscape'
    R.at = 'settling'
    s.pause(true)
    await wait(22000)
    R.steps.push(sum('start'))
    // round a circuit of the first runway, fast
    const rw = (s.scenery.pack.runways || [])[0]
    const A = rw.ends[0], B = rw.ends[1]
    const len = Math.hypot(B[0] - A[0], B[1] - A[1])
    const u = [(B[0] - A[0]) / len, (B[1] - A[1]) / len], v = [-u[1], u[0]]
    const pt = (along, across) => [A[0] + u[0] * along + v[0] * across, A[1] + u[1] * along + v[1] * across]
    const corners = [pt(0, 0), pt(len + 800, 0), pt(len + 800, 700), pt(-800, 700), pt(-800, 0), pt(-300, 0)]
    const hdg = (p, q) => ((Math.atan2(q[0] - p[0], q[1] - p[1]) * 180) / Math.PI + 360) % 360
    const gh = (p) => s.scenery.groundHeight(p[0], p[1])
    R.at = 'circuit'
    for (let c = 0; c + 1 < corners.length; c++) {
      const p = corners[c], q = corners[c + 1]
      const d = Math.hypot(q[0] - p[0], q[1] - p[1])
      const hops = Math.max(1, Math.round(d / 80))
      for (let k = 1; k <= hops; k++) {
        const at = [p[0] + ((q[0] - p[0]) * k) / hops, p[1] + ((q[1] - p[1]) * k) / hops]
        s.model.startInAir(at[0], at[1], gh(A) + (c === corners.length - 2 ? 60 : 150), hdg(p, q), 28, 0, s.world)
        await wait(450)
      }
      if (c === 2) {
        await wait(3000)
        R.steps.push(sum('downwind'))
      }
    }
    R.at = 'final'
    await wait(1000)
    R.steps.push(sum('final+1s'))
    await wait(2000)
    R.steps.push(sum('final+3s'))
    await wait(7000)
    R.steps.push(sum('final+10s'))
    // the nearest wind turbines: has Google a mast of its own, and has the sim's been moved onto it?
    R.turbines = []
    if (F && F.turbines.length) {
      const near = F.turbines.map((t) => ({ t, d: Math.hypot(t.e - A[0], t.n - A[1]) })).filter((x) => x.d < 3500).sort((a, b) => a.d - b.d).slice(0, 2)
      for (const { t, d } of near) {
        R.at = 'turbine'
        s.model.startInAir(t.e, t.n - 250, t.stands.own + 60, 0, 28, 0, s.world)
        const t1 = performance.now()
        while (performance.now() - t1 < 32000 && !(t.stands.mast || (t.hunted < 60 && !F.hunt))) await wait(500)
        const hs = []
        for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const r = g.surfaceAt(t.e + i * 2, t.n + j * 2); hs.push(r ? r.height : null) }
        const met = hs.filter((h) => h !== null).sort((a, b) => a - b)
        const med = met[met.length >> 1]
        const tall = met.filter((h) => h - med > t.hub * 0.5).length
        R.turbines.push({ away: Math.round(d), hub: t.hub, across: Math.round(t.stands.across), hunted: Math.round(t.hunted), mast: t.stands.mast ? [r1(t.stands.mast[0] - t.e), r1(t.stands.mast[1] - t.n)] : null, gridTall: tall, gridMax: met.length ? r1(met[met.length - 1] - med) : null, secs: Math.round((performance.now() - t1) / 1000) })
      }
    }
    R.fps = Math.round(window.__frames / ((performance.now() - t0) / 1000))
    R.done = true
    R.at = 'done'
  } catch (err) {
    R.error = String(err && err.stack ? err.stack : err).slice(0, 400)
    R.done = true
  }
})()
