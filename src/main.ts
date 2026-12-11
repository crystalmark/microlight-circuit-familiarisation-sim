import * as THREE from 'three'
import { circuitPath, describeCircuit, describeJoin, directions, finalStart, joinIsTextbook, overheadFt, overheadJoinPath, type GuidanceKind } from './circuit'
import { CircuitMarkers } from './circuitMarkers'
import { DEFAULT_CALLSIGN, radioCalls, stationFor, tidyCallsign } from './radio'
import { RadioPrompter } from './radioPrompt'
import { HeightCue } from './heightCue'
import { GroundDetail } from './groundDetail'
import { CLOUD, COVERS, Clouds, type Cover } from './clouds'
import { CreditPlate, googleCredit } from './credit'
import { EarlyTextures } from './earlyTextures'
import { EnterVr } from './enterVr'
import { Features } from './features'
import { AircraftShadow } from './shadow'
import { BOUNCE_M, gradeLanding, rollOut, spotOn, type Grade, type LandingReport, type Spot } from './sim/landing'
import type { Touchdown } from './sim/flightModel'
import { GoogleGround } from './googleGround'
import { keepShot, Screenshots } from './screenshot'
import { Input } from './controls'
import { Landscape } from './landscape'
import { AirfieldObjects } from './objects'
import { Scenery } from './scenery'
import { TANK_L, loadedKg, quikR, tidyLoad, type Load } from './sim/aircraft'
import { FlightModel, type World } from './sim/flightModel'
import { paces } from './sim/pace'
import { describe, ground, type SurfaceKind } from './sim/surface'
import { HORIZON, makeSky } from './sky'
import { Tablet } from './tablet'
import { Trike, cockpitLights } from './trike'
import { VrGate, type GroundLoading } from './vrGate'

const params = new URLSearchParams(location.search)
const isHeadset = /OculusBrowser|Quest/i.test(navigator.userAgent)
const quality = params.get('q') ?? (isHeadset ? 'low' : 'high')
const KT = 0.514444
/** The sun's bearing, degrees clockwise from the way the runway in use is landed on, and its height above the horizon. */
const SUN_ROUND_DEG = 155
const SUN_UP_DEG = 18
// What is on board: the aircraft's empty weight, the pilot and the petrol. They are typed
// into the page and remembered; ?empty=235&pilot=90&fuel=30 (kg, kg, litres) sets them too.
// ?crew=2 flies at maximum weight; otherwise one person on board.
const twoUp = params.get('crew') === '2'
let load: Load = (() => {
  let kept: Partial<Record<keyof Load, unknown>> = {}
  try {
    kept = JSON.parse(localStorage.getItem('load') ?? '{}')
  } catch {
    // nothing remembered
  }
  return tidyLoad({ emptyKg: params.get('empty') ?? kept.emptyKg, pilotKg: params.get('pilot') ?? kept.pilotKg, fuelL: params.get('fuel') ?? kept.fuelL })
})()
const aircraft = quikR(twoUp ? 2 : 1, load)

// Which airfield: the one in the address, else the one flown last time, else Oxenhope.
let remembered: string | null = null
try {
  remembered = localStorage.getItem('airfield')
} catch {
  // private window: nothing remembered
}
const airfieldId = params.get('airfield') ?? remembered ?? 'oxenhope'
// Which ground was chosen last time: the sim's own, or Google's.
let groundWanted = params.get('ground')
try {
  groundWanted ??= localStorage.getItem('ground')
} catch {
  // nothing remembered
}
/** Set once the sim is running: lets go of the graphics memory, so the next page can have it. */
let letGo: (() => void) | null = null

/** Fill the airfield list from the packs that have been baked; choosing one reloads the page there. */
async function airfieldChooser() {
  const select = document.getElementById('airfield') as HTMLSelectElement
  ;(document.getElementById('maplink') as HTMLAnchorElement).href = `/map.html?airfield=${airfieldId}`
  let packs: { id: string; name: string }[] = []
  try {
    packs = await (await fetch('/scenery/index.json')).json()
  } catch {
    // no list yet: offer just the one being flown
  }
  if (!packs.some((p) => p.id === airfieldId)) packs.push({ id: airfieldId, name: airfieldId })
  for (const p of packs) select.add(new Option(p.name, p.id, false, p.id === airfieldId))
  select.addEventListener('change', () => {
    const next = new URLSearchParams(location.search)
    next.set('airfield', select.value)
    // Give the memory back before loading the next airfield. Left to itself the browser frees
    // the old page's some time after the new one has started filling up, and a headset has not
    // room for both: changing airfield there could crash the browser.
    letGo?.()
    location.search = next.toString()
  })
}
airfieldChooser()

/** How long the cockpit takes to go from leaning half as much as the wing to all of it, and back, seconds. */
const LEAN_EASE_S = 0.4

const hud = document.getElementById('hud')!
const msg = document.getElementById('msg')!

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
renderer.xr.enabled = true
const early = new EarlyTextures()
renderer.xr.setReferenceSpaceType('local') // origin = where the headset is when VR starts
// In the headset, sharpness matters most for reading the instruments, which sit low in the
// view. So: no blurring of the edges of the picture (foveation), and the picture is drawn
// a little larger than the screen and scaled down. Both cost speed; if the headset struggles,
// ?foveation=1 and ?sharp=1 give the speed back.
renderer.xr.setFoveation(Number(params.get('foveation') ?? 0))
renderer.xr.setFramebufferScaleFactor(Math.min(1.6, Math.max(0.7, Number(params.get('sharp') ?? 1.2))))
const enterVr = new EnterVr(renderer)
document.body.append(renderer.domElement, enterVr.button)
// The button waits until there is ground worth going in for (see vrGate.ts): the sim loaded,
// and Google's ground, where that is chosen, all arrived and at the runway's height.
// `groundLoading` is set once the sim has started; it gives Google's ground, or null on the sim's own.
let groundLoading: (() => (GroundLoading & object) | null) | null = null
{
  const gate = new VrGate()
  let then = performance.now()
  setInterval(() => {
    const now = performance.now()
    const dt = Math.min(2, (now - then) / 1000)
    then = now
    const ground = groundLoading ? groundLoading() : null
    const { open, label } = gate.update(dt, groundLoading !== null, ground, ground)
    // only "enter" is held back: never the way out of a session, nor a message that there is no VR here
    enterVr.allow(open, label)
  }, 250)
}

const scene = new THREE.Scene()
scene.fog = new THREE.Fog(HORIZON, 800, 30000)
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.12, 100000) // near enough that the front strut and your own hands are not cut away
camera.rotation.order = 'YXZ'

// rig = the aircraft. seat = where the headset's own tracking space sits inside it.
const rig = new THREE.Group()
const seat = new THREE.Group()
rig.rotation.order = 'YXZ'
scene.add(rig)
rig.add(seat)
seat.add(camera)

const grips = [0, 1].map((i) => {
  const grip = renderer.xr.getControllerGrip(i)
  grip.add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshBasicMaterial({ color: 0x30343a })))
  grip.visible = false
  seat.add(grip)
  return grip
})
// the same controllers as pointers: their tilt says whether a hand is palm down on the bar or thumb up, off it
const rays = [0, 1].map((i) => {
  const ray = renderer.xr.getController(i)
  seat.add(ray)
  return ray
})

const sun = new THREE.Vector3(-0.4, 0.55, 0.5)
const sky = makeSky(sun)
const lights = cockpitLights(sun)
scene.add(sky, ...lights)
const trike = new Trike(renderer.capabilities.getMaxAnisotropy())
rig.add(trike.group)

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

// mouse look at the computer
let dragging = false
renderer.domElement.addEventListener('pointerdown', () => (dragging = true))
addEventListener('pointerup', () => (dragging = false))
addEventListener('pointermove', (e) => {
  if (!dragging || renderer.xr.isPresenting) return
  camera.rotation.y -= e.movementX * 0.004
  camera.rotation.x = Math.min(1.4, Math.max(-1.4, camera.rotation.x - e.movementY * 0.004))
})

function recentre() {
  if (!renderer.xr.isPresenting) return
  // camera.position and its rotation are the headset's pose in its own tracking space
  const yaw = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y
  seat.rotation.y = -yaw
  seat.position.copy(camera.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw).negate()
  seat.updateMatrix()
}

/** Out of the headset: the view goes back to the pilot's seat, looking ahead, as the page draws it. */
function backToPage() {
  seat.position.set(0, 0, 0)
  seat.rotation.set(0, 0, 0)
  seat.updateMatrix()
  // three.js leaves the camera where the headset last was, with one eye's lens
  camera.position.set(0, 0, 0)
  camera.rotation.set(0, 0, 0)
  camera.fov = 70
  camera.zoom = 1
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}

// If the graphics are lost (a headset does it when memory runs short), nothing can be drawn
// again without loading afresh. Say so and do it; but not round and round.
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  renderer.setAnimationLoop(null)
  msg.textContent = 'The graphics were lost. Loading again…'
  msg.style.display = 'block'
  let again = 0
  try {
    const before = Number(sessionStorage.getItem('graphicsLost') ?? 0)
    again = Date.now() - before
    sessionStorage.setItem('graphicsLost', String(Date.now()))
  } catch {
    again = Infinity
  }
  if (again > 60000) setTimeout(() => location.reload(), 1500)
  else msg.textContent = "The graphics were lost twice in a minute. Reload the page to carry on. The sim's own ground needs less memory than Google's."
})
// Back from another page (the map, say) the browser may show this one as it was left,
// with the runway where it used to be: load it afresh.
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})

async function start() {
  const scenery = await Scenery.load(`/scenery/${airfieldId}`, {
    decimate: quality === 'low' ? 2 : 1,
    // In a headset the two outer photos are loaded at half size; and all four are, if Google's
    // ground is going to be drawn over them anyway, when they are only wanted for the moving map.
    halfPhotosFrom: quality === 'low' ? (groundWanted === 'google' && import.meta.env.VITE_GOOGLE_TILES_KEY ? 0 : 2) : 99,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  })
  scene.add(scenery.group)
  document.getElementById('credit')!.textContent = scenery.pack.attribution
  try {
    localStorage.setItem('airfield', airfieldId)
  } catch {
    // nothing to remember it in
  }
  if (scenery.pack.runways.some((r) => !r.confirmed)) {
    // runways taken from a public map and not yet checked by a pilot who knows the field
    msg.textContent = `${scenery.pack.name}: runway positions are from OpenStreetMap and not yet checked`
    msg.style.display = 'block'
    setTimeout(() => (msg.style.display = 'none'), 6000)
  }

  // Outline each runway on the ground, following the slope. O hides it.
  const outlines = new THREE.Group()
  const chalk = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })
  for (const rw of scenery.pack.runways) {
    const [a, b] = rw.ends
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
    const across = [along[1] * (rw.widthM / 2), -along[0] * (rw.widthM / 2)]
    const corners = [
      [a[0] + across[0], a[1] + across[1]],
      [b[0] + across[0], b[1] + across[1]],
      [b[0] - across[0], b[1] - across[1]],
      [a[0] - across[0], a[1] - across[1]],
    ]
    const points: THREE.Vector3[] = []
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 4]
      const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 4))
      for (let k = 0; k < steps; k++) {
        const e = from[0] + ((to[0] - from[0]) * k) / steps
        const n = from[1] + ((to[1] - from[1]) * k) / steps
        points.push(new THREE.Vector3(e, scenery.groundHeight(e, n) + 0.15, -n))
      }
    })
    outlines.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), chalk))
  }
  scene.add(outlines)

  // trees and buildings found from LIDAR; ?objects=0 leaves them out
  const packBase = `/scenery/${scenery.pack.id}`
  const landscape =
    params.get('objects') === '0'
      ? null
      : await Landscape.load(packBase, scenery.pack, (e, n) => scenery.groundHeight(e, n), { detail: quality === 'low' ? 0 : 1 })
  if (landscape) scene.add(landscape.group)
  // wind turbines and aircraft on show nearby, where the pack has any
  const features = params.get('objects') === '0' ? null : await Features.load(packBase, scenery.pack, (e, n) => scenery.groundHeight(e, n))
  if (features) scene.add(features.group)

  // windsocks, walls, fences and hedges placed on the map page
  const objects = new AirfieldObjects((e, n) => scenery.groundHeight(e, n))
  // With white markers down the runways' edges, to judge height by (?markers=0 leaves them
  // out), and the runways drawn afresh over the photo (?runway=photo leaves them as the photo has them).
  objects.set(scenery.pack, { markers: params.get('markers') !== '0', surfaces: params.get('runway') !== 'photo' })
  scene.add(objects.group)
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyO') outlines.visible = !outlines.visible
  })

  // The ground you see: the sim's own scenery, or Google's 3D tiles streamed in its place.
  // Chosen in the panel or with G, and remembered. The wheels use the sim's own heights
  // either way. Google's needs a key in .env.local (VITE_GOOGLE_TILES_KEY).
  const googleKey = (import.meta.env.VITE_GOOGLE_TILES_KEY as string | undefined) ?? ''
  const groundSelect = document.getElementById('ground') as HTMLSelectElement
  const credit = document.getElementById('credit')!
  let google: GoogleGround | null = null
  // `remember` is false when the change was not the pilot's choice (Google's ground failing to
  // load): the choice they made stands for next time. It used to be overwritten with "own".
  const setGround = (which: 'own' | 'google', announce: boolean, remember = true) => {
    if (which === 'google' && !googleKey) which = 'own'
    if (which === 'own' && scenery.photosReleased) {
      // its photos were let go to make room for Google's ground: load the page afresh to get them back
      try {
        localStorage.setItem('ground', 'own')
      } catch {
        // nothing to remember it in
      }
      const next = new URLSearchParams(location.search)
      next.delete('ground')
      letGo?.()
      location.search = next.toString()
      return
    }
    if (which === 'google' && !google) {
      const rw = scenery.pack.runways[0]
      const mid: [number, number] = rw ? [(rw.ends[0][0] + rw.ends[1][0]) / 2, (rw.ends[0][1] + rw.ends[1][1]) / 2] : scenery.pack.airfield
      // the pack's latitude and longitude are those of its airfield point, not of its centre
      const field = scenery.pack.airfield
      google = new GoogleGround(googleKey, scenery.pack.centreLatLon, field, scenery.pack.centreBng[0] + field[0], { e: mid[0], n: mid[1], height: scenery.groundHeight(mid[0], mid[1]) }, scenery.pack.runways, (e, n) => scenery.groundHeight(e, n), Number(params.get('tilesmb')) || undefined, params.has('dissolve') ? params.get('dissolve') !== '0' : undefined)
      scene.add(google.group)
    } else if (which === 'own' && google) {
      google.dispose()
      google = null
      credit.textContent = scenery.pack.attribution
      tablet?.setCredit(null)
      creditPlate?.set(null)
    }
    // the sim's own ground stays until Google's has arrived (see the frame loop), so there is never no ground
    if (!google) scenery.group.visible = true
    // the sim's own trees and buildings stay, except where Google's ground turns out to have its own (see the frame loop)
    if (!google) {
      landscape?.showAll()
      features?.standOn(null, 0)
      objects.standOn(null)
    }
    groundSelect.value = which
    if (announce) {
      msg.textContent = google ? 'Ground: Google 3D, loading as you fly' : 'Ground: the sim\'s own scenery'
      msg.style.display = 'block'
      setTimeout(() => (msg.style.display = 'none'), 3500)
    }
    try {
      if (remember) localStorage.setItem('ground', which)
    } catch {
      // nothing to remember it in
    }
  }
  if (!googleKey) (groundSelect.querySelector('option[value="google"]') as HTMLOptionElement).disabled = true
  groundSelect.addEventListener('change', () => {
    setGround(groundSelect.value === 'google' ? 'google' : 'own', true)
    groundSelect.blur()
  })
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyG') setGround(google ? 'own' : 'google', true)
  })

  // wind=250/5 means from 250 degrees at 5 knots
  const [windFrom, windKt] = (params.get('wind') ?? '250/5').split('/').map(Number)
  const blowingTo = ((windFrom + 180) * Math.PI) / 180
  // What the wheels are on: the surface of the runway they are on, long grass anywhere else.
  // ?wet=1 makes everything wet.
  const wet = params.get('wet') === '1'
  const surfaceAt = (e: number, n: number): SurfaceKind => {
    for (const rw of scenery.pack.runways) {
      const [a, b] = rw.ends
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const along = ((e - a[0]) * (b[0] - a[0]) + (n - a[1]) * (b[1] - a[1])) / length
      const across = Math.abs((e - a[0]) * (b[1] - a[1]) - (n - a[1]) * (b[0] - a[0])) / length
      if (along > -10 && along < length + 10 && across < rw.widthM / 2 + 2) return rw.surface ?? 'long-grass'
    }
    return 'long-grass'
  }
  /** The wind across the nose, in words, and how far it has tilted the wing on the ground. */
  const acrossText = (m: FlightModel) => {
    const across = (world.wind.e * Math.cos(m.nose) - world.wind.n * Math.sin(m.nose)) / KT
    const side = Math.abs(across) < 1 ? '' : `, ${Math.abs(across).toFixed(0)} kt across from the ${across > 0 ? 'left' : 'right'}`
    const tilt = (m.bank * 180) / Math.PI
    return side + (m.onGround && Math.abs(tilt) > 3 ? `   WING ${Math.abs(tilt).toFixed(0)}° UP ON THE ${tilt > 0 ? 'LEFT' : 'RIGHT'}` : '')
  }
  const world: World = {
    groundHeight: (e, n) => scenery.groundHeight(e, n),
    wind: { e: Math.sin(blowingTo) * windKt * KT, n: Math.cos(blowingTo) * windKt * KT },
    surface: (e, n) => ground(surfaceAt(e, n), wet),
  }

  const model = new FlightModel(aircraft)
  // the aircraft's shadow on the ground; ?shadow=0 leaves it off
  const shadow = new AircraftShadow(sun)
  if (params.get('shadow') !== '0') scene.add(shadow.mesh)
  // Low, hazy cloud at circuit height, drifting with the wind: none unless chosen on the page
  // (or ?cloud=few, scattered or broken). Inside one the view whites out.
  const clouds = new Clouds()
  scene.add(clouds.mesh)
  const cloudSelect = document.getElementById('cloud') as HTMLSelectElement
  let cover: Cover = 'none'
  try {
    const wanted = (params.get('cloud') ?? localStorage.getItem('cloud') ?? 'none') as Cover
    if (COVERS.includes(wanted)) cover = wanted
  } catch {
    // nothing remembered
  }
  clouds.setCover(cover)
  cloudSelect.value = cover
  cloudSelect.addEventListener('change', () => {
    clouds.setCover(cloudSelect.value as Cover)
    cloudSelect.blur()
    try {
      localStorage.setItem('cloud', cloudSelect.value)
    } catch {
      // not remembered, but it still applies now
    }
  })
  const clearFog = { near: 800, far: 30000 }
  // grass-sized flecks on the ground close to the aircraft, to judge the last few feet by; ?detail=0 leaves them off
  const detail = params.get('detail') === '0' ? null : new GroundDetail(renderer.capabilities.getMaxAnisotropy())
  if (detail) scene.add(detail.mesh)
  const input = new Input(renderer, grips, rays)
  // the moving map on the dash; ?map=0 leaves it off
  const tablet = params.get('map') === '0' ? null : new Tablet(scenery, renderer.capabilities.getMaxAnisotropy())
  if (tablet) trike.mountTablet(tablet.group)
  // with no map, Google's credit still has to be on show in the headset: a small plate where the map would be
  const creditPlate = tablet ? null : new CreditPlate()
  if (creditPlate) trike.mountTablet(creditPlate.group)
  // which radio call is due, for the plaque beside the radio
  const prompter = new RadioPrompter()
  // Ticks as the wheels near the ground on landing: on unless switched off on the page (or ?ticks=0).
  const heightCue = new HeightCue()
  renderer.xr.addEventListener('sessionstart', () => heightCue.wake())
  const cueBox = document.getElementById('heightCue') as HTMLInputElement
  try {
    heightCue.enabled = (params.get('ticks') ?? localStorage.getItem('ticks') ?? '1') !== '0'
  } catch {
    heightCue.enabled = params.get('ticks') !== '0'
  }
  cueBox.checked = heightCue.enabled
  // Help with the hold-off: on unless switched off on the page (or ?flarehelp=0). See flareAssist in the flight model.
  const assistBox = document.getElementById('flareAssist') as HTMLInputElement
  const assistFull = aircraft.flareAssist
  let assistOn = params.get('flarehelp') !== '0'
  try {
    assistOn = (params.get('flarehelp') ?? localStorage.getItem('flarehelp') ?? '1') !== '0'
  } catch {
    // nothing remembered
  }
  const setAssist = (on: boolean) => {
    aircraft.flareAssist = on ? assistFull : 0
    assistBox.checked = on
  }
  setAssist(assistOn)
  assistBox.addEventListener('change', () => {
    setAssist(assistBox.checked)
    assistBox.blur()
    try {
      localStorage.setItem('flarehelp', assistBox.checked ? '1' : '0')
    } catch {
      // not remembered, but it still applies now
    }
  })
  cueBox.addEventListener('change', () => {
    heightCue.enabled = cueBox.checked
    cueBox.blur()
    try {
      localStorage.setItem('ticks', cueBox.checked ? '1' : '0')
    } catch {
      // not remembered, but it still applies now
    }
  })
  let startPoint: { position: [number, number]; heading: number } = scenery.pack.start
  const reset = () => {
    model.reset(startPoint.position[0], startPoint.position[1], startPoint.heading, world)
    input.closeThrottle()
    tablet?.reset()
    prompter.reset()
    msg.style.display = 'none'
  }
  reset()
  let remembered = params.get('ground')
  try {
    remembered ??= localStorage.getItem('ground')
  } catch {
    // nothing remembered
  }
  if (remembered === 'google') setGround('google', false)
  // from here the Enter VR button goes by the ground (see the top of this file)
  groundLoading = () => google
  letGo = () => {
    renderer.setAnimationLoop(null)
    google?.dispose()
    scenery.releasePhotos()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  addEventListener('pagehide', () => letGo?.())

  // Number keys: start from each runway end in turn (1 and 2 are the first runway's two ends, and so on).
  // (a runway for emergency use only is drawn, but is not one to start from or fly circuits to)
  const everyday = scenery.pack.runways.filter((rw) => !rw.emergencyOnly)
  const startPoints = everyday.flatMap((rw) =>
    [0, 1].map((end) => {
      const from = rw.ends[end]
      const to = rw.ends[1 - end]
      const heading = ((Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI + 360) % 360
      // the runway's own number for this direction, which an old airfield keeps even though its bearing has drifted from it
      return { position: from, heading, label: `${rw.name}, taking off on ${directions(rw, scenery.pack.patterns)[end].number}` }
    }),
  )
  // Guidance in the sky: for each direction of each runway (in the same order as the number
  // keys) there is its circuit and the overhead join into it. C (or pressing the left stick
  // in) steps through the runway directions and then to none; J (or pressing the right stick
  // in) changes between the circuit and the overhead join. It starts on the circuit for the
  // runway you start on, unless you turned guidance off last time.
  //
  // Heights. The airfield's elevation is taken as the highest point of its runways, from the
  // sim's own survey: circuit and joining heights are measured from it, and it is where the
  // altimeter reads nought on QFE. Each direction's line is then drawn from the ground at the
  // start of its own runway, so the final comes down to the threshold it is for. (Both used
  // to go by the average of a runway's two ends. At Crosland Moor, which drops 27 m end to
  // end, that put the final for 07 thirteen metres under its threshold.)
  const ends = everyday.flatMap((rw) => rw.ends.map((p) => scenery.groundHeight(p[0], p[1])))
  const elevation = ends.length ? Math.max(...ends) : scenery.groundHeight(scenery.pack.airfield[0], scenery.pack.airfield[1])
  const elevationFt = Math.round(elevation * 3.28084)
  const circuits = everyday.flatMap((rw) =>
    directions(rw, scenery.pack.patterns).map((plain) => {
      const height = scenery.groundHeight(plain.from[0], plain.from[1])
      const d = { ...plain, joinFt: scenery.pack.overheadJoinFt, deadsideMaxM: scenery.pack.deadsideMaxM, raiseM: elevation - height }
      return { direction: d, path: circuitPath(d), join: overheadJoinPath(d), height }
    }),
  )
  const markers = new CircuitMarkers((e, n) => scenery.groundHeight(e, n))
  scene.add(markers.group)
  // The radio call to make at each sign: on unless ?calls=0. ?callsign=G-ABCD flies as another aircraft.
  const station = stationFor(scenery.pack.name, scenery.pack.radio)
  // The callsign is typed into the box on the page and remembered; ?callsign= sets it too.
  let lastCallsign: string | null = null
  try {
    lastCallsign = localStorage.getItem('callsign')
  } catch {
    // nothing remembered
  }
  let callsign = tidyCallsign(params.get('callsign')) ?? tidyCallsign(lastCallsign) ?? DEFAULT_CALLSIGN
  trike.dashboard.setRegistration(callsign)
  // the radio on the dash is tuned to this airfield: its own frequency, or SafetyCom where it has none
  trike.dashboard.setFrequency(station.frequency)
  trike.dashboard.setStation(station.assumed ? `${station.name} (assumed)` : station.name)
  const withCalls = params.get('calls') !== '0'
  const nearestCircuit = (point: { position: [number, number]; heading: number }) => {
    let best = -1
    let bestScore = Infinity
    circuits.forEach((c, i) => {
      const turn = Math.abs(((c.direction.heading - point.heading + 540) % 360) - 180)
      const score = Math.hypot(c.direction.from[0] - point.position[0], c.direction.from[1] - point.position[1]) + turn * 10
      if (score < bestScore) {
        bestScore = score
        best = i
      }
    })
    return best
  }
  let circuitsOff = false
  let guidanceKind: GuidanceKind = 'circuit'
  try {
    circuitsOff = localStorage.getItem('circuits') === 'off'
    if (localStorage.getItem('guidance') === 'overhead-join') guidanceKind = 'overhead-join'
  } catch {
    // nothing remembered
  }
  let circuit = circuitsOff ? -1 : nearestCircuit(startPoint)
  // Back to the runway (R, B or Y in the headset, or after a crash) means the runway the
  // guidance is for: step the guidance to another runway and that is where you start again,
  // at its end. So there is no taxying across a big airfield to take off into wind. The
  // airfield's own starting place is kept for the direction it is on. With guidance off it
  // is wherever you last started.
  const own = scenery.pack.start
  const ownIs = nearestCircuit(own)
  if (ownIs >= 0) {
    const d = circuits[ownIs].direction
    const turn = Math.abs(((d.heading - own.heading + 540) % 360) - 180)
    // keep the airfield's own place for the runway it is on (it is often a little way in from the end)
    if (turn < 30 && Math.hypot(d.from[0] - own.position[0], d.from[1] - own.position[1]) < 150) startPoints[ownIs] = { ...startPoints[ownIs], ...own }
  }
  const startFor = (i: number) => startPoints[i] ?? startPoint
  const sameStart = (a: typeof startPoint, b: typeof startPoint) => a.position[0] === b.position[0] && a.position[1] === b.position[1] && a.heading === b.heading
  // Start again on short final instead (F, or Y in the headset): 300 m before the runway
  // the guidance is for, on the glide with the throttle closed at 60 mph, about 120 ft up. It
  // is for practising the landing itself, twenty in the time one circuit takes. After a
  // crash from one of these you go back onto final, not to the runway.
  let lastStart: 'runway' | 'final' = 'runway'
  /** The speed a practice approach starts at: 60 mph. */
  const FINAL_IAS = 60 / 2.23694
  const startOnFinal = (afterCrash = false) => {
    const c = circuits[circuit >= 0 ? circuit : nearestCircuit(startPoint)]
    if (!c) return
    const d = c.direction
    const from = finalStart(d, c.path, c.height, world.groundHeight)
    reset()
    model.startInAir(from.e, from.n, from.u, d.heading, FINAL_IAS, -Math.atan(from.slope), world)
    lastStart = 'final'
    if (!afterCrash) {
      const out = `${Math.round(from.outM / 10) * 10} m out, ${Math.round(((from.u - c.height) * 3.28084) / 10) * 10} ft above the threshold`
      msg.textContent = `On final for runway ${d.number}: ${out}, throttle closed. ${from.note}`
      msg.style.display = 'block'
      setTimeout(() => (msg.style.display = 'none'), 4000)
      tablet?.setNotice(`On final, runway ${d.number}`, [`${out}`, 'throttle closed, 60 mph', from.note].filter(Boolean), '#ffe9a8', 5)
    }
  }
  const restart = (afterCrash = false) => {
    if (afterCrash && lastStart === 'final') return startOnFinal(true)
    lastStart = 'runway'
    const from = startFor(circuit)
    const moved = !sameStart(from, startPoint)
    startPoint = from
    reset()
    // after a crash the map is already saying what happened and where you are being put
    if (moved && circuit >= 0 && !afterCrash) {
      msg.textContent = `Runway ${circuits[circuit].direction.number}`
      tablet?.setNotice(msg.textContent, [], '#ffe9a8', 3)
      msg.style.display = 'block'
      setTimeout(() => (msg.style.display = 'none'), 2500)
    }
  }
  // The sun is put where it does most good for the runway in use: behind and to the right
  // of the approach and fairly low, so that the aircraft's shadow lies on the ground ahead
  // and to the left, in view all the way down final and through the hold-off. The shadow is
  // the best cue for height there is, and with the sun in one fixed place it was out of
  // sight on most runways. ?sun=fixed leaves it in the south-west as before.
  const aimSun = (runwayHeading: number) => {
    if (params.get('sun') === 'fixed') return
    const bearing = ((runwayHeading + SUN_ROUND_DEG) * Math.PI) / 180
    const up = (SUN_UP_DEG * Math.PI) / 180
    sun.set(Math.sin(bearing) * Math.cos(up), Math.sin(up), -Math.cos(bearing) * Math.cos(up))
    ;(sky.material as THREE.ShaderMaterial).uniforms.sun.value.copy(sun)
    lights[0].position.copy(sun).multiplyScalar(100)
    shadow.setSun(sun)
  }
  const showCircuit = (announce: boolean) => {
    const c = circuits[circuit]
    const inUse = c ?? circuits[nearestCircuit(startPoint)]
    if (inUse) aimSun(inUse.direction.heading)
    // the cloud sits at the height of the circuit for the runway in use
    if (inUse) clouds.setLevel(elevation + inUse.direction.heightFt / 3.28084)
    // some airfields' own circuits say the textbook overhead join is not to be offered
    const noJoin = c?.direction.pattern?.overheadJoin === false
    const join = guidanceKind === 'overhead-join' && !noJoin
    const path = c ? (join ? c.join : c.path) : undefined
    const calls = c && withCalls ? radioCalls(station, callsign, c.direction, overheadFt(c.direction)) : undefined
    markers.show(c?.direction ?? null, path, c?.height, calls)
    prompter.setGuidance(c && path && calls ? { kind: join ? 'overhead-join' : 'circuit', path, runwayHeight: c.height, calls } : null)
    if (c && path) {
      const d = c.direction
      const ft = (n: number) => n.toLocaleString('en-GB')
      // Heights are above the airfield, as the signs give them and as the altimeter reads on
      // QFE; what the same height is on QNH follows, to the nearest 10 ft. Each figure has its
      // "ft" and the setting after it, as a plate has: "QNH 1,380" alone read as a pressure
      // setting, which no altimeter could be given. A circuit nobody has published, or a join
      // that is only the textbook one, says so: in the headset this band is the only place it
      // can be read. The join's two heights have an arrow between them, not "then", because
      // the band is squeezed to leave room for the leg's name and is long enough already.
      const qnh = (above: number) => ft(Math.round((elevationFt + above) / 10) * 10)
      const title = join
        ? `JOIN ${d.number} ${d.hand.toUpperCase()}-HAND · ${ft(overheadFt(d))} → ${ft(d.heightFt)} ft QFE · ${qnh(overheadFt(d))} → ${qnh(d.heightFt)} ft QNH${joinIsTextbook(d) ? ' · TEXTBOOK' : ''}`
        : `CIRCUIT ${d.number} ${d.hand.toUpperCase()}-HAND · ${ft(d.heightFt)} ft QFE · ${qnh(d.heightFt)} ft QNH${d.assumed ? ' · ASSUMED' : ''}${d.pattern?.note ? ` · ${d.pattern.note.toUpperCase()}` : ''}`
      tablet?.setGuidance({ kind: join ? 'overhead-join' : 'circuit', title, path, runwayHeight: c.height })
      // In the headset the page's own message cannot be seen, so the choice is named across
      // the map too, with how to start on that runway if it is not the one you last started on.
      if (announce) {
        const elsewhere = !sameStart(startFor(circuit), startPoint)
        const key = renderer.xr.isPresenting ? 'B or Y' : 'R'
        const doubt = join ? (joinIsTextbook(d) ? ['The textbook join: none is published for this airfield'] : []) : d.assumed ? ['Assumed: no circuit is published or set for this runway'] : []
        tablet?.setNotice(`${join ? 'Overhead join' : 'Circuit'} ${d.number} ${d.hand}-hand`, [...doubt, ...(elsewhere ? [`${key}: start on runway ${d.number}`] : [])], '#ffe9a8', 5)
      }
    } else {
      tablet?.setGuidance(null)
      if (announce) tablet?.setNotice('Guidance off', [], '#ffe9a8', 3)
    }
    if (announce) {
      const noJoinNote = noJoin && guidanceKind === 'overhead-join' ? `No overhead join is set for runway ${c.direction.number} here, so this is the circuit. ` : ''
      msg.textContent = !c ? 'Guidance off' : join ? `Overhead join: ${describeJoin(c.direction)}` : `${noJoinNote}Circuit: ${describeCircuit(c.direction)}`
      msg.style.display = 'block'
      setTimeout(() => (msg.style.display = 'none'), 4500)
    }
    try {
      localStorage.setItem('circuits', c ? 'on' : 'off')
      localStorage.setItem('guidance', guidanceKind)
    } catch {
      // nothing to remember it in
    }
  }
  showCircuit(false)

  // The altimeter: QFE (nought on the airfield, so it reads what the circuit signs say) or
  // QNH (height above the sea). Chosen on the page, or with Q, and remembered; ?alt=qnh sets
  // it too. The sim's air is a standard day, so QNH is 1013 and QFE is whatever that makes
  // the pressure at the airfield's elevation. (It used to read above the sea only, with
  // 1013 painted in its window: at Oxenhope a sign saying 1,000 ft against a dial at 2,080.)
  const altSelect = document.getElementById('altimeter') as HTMLSelectElement
  const qfeHpa = 1013.25 * (1 - 2.25577e-5 * elevation) ** 5.25588
  let altSetting: 'QFE' | 'QNH' = 'QFE'
  try {
    if ((params.get('alt') ?? localStorage.getItem('altimeter') ?? 'qfe').toLowerCase() === 'qnh') altSetting = 'QNH'
  } catch {
    if (params.get('alt')?.toLowerCase() === 'qnh') altSetting = 'QNH'
  }
  const setAltimeter = (setting: 'QFE' | 'QNH', announce: boolean) => {
    altSetting = setting
    const datum = setting === 'QFE' ? elevation : 0
    trike.dashboard.setAltimeter(setting, datum, setting === 'QFE' ? qfeHpa : 1013)
    tablet?.setAltimeter(setting, datum, elevation)
    altSelect.value = setting.toLowerCase()
    if (announce) {
      const reads = setting === 'QFE' ? `height above the airfield (elevation ${elevationFt.toLocaleString('en-GB')} ft)` : 'height above the sea'
      msg.textContent = `Altimeter on ${setting} ${Math.round(setting === 'QFE' ? qfeHpa : 1013)}: it reads ${reads}`
      msg.style.display = 'block'
      setTimeout(() => (msg.style.display = 'none'), 4000)
      tablet?.setNotice(`Altimeter: ${setting} ${Math.round(setting === 'QFE' ? qfeHpa : 1013)}`, [`Reads ${reads}`], '#ffe9a8', 4)
      try {
        localStorage.setItem('altimeter', setting.toLowerCase())
      } catch {
        // not remembered, but it still applies now
      }
    }
  }
  setAltimeter(altSetting, false)
  altSelect.addEventListener('change', () => {
    setAltimeter(altSelect.value === 'qnh' ? 'QNH' : 'QFE', true)
    altSelect.blur()
  })
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyQ' && !e.repeat) setAltimeter(altSetting === 'QFE' ? 'QNH' : 'QFE', true)
  })

  // What about this airfield is a guess or has not been checked. The page said some of it,
  // for a few seconds at the start, and the headset said none: there the circuit, the runway
  // and the frequency all looked equally sure. So it goes across the map at the start and
  // again on going into the headset.
  const doubts: string[] = []
  if (scenery.pack.runways.some((r) => !r.confirmed)) doubts.push('Runway positions: from OpenStreetMap, not checked')
  const guessed = circuits.filter((c) => c.direction.assumed).map((c) => c.direction.number)
  if (guessed.length) doubts.push(`Circuit${guessed.length > 1 ? 's' : ''} ${guessed.length === circuits.length ? '' : `for ${guessed.join(', ')} `}assumed: left-hand at 1,000 ft`)
  if (circuits.some((c) => joinIsTextbook(c.direction) && c.direction.pattern?.overheadJoin !== false)) doubts.push('Overhead join: the textbook one, none published')
  if (station.assumed) doubts.push(`Radio: nothing recorded, so SafetyCom ${station.frequency}`)
  const sayDoubts = () => {
    if (doubts.length) tablet?.setNotice('Not checked here', [...doubts, 'Check the airfield\'s own briefing'].slice(0, 5), '#ffb347', 14)
  }
  sayDoubts()
  renderer.xr.addEventListener('sessionstart', sayDoubts)
  // The weights on board: changing one changes the weight it flies at there and then, and the fuel gauge.
  const loaded = document.getElementById('loaded')!
  const loadBoxes = (['emptyKg', 'pilotKg', 'fuelL'] as const).map((key) => ({ key, box: document.getElementById(key) as HTMLInputElement }))
  const showLoad = () => {
    for (const { key, box } of loadBoxes) box.value = String(load[key])
    aircraft.massKg = quikR(twoUp ? 2 : 1, load).massKg
    trike.dashboard.setFuel(load.fuelL / TANK_L)
    const solo = Math.round(loadedKg(load))
    const over = aircraft.massKg > aircraft.mtowKg + 0.5 ? ` · over the ${aircraft.mtowKg} kg maximum` : ''
    loaded.textContent = twoUp ? `${solo} kg solo · two up ${Math.round(aircraft.massKg)} kg${over}` : `${solo} kg all up${over}`
    loaded.style.color = over ? '#ffb347' : ''
  }
  showLoad()
  for (const { key, box } of loadBoxes) {
    // typing here must not also fly the aircraft or pick a runway: the keys stop at the box
    for (const kind of ['keydown', 'keyup'] as const) box.addEventListener(kind, (e) => e.stopPropagation())
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') box.blur()
    })
    box.addEventListener('change', () => {
      load = tidyLoad({ ...load, [key]: box.value })
      try {
        localStorage.setItem('load', JSON.stringify(load))
      } catch {
        // not remembered, but it still applies now
      }
      showLoad()
    })
  }
  const callsignBox = document.getElementById('callsign') as HTMLInputElement
  callsignBox.value = callsign
  // typing here must not also fly the aircraft: the keys stop at the box
  for (const kind of ['keydown', 'keyup'] as const) callsignBox.addEventListener(kind, (e) => e.stopPropagation())
  callsignBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') callsignBox.blur()
  })
  callsignBox.addEventListener('change', () => {
    callsign = tidyCallsign(callsignBox.value) ?? DEFAULT_CALLSIGN
    callsignBox.value = callsign
    try {
      localStorage.setItem('callsign', callsign)
    } catch {
      // not remembered, but it still applies now
    }
    trike.dashboard.setRegistration(callsign)
    showCircuit(false)
  })

  addEventListener('keydown', (e) => {
    const pick = startPoints[Number(e.code.replace('Digit', '')) - 1]
    if (!e.code.startsWith('Digit') || !pick) return
    startPoint = pick
    lastStart = 'runway'
    if (circuit >= 0) {
      circuit = nearestCircuit(pick)
      showCircuit(false)
    }
    reset()
    msg.textContent = `Runway ${pick.label}`
    msg.style.display = 'block'
    setTimeout(() => (msg.style.display = 'none'), 2500)
  })
  Object.assign(window, { sim: { model, input, scenery, world, rig, camera, renderer, reset, objects, landscape, features, google: () => google } })

  // P freezes the flight, to look around or to compare the view with a photo
  let paused = false
  // The flight also stops while the headset is not being flown from: with its own menu up
  // (the controllers then belong to the menu), or after leaving VR. It used to fly on by
  // itself, and you came back to a wreck. It carries on when the menu is closed, or on
  // going back in; out of the headset, P carries on too.
  let away = false
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyP' || e.repeat) return
    paused = away ? false : !paused
    away = false
    msg.textContent = 'Paused. P to carry on.'
    msg.style.display = paused ? 'block' : 'none'
  })
  // The headset's own recentre (holding its menu button) moves where it measures from, and
  // the pilot was left sitting off to one side of the seat. Put them back in it.
  let reseat = false
  renderer.xr.addEventListener('sessionstart', () => {
    away = false
    msg.style.display = paused ? 'block' : 'none'
    const session = renderer.xr.getSession()
    renderer.xr.getReferenceSpace()?.addEventListener('reset', () => (reseat = true))
    session?.addEventListener('visibilitychange', () => {
      away = session.visibilityState !== 'visible'
      if (away) tablet?.setNotice('Paused', ['while the headset menu is up'], '#ffe9a8', 3)
    })
  })
  renderer.xr.addEventListener('sessionend', () => {
    backToPage()
    away = true
    msg.textContent = 'Out of the headset: paused. Enter VR again to carry on, or press P.'
    msg.style.display = 'block'
  })
  Object.assign((window as unknown as { sim: object }).sim, { trike, tablet, shadow, clouds, scene, pause: (on: boolean) => (paused = on) })

  // the longest step the flight is moved on by; each frame is moved on by exactly its own length (see sim/pace.ts)
  const STEP = 1 / 120
  let last = performance.now()
  // How much of the wing's tilt the cockpit takes: half on its wheels, all of it in the air.
  // Eased between the two. It used to change in one frame as the wheels left the ground or
  // met it, so in a crosswind the whole cockpit jumped several degrees at lift-off and touchdown.
  let leanShare = 0.5
  let crashedFor = 0
  let sincePrompt = 1
  const landing: { seen: Touchdown | null; first: Touchdown | null; worst: Touchdown | null; bounces: number; rose: number; at: number; crash: string; hide: number } = {
    seen: null,
    first: null,
    worst: null,
    bounces: 0,
    rose: 0,
    at: -Infinity,
    crash: '',
    hide: 0,
  }
  // After a landing on a runway the roll-out is followed: how far it took to stop and how
  // much runway was left, or that it ran off the end or the side. Nothing used to be said of
  // either, so a landing that would have gone through the far hedge was simply "good".
  let rolling: { spot: Spot; report: LandingReport; colour: string; from: number } | null = null
  let frames = 0
  let fps = 0
  let fpsClock = 0

  // A screenshot, to show what is wrong: what the pilot is looking at, kept on the machine
  // the sim is served from with a note of where it was taken (see screenshot.ts).
  const shots = new Screenshots()
  const takeShot = async () => {
    const say = (text: string, seconds: number) => {
      msg.textContent = text
      msg.style.display = 'block'
      setTimeout(() => (msg.style.display = 'none'), seconds * 1000)
      tablet?.setNotice(text, [], '#ffe9a8', seconds)
    }
    try {
      // Where the aircraft is, noted now: the picture takes a while to be made ready (five
      // seconds in the headset, by which time a landing aircraft is 140 m further on).
      const ground = world.groundHeight(model.e, model.n)
      const [ce, cn] = scenery.pack.centreBng
      const where = {
        airfield: scenery.pack.id,
        ground: google ? ('google' as const) : ('own' as const),
        view: renderer.xr.isPresenting ? ('headset' as const) : ('page' as const),
        at: [model.e, model.n, model.u] as [number, number, number],
        bng: [ce + model.e, cn + model.n] as [number, number],
        aglFt: (model.u - ground) / 0.3048,
        headingDeg: (((model.heading * 180) / Math.PI) % 360 + 360) % 360,
        fps,
        options: location.search,
        status: google ? `Google 3D ground: ${google.status}` : `${((scenery.triangles + (landscape?.triangles ?? 0)) / 1000).toFixed(0)}k triangles (${quality})`,
      }
      const taken = await shots.take(renderer, scene, camera)
      if (!taken) return
      const kept = await keepShot(taken.picture, {
        ...where,
        eye: [taken.eye.x, -taken.eye.z, taken.eye.y],
        lookDeg: ((Math.atan2(taken.look.x, -taken.look.z) * 180) / Math.PI + 360) % 360,
        lookUpDeg: (Math.asin(Math.max(-1, Math.min(1, taken.look.y))) * 180) / Math.PI,
      })
      say(`Screenshot ${kept} kept`, 2.5)
    } catch (err) {
      say(`Screenshot not kept: ${err instanceof Error ? err.message : err}`, 5)
    }
  }

  renderer.setAnimationLoop((stamp?: number) => {
    // The time the browser gives for the frame, where it gives one: in the headset that is
    // steady from frame to frame, where the clock read part-way through a frame is not.
    const now = typeof stamp === 'number' && stamp > 0 ? stamp : performance.now()
    const dt = Math.min(Math.max(0, (now - last) / 1000), 0.1)
    last = now

    const still = paused || away
    input.update(dt)
    if (reseat) {
      recentre()
      reseat = false
    }
    if (input.recentreRequested) {
      recentre()
      input.captureNeutral()
      input.recentreRequested = false
    }
    if (model.crashed) {
      crashedFor += dt
      const detail = landing.crash && /landing/i.test(model.crashed) ? landing.crash : ''
      msg.textContent = `${model.crashed}${detail ? ` (${detail})` : ''}. Back to the runway…`
      msg.style.display = 'block'
      // The page's message cannot be seen in the headset, where being put back on the runway
      // with no reason given looks like a fault. So the map says why, and goes on saying it
      // for a few seconds after the restart.
      const [what, how] = model.crashed.split(': ')
      const back = lastStart === 'final' ? 'Back onto final' : circuits[circuit] ? `Back to runway ${circuits[circuit].direction.number}` : 'Back to the runway'
      tablet?.setNotice(what, [how, detail, back].filter(Boolean), '#ff5a4f', 6)
    }
    if (input.resetRequested || crashedFor > 3) {
      restart(crashedFor > 3)
      crashedFor = 0
      input.resetRequested = false
    }
    if (input.finalRequested) {
      startOnFinal()
      crashedFor = 0
      input.finalRequested = false
    }

    const pace = paces(still ? 0 : dt, STEP)
    for (let k = 0; k < pace.count; k++) model.step(pace.each, input.out, world)

    // How did that landing go? Judged as the wheels meet the ground. If they meet it again
    // within a few seconds it is the same landing, and the worst arrival of the lot is the one
    // that counts. It is a bounce only if it came well off the ground in between: the wheels
    // skimming an inch or two as the speed goes is not one (see BOUNCE_M).
    if (!model.onGround) landing.rose = Math.max(landing.rose, model.u - world.groundHeight(model.e, model.n))
    const touched = model.touchdown
    if (touched && touched !== landing.seen) {
      landing.seen = touched
      const again = landing.first !== null && now / 1000 - landing.at < 6
      landing.bounces = again ? landing.bounces + (landing.rose > BOUNCE_M ? 1 : 0) : 0
      landing.rose = 0
      if (!again || !landing.first) landing.first = touched
      landing.worst = again && landing.worst && landing.worst.sinkMs > touched.sinkMs ? landing.worst : touched
      landing.at = now / 1000
      const spot = spotOn(landing.first, scenery.pack.runways)
      const report = gradeLanding(landing.worst, aircraft, spot, landing.bounces)
      if (model.crashed) {
        landing.crash = `${report.lines[0]}`
        rolling = null
      } else {
        const colour: Record<Grade, string> = { gentle: '#86ff5c', good: '#86ff5c', firm: '#ffffff', heavy: '#ffb347', damaging: '#ff5a4f', crash: '#ff5a4f' }
        rolling = spot && spot.alongM >= 0 ? { spot, report, colour: colour[report.grade], from: rolling && again ? rolling.from : spot.alongM } : null
        tablet?.setNotice(report.title, [...report.lines, ...report.remarks.map((r) => `· ${r}`)], colour[report.grade], 14)
        msg.textContent = [report.title, ...report.lines, ...report.remarks].join('. ')
        msg.style.display = 'block'
        clearTimeout(landing.hide)
        landing.hide = window.setTimeout(() => (msg.style.display = 'none'), 12000)
      }
    }

    if (rolling && (model.crashed || !model.touchdown)) rolling = null
    // put back on the runway or onto final: the last landing is over, and the next touchdown
    // is not a bounce of it (within six seconds of a crash it used to be counted as one, and
    // was reported with the crash's figures)
    if (!model.touchdown && landing.seen) {
      landing.seen = landing.first = landing.worst = null
      landing.bounces = 0
    }
    if (rolling && model.onGround) {
      const where = rollOut(rolling.spot, model.e, model.n)
      const { spot, report } = rolling
      const mph = Math.round(model.v * 2.23694)
      if (where.off && mph >= 10) {
        // still going at more than a fast walk as it left the runway
        const title = where.off === 'end' ? `Ran off the end of runway ${spot.number}` : `Ran off the side of runway ${spot.number}`
        const lines = [`still doing ${mph} mph`, `touched down ${Math.round(rolling.from)} m in, of ${Math.round(spot.lengthM)} m`, report.title]
        tablet?.setNotice(title, lines, '#ff5a4f', 12)
        msg.textContent = `${title}, ${lines.join('. ')}`
        msg.style.display = 'block'
        clearTimeout(landing.hide)
        landing.hide = window.setTimeout(() => (msg.style.display = 'none'), 12000)
        rolling = null
      } else if (model.v < 1) {
        const stopped = `stopped in ${Math.round(where.alongM - rolling.from)} m, with ${Math.round(where.leftM)} m of the runway left`
        tablet?.setNotice(report.title, [...report.lines, stopped, ...report.remarks.map((r) => `· ${r}`)], rolling.colour, 12)
        msg.textContent = [report.title, ...report.lines, stopped, ...report.remarks].join('. ')
        msg.style.display = 'block'
        clearTimeout(landing.hide)
        landing.hide = window.setTimeout(() => (msg.style.display = 'none'), 12000)
        rolling = null
      } else if (where.off) {
        rolling = null
      }
    }

    // with Google's ground showing, near the surface the view rides on it; see GoogleGround.rideHeight
    const under = world.groundHeight(model.e, model.n)
    const ride = google ? google.rideHeight(model.e, model.n, under, model.u - under, dt) : 0
    rig.position.set(model.e, model.u + aircraft.eyeHeightM + ride, -model.n)
    // On its wheels the trike only leans a little as the wind lifts the wing; in the air it banks with it.
    leanShare += ((model.onGround ? 0.5 : 1) - leanShare) * Math.min(1, dt / LEAN_EASE_S)
    rig.rotation.set(model.pitch, -model.nose, -model.bank * leanShare)
    sky.position.copy(rig.position)
    // The cloud drifts with the wind. In it, everything further than a few tens of metres is
    // lost in white: the fog closes in and the sky goes the colour of the cloud.
    clouds.update(still ? 0 : dt, world.wind, rig.position)
    const fog = scene.fog as THREE.Fog
    fog.near = clearFog.near * (3 / clearFog.near) ** clouds.veil
    fog.far = clearFog.far * (90 / clearFog.far) ** clouds.veil
    fog.color.copy(HORIZON).lerp(CLOUD, Math.min(1, clouds.veil * 1.5))
    ;(sky.material as THREE.ShaderMaterial).uniforms.veil.value = clouds.veil
    // the guidance in the sky is lost with everything else
    markers.group.visible = clouds.veil < 0.6
    markers.face(rig.position)
    shadow.update(model, world.groundHeight, google ? google.under : 0)
    detail?.update(model.e, model.n, model.u, world.groundHeight, google ? google.under : 0)
    trike.update(dt, model, input.out, input.barAt, input.barHome)
    if (input.circuitRequested) {
      circuit = circuit + 1 >= circuits.length ? -1 : circuit + 1
      showCircuit(true)
      input.circuitRequested = false
    }
    if (input.joinRequested) {
      // with guidance off, this turns it on for the runway you started from
      if (circuit < 0) circuit = nearestCircuit(startPoint)
      else guidanceKind = guidanceKind === 'circuit' ? 'overhead-join' : 'circuit'
      showCircuit(true)
      input.joinRequested = false
    }
    if (input.zoomRequested) tablet?.zoomBy(input.zoomRequested)
    input.zoomRequested = 0
    tablet?.update(still ? 0 : dt, model)
    if (!still) heightCue.update(dt, model.u - world.groundHeight(model.e, model.n), model.onGround)
    // the call that is due is looked at five times a second, which is plenty
    sincePrompt += still ? 0 : dt
    if (sincePrompt >= 0.2) {
      trike.dashboard.setPrompt(prompter.update(sincePrompt, model))
      sincePrompt = 0
    }
    objects.update(now / 1000, world.wind, rig.position)
    features?.update(still ? 0 : dt, world.wind, rig.position)
    if (google) {
      google.update(dt, camera, renderer, rig.position)
      const ground3d = google
      scenery.group.visible = !ground3d.ready && !scenery.photosReleased
      // in a headset, once Google's ground has taken over, the sim's own photos are only taking up room
      if (isHeadset && ground3d.ready && tablet) scenery.releasePhotos()
      if (ground3d.matched) {
        const surface = (e: number, n: number) => ground3d.surfaceAt(e, n)
        for (const c of ground3d.takeChanges()) {
          landscape?.groundChanged(c.e0, c.e1, c.n0, c.n1, c.piece, c.inView, c.across, c.settled)
          features?.groundChanged(c.e0, c.e1, c.n0, c.n1, c.piece, c.inView, c.across, c.settled)
          objects.groundChanged(c.e0, c.e1, c.n0, c.n1, c.piece, c.inView, c.across, c.settled)
        }
        landscape?.matchGoogle(dt, model.e, model.n, surface)
        features?.standOn(surface, dt, model.e, model.n)
        objects.standOn(surface, model.e, model.n, dt)
      }
      if (google.failed) {
        const why = google.failed
        setGround('own', false, false)
        msg.textContent = `Google 3D ground could not be loaded (${why}). Back to the sim's own scenery.`
        msg.style.display = 'block'
        setTimeout(() => (msg.style.display = 'none'), 8000)
        tablet?.setNotice('Google 3D ground could not be loaded', ["On the sim's own scenery", why.slice(0, 60)], '#ffb347', 10)
      }
    }

    frames++
    fpsClock += dt
    if (fpsClock >= 0.5) {
      fps = frames / fpsClock
      frames = 0
      fpsClock = 0
      const agl = model.u - world.groundHeight(model.e, model.n)
      hud.textContent =
        `${aircraft.name} ${Math.round(aircraft.massKg)} kg${twoUp ? ' (two up)' : ''}   ${model.onGround ? `on ${describe(surfaceAt(model.e, model.n), wet)}` : model.stalled ? 'STALLED' : 'flying'}` +
        // how the wind lies across the nose, and on the wheels whether it is getting under the wing
        `   wind ${String(Math.round(windFrom) % 360 || 360).padStart(3, '0')}/${Math.round(windKt)}${acrossText(model)}\n` +
        `airspeed ${(model.ias * 2.23694).toFixed(0).padStart(3)} mph    altitude ${(model.u * 3.28084).toFixed(0).padStart(5)} ft` +
        `   above ground ${(agl * 3.28084).toFixed(0).padStart(4)} ft\n` +
        `climb ${(model.climb * 196.85).toFixed(0).padStart(5)} ft/min   heading ${((model.nose * 180) / Math.PI).toFixed(0).padStart(3, '0')}°` +
        `   engine ${(Math.round(model.rpm / 10) * 10).toFixed(0).padStart(4)} rpm` +
        `${model.rpm > aircraft.maxContinuousRpm + 25 ? ' (take-off power only)' : ''}\n` +
        `bar ${input.out.pitch >= 0 ? 'in ' : 'out'} ${Math.abs(input.out.pitch * 100).toFixed(0).padStart(3)}%` +
        `   roll ${(input.out.roll * 100).toFixed(0).padStart(4)}%   ${fps.toFixed(0)} fps   ` +
        (google ? `Google 3D ground: ${google.status}` : `${((scenery.triangles + (landscape?.triangles ?? 0)) / 1000).toFixed(0)}k triangles (${quality})`)
      if (google) {
        // Google's name and the copyright line it sends have to stay on show
        // in the headset the map is the only place to read how the tiles are doing
        const [held, allowed] = google.memory
        const line = `3D ground: ${google.credit}`
        const missing = google.notLoaded
        const onMap = googleCredit(google.credit, `${google.memoryFull ? 'TILE MEMORY FULL · ' : ''}${missing ? `${missing} TILES DID NOT LOAD, TRYING AGAIN · ` : ''}${held}/${allowed} MB`)
        if (credit.textContent !== line) credit.textContent = line
        tablet?.setCredit(onMap)
        creditPlate?.set(onMap)
      }
    }

    // every picture this frame needs goes to the graphics chip now: one sent part-way through
    // the frame makes the outlines of all that is already drawn sparkle in the headset
    early.send(renderer, scene)
    renderer.render(scene, camera)
    if (input.shotRequested) {
      input.shotRequested = false
      void takeShot()
    }
  })
}

start().catch((err) => {
  hud.textContent = `Could not start: ${err.message}`
  console.error(err)
})
