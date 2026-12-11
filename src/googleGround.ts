import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { Scheduler, TilesRenderer } from '3d-tiles-renderer'
import { GLTFExtensionsPlugin, GoogleCloudAuthPlugin, ReorientationPlugin, TileCompressionPlugin, TilesFadePlugin } from '3d-tiles-renderer/plugins'
import { ViewRide } from './ride'
import { SETTLED_AFTER, type Sounded } from './googleMatch'
import { BEYOND_M, type RunwayStrip } from './runwayGround'

// Google's Photorealistic 3D Tiles as the ground you see, in place of the sim's own
// photos-on-LIDAR scenery. Only the look changes: the wheels and the altimeter still use
// the sim's own heights.
//
// The tiles are streamed as you fly and held in memory only. Google's terms do not allow
// them to be saved, and its name and the copyright line it sends must stay on screen.
// Each time this is switched on counts as one session against the key's monthly allowance.
//
// Google's world is a globe measured from the centre of the earth; the sim's is a flat
// sheet of National Grid metres. They are lined up at the airfield, the one point of a
// scenery pack whose latitude and longitude are known exactly:
// - turned so that grid north, not true north, is "north" (they differ by up to a few
//   degrees away from the grid's central meridian at 2°W);
// - scaled by the grid's scale factor there (a few parts in ten thousand);
// - raised or lowered so that Google's ground meets the sim's at the runways. Google
//   measures height from the ellipsoid, about 50 m below sea level over Britain, and its
//   ground is a metre or two out here and there, so this is measured, not looked up.
//
// Under each runway Google's ground is then pressed flat onto the sim's own (see `press`).
// Its runway is otherwise whatever it happened to make of it: lumps where aircraft stood
// on the day it was photographed, and a step of a metre or two wherever a sharp tile meets
// a blurred one, which moves along the runway ahead of you as you go.
// Away from the middle the globe curves down from the flat sheet: about 8 m at 10 km and
// 30 m at 20 km. Out there Google's ground sits that far below where the wheels would touch.

/** A first guess at how far the ellipsoid lies below sea level, metres. It is corrected by measuring. */
const GEOID_GUESS = 50
/**
 * Tiles are also kept loaded to either side of where you are looking, so that turning your
 * head does not show them arriving. Two extra views do it, turned this far left and right
 * of the head and this wide, which together reach about 100° each side and 57° up and down.
 */
const MARGIN_TURN = Math.PI / 4
const MARGIN_FOV = 115
/** How fine the tiles in that margin are, against the ones you are looking at, and how far out it reaches, metres. */
const MARGIN_DETAIL = 0.5
const MARGIN_REACH = 8000
/** In a headset the margin asks for less, to leave memory for what is in view. */
const HEADSET_MARGIN_DETAIL = 0.35
const HEADSET_MARGIN_REACH = 4000
/**
 * Tiles whose nearest part is further than this from the aircraft are not drawn, metres.
 * The haze is complete by 30 km, so they would only be haze-coloured shapes anyway. What
 * matters is that it goes by distance from the aircraft: left alone, far tiles are cut off
 * by the end of the view, 100 km away, which is a flat sheet square to where you are
 * looking, so hills near it came and went as the head turned. In the headset that was a
 * band of low cloud shivering on the horizon.
 */
const DRAW_WITHIN = 31000

/**
 * How much memory the tiles may take, in megabytes: on the page, and in a headset. The
 * library's own 400 MB filled up within half a minute of looking around, and once it is
 * full nothing new can sharpen: wherever you flew next stayed blurred, with its coarse
 * ground metres out in height. (Seen at East Fortune: sharp at the airfield, blurred from
 * the museum eastwards, and the aircraft there buried to their fins.)
 */
const MEMORY_MB = { page: 1200, headset: 500 }

/** A tile narrower than this, metres, is a fine one: what Google shows from circuit height and below. */
const FINE_TILE = 120
/**
 * Tiles narrower than this, metres, are what Google shows close to. Once the height of its
 * ground has been taken from these it is settled. (Not from anything coarser: at Rufforth
 * the 90 m tiles lie as much as 2.5 m above the 45 m ones.)
 */
const CLOSE_TILE = 60
/** A tile that did not come is asked for again after this long, seconds; then twice as long each time, up to the longest. */
const RETRY_FIRST_S = 5
const RETRY_LONGEST_S = 60
/** Getting started at all is tried this many times, this far apart, before giving up. */
const START_TRIES = 3
const START_RETRY_S = 4
/** Google's ground is pressed fully flat to this far outside a runway's edge, metres, and eased back to its own over the next few. */
/**
 * A sounding from a tile no wider than this is taken as it comes, metres. From a wider one,
 * or when nothing is met at all, every piece being shown is tried in turn: see `sound`.
 */
const SOUND_FINE = 200
const FLAT_SIDE = 3.5
const FLAT_FADE = 12
/** A coarse tile has few corners, so it is pressed flat further out, by the distance between them: up to this, metres. */
const FLAT_REACH = 40

type Point = [number, number]

/** A runway as the pressing needs it. */
interface Strip {
  a: Point
  /** One metre along it. */
  u: Point
  length: number
  half: number
  mid: Point
}

/** The corners of one piece of Google's ground that lie on or beside a runway, and what has been done to them. */
interface Pressed {
  geometry: THREE.BufferGeometry
  position: THREE.BufferAttribute
  index: Uint32Array
  /** Each corner as Google sent it, in the piece's own measure. */
  own: Float32Array
  /** How fully each is pressed, 0 to 1. */
  weight: Float32Array
  /** The sim's ground height at each, metres above sea level. */
  target: Float32Array
  /** Google's height at each before any raising of its ground, metres. */
  height: Float32Array
  /** The move, in the piece's own measure, that raises a corner by one metre. */
  up: THREE.Vector3
  /** How far Google's ground was raised when this was last pressed. */
  lift: number
  across: number
  /** How far Google's ground must be raised for this piece to meet the sim's runway: the middle one of its corners on the runway itself. */
  need: number
  /** How many corners that is the middle of. */
  count: number
}

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/** A change to Google's ground: where, and what is there now (see `takeChanges`). */
export interface Changed {
  e0: number
  e1: number
  n0: number
  n1: number
  piece: number
  inView: boolean
  settled: boolean
  across: number
}

/** The middle value, each counted as many times as its weight. */
function middle(values: { value: number; weight: number }[]): number {
  const sorted = [...values].sort((a, b) => a.value - b.value)
  const half = sorted.reduce((sum, v) => sum + v.weight, 0) / 2
  let run = 0
  for (const v of sorted) {
    run += v.weight
    if (run >= half) return v.value
  }
  return sorted[sorted.length - 1].value
}

export interface GroundAnchor {
  e: number
  n: number
  /** The sim's own height of the ground here, metres above sea level. */
  height: number
}

export class GoogleGround {
  readonly group = new THREE.Group()
  /** Set when the tiles cannot be fetched (a bad key, no network, allowance used up). */
  failed: string | null = null
  /** True once Google's ground has been matched to the sim's at the anchor. */
  matched = false
  private readonly tiles: TilesRenderer
  private readonly draco = new DRACOLoader()
  private readonly ray = new THREE.Raycaster()
  private sinceMeasure = 0
  /** The views the tiles are chosen for: the page's camera, or the headset's two eyes. */
  private watched: THREE.Camera[] = []
  /** True in a headset's browser, where memory is shorter and a dissolve reads badly. */
  private readonly headset = /OculusBrowser|Quest|Pico|VisionOS/i.test(navigator.userAgent)
  private readonly margins = [MARGIN_TURN, -MARGIN_TURN].map((turn) => {
    const view = new THREE.PerspectiveCamera(MARGIN_FOV, 1, 1, this.headset ? HEADSET_MARGIN_REACH : MARGIN_REACH)
    view.matrixAutoUpdate = false
    return { view, turn: new THREE.Matrix4().makeRotationY(turn) }
  })
  private agreed = 0
  /** True once the ground's height has been settled on fine tiles; it is not moved after that. */
  private locked = false
  private shown = false
  /** The width of the finest tile yet seen at the anchor, or yet used to set the height, metres. */
  private finest = Infinity
  private readonly strips: Strip[]
  private sinceFit = 0
  private startFailures = 0
  /** The pieces of ground in use, and those in view, when `takeChanges` was last asked. */
  private wasActive = new Set<unknown>()
  private wasShown = new Set<unknown>()
  /** Those in view that had settled when `takeChanges` was last asked, and those in view in the last frame. */
  private wasSettled = new Set<unknown>()
  private lastInView = new Set<unknown>()
  /** Seconds since the start, to tell how long a piece of ground has been in view. */
  private clock = 0
  /** The pieces of ground some part of which may be in view of an eye in this frame. */
  private inView = new Set<unknown>()
  /** What each eye sees, without the margins to either side. */
  private readonly sights: THREE.Frustum[] = []
  private readonly sightMatrix = new THREE.Matrix4()
  private readonly sightBox = new THREE.Box3()
  /** How many pieces of ground have been given a number of their own. */
  private pieces = 0
  /**
   * Google's ground is a piece of the globe, and it curves away: 2 m lower than a flat map
   * would have it 5 km from the airfield, 18 m at 15 km, 50 m at 25 km. The sim's world is
   * a flat map (the National Grid, heights above the sea), and the wheels and the altimeter
   * go by that. So flying from Oxenhope to Leeds, 25 km off, the ground you could see was
   * 50 m (164 ft) below the ground the aircraft met: it crashed in mid-air above the
   * rooftops. Now Google's ground is laid flat as it is drawn: every point is raised by
   * what the curve has dropped it, which goes as the square of how far it is from the
   * airfield. Nothing changes at the airfield itself. The soundings, the tiles chosen and
   * the culling all allow for it (`flat`, `flatten`, and the views in `update`).
   */
  private readonly flatFrom = { value: new THREE.Vector2() }
  /** One over twice the earth's radius: the rise is this times the square of the distance. */
  private readonly flatK = { value: 0 }
  /** Stand-ins for the views, lowered by the rise where the eye is: what the tile library chooses tiles by. */
  private readonly standIns: THREE.PerspectiveCamera[] = []
  private startError: string | null = null
  private sinceRetry = 0
  private retries = 0

  /**
   * `latLon` is the latitude and longitude, in degrees, of the point `at` (metres east and
   * north of the pack centre), and `eastingBng` is that point's National Grid easting.
   */
  constructor(
    key: string,
    latLon: [number, number],
    at: [number, number],
    eastingBng: number,
    private readonly anchor: GroundAnchor,
    /** The runways, and the sim's own ground height at any point: Google's ground is pressed onto it under them. */
    runways: RunwayStrip[],
    private readonly ground: (e: number, n: number) => number,
    /** Megabytes the tiles may take; left out, a figure to suit the page or the headset. */
    memoryMb?: number,
    /** Whether new tiles dissolve in. Left out: on the page yes, in a headset no. */
    dissolve?: boolean,
  ) {
    const lat = (latLon[0] * Math.PI) / 180
    const lon = (latLon[1] * Math.PI) / 180
    this.strips = runways.flatMap((rw) => {
      const [a, b] = rw.ends
      const length = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (!(length > 20) || !(rw.widthM > 0)) return []
      return [{ a, u: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as Point, length, half: rw.widthM / 2, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point }]
    })

    const tiles = new TilesRenderer()
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }))
    tiles.registerPlugin(new TileCompressionPlugin())
    // New tiles dissolve in through a speckle that lets what is behind show through. On a page
    // that is a gentle cross-fade. In a headset the speckle shimmers as the head moves and
    // lets the sky's haze show through the ground, and with tiles always arriving somewhere
    // the far scenery turned into what the owner called a vibrating fog bank. There they just appear.
    if (dissolve ?? !this.headset) tiles.registerPlugin(new TilesFadePlugin())
    this.draco.setDecoderPath('/draco/')
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: this.draco }))
    // puts that point at the origin, sea level (as near as the guess goes), with +Y up, +X west and +Z true north
    tiles.registerPlugin(new ReorientationPlugin({ lat, lon, height: GEOID_GUESS }))
    tiles.addEventListener('load-error', (event) => {
      const { error, tile } = event as { error?: Error; tile?: unknown }
      // One bad tile among thousands is not worth stopping for: it is asked for again later
      // (see `retry`). Failing to get started is, but not at the first attempt.
      if (!tile || !tiles.root) {
        this.startFailures++
        this.startError = error?.message ?? 'could not be loaded'
        this.sinceRetry = 0
      }
    })
    const budget = (memoryMb && memoryMb > 100 ? memoryMb : this.headset ? MEMORY_MB.headset : MEMORY_MB.page) * 1048576
    tiles.lruCache.maxBytesSize = budget
    tiles.lruCache.minBytesSize = budget * 0.8
    this.tiles = tiles

    // The sim's axes are +X grid east and +Z grid south. Half a turn puts Google's west and
    // north round to east and south; the rest of the angle is the difference between true
    // north and grid north here.
    const convergence = (lon - (-2 * Math.PI) / 180) * Math.sin(lat)
    this.group.rotation.y = Math.PI + convergence
    const easting = eastingBng - 400000
    this.group.scale.setScalar(0.9996012717 * (1 + (easting * easting) / (2 * 6.38e6 * 6.38e6)))
    this.group.position.set(at[0], 0, -at[1])
    this.flatFrom.value.set(at[0], -at[1])
    // the earth's radius here, taking north-south and east-west together (WGS84)
    const w2 = 1 - 0.00669438 * Math.sin(lat) ** 2
    this.flatK.value = 1 / (2 * ((6378137 * Math.sqrt(1 - 0.00669438)) / w2))
    this.group.add(tiles.group)
    for (const { view } of this.margins) tiles.setCamera(view)

    // stop at the nearest hit: the tiles library looks for this
    ;(this.ray as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true
  }

  /** True once enough of Google's ground has arrived to stand in for the sim's own. */
  get ready() {
    // once it has taken over it stays: the count of tiles in view dips when you look at the sky
    this.shown ||= this.matched || this.tiles.visibleTiles.size > 40
    return this.shown
  }

  /** How much of what has been asked for has arrived, 0 to 1: all of it, until finer tiles are asked for. */
  get progress(): number {
    return this.tiles.loadProgress
  }

  /** How far Google's ground has been raised to meet the sim's, metres (plus the first guess, this is the geoid height). */
  get lift() {
    return this.group.position.y
  }

  /** The copyright line Google sends for the tiles in view. */
  get credit(): string {
    const found = this.tiles.getAttributions([]) as { type: string; value: string }[]
    const line = found.filter((a) => a.type === 'string' && a.value).map((a) => a.value).join('; ')
    return /google/i.test(line) ? line : `Google${line ? `; ${line}` : ''}`
  }

  /** True when tiles that are wanted cannot be loaded because the memory allowed is full. */
  get memoryFull(): boolean {
    return ((this.tiles as unknown as { stats?: { refused?: number } }).stats?.refused ?? 0) > 0
  }

  /** Megabytes of tiles held, and megabytes allowed. */
  get memory(): [number, number] {
    const cache = this.tiles.lruCache as unknown as { cachedBytes?: number; maxBytesSize: number }
    return [Math.round((cache.cachedBytes ?? 0) / 1048576), Math.round(cache.maxBytesSize / 1048576)]
  }

  /** How much is loaded, for the read-out; and whether sharpening is being held back for want of memory. */
  get status(): string {
    const t = this.tiles
    const [held, allowed] = this.memory
    const missing = this.notLoaded
    return `${t.visibleTiles.size} tiles, ${held} of ${allowed} MB${t.loadProgress < 1 ? `, ${Math.round(t.loadProgress * 100)}% loaded` : ''}${missing ? `, ${missing} did not load: trying again` : ''}${this.memoryFull ? ' (MEMORY FULL: not sharpening)' : ''}`
  }

  /** Call once a frame. `eye` is where the pilot's head is in the world. */
  update(dt: number, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, eye: THREE.Vector3) {
    const tiles = this.tiles
    // The tile library fetches and unpacks tiles on the page's own animation frames, and in a
    // headset the page gets none: once the session started nothing more arrived, and the
    // ground stayed as coarse as it was in the few seconds before. (At Oxenhope it stopped at
    // 118 MB with nearly everything asked for still waiting.) Told of the session, the library
    // uses the headset's frames instead; told it has ended, it goes back to the page's.
    Scheduler.setXRSession((renderer.xr.isPresenting ? renderer.xr.getSession() : null) as XRSession)
    this.retry(dt)
    // Which views to choose tiles for. In the headset it has to be each eye by itself:
    // three.js's combined headset camera only covers what the left eye sees, so the strip
    // that only the right eye sees was being left empty until its tiles happened to load.
    let seen: THREE.Camera[]
    if (renderer.xr.isPresenting) {
      const xr = renderer.xr.getCamera()
      seen = xr.cameras.length ? xr.cameras : [xr]
      tiles.errorTarget = 24
    } else {
      camera.updateMatrixWorld()
      seen = [camera]
      tiles.errorTarget = 16
    }
    // The tile library knows Google's ground as it came, curving away. It is drawn raised
    // (see `flatFrom`), so the library is shown each view lowered by the rise where the eye
    // is: from there, the ground as it came looks as the raised ground does from the eye.
    const views: THREE.Camera[] = seen.map((view, i) => {
      const standIn = (this.standIns[i] ??= Object.assign(new THREE.PerspectiveCamera(), { matrixAutoUpdate: false }))
      standIn.matrixWorld.copy(view.matrixWorld)
      const at = standIn.matrixWorld.elements
      at[13] -= this.flat(at[12], -at[14])
      standIn.matrixWorldInverse.copy(standIn.matrixWorld).invert()
      standIn.projectionMatrix.copy(view.projectionMatrix)
      standIn.projectionMatrixInverse.copy(view.projectionMatrixInverse)
      return standIn
    })
    for (const old of this.watched) if (!views.includes(old)) tiles.deleteCamera(old)
    for (const view of views) if (!this.watched.includes(view)) tiles.setCamera(view)
    this.watched = views
    if (renderer.xr.isPresenting) {
      seen.forEach((eye, i) => {
        const size = (eye as THREE.Camera & { viewport?: THREE.Vector4 }).viewport
        if (size) tiles.setResolution(views[i], size.z, size.w)
        else tiles.setResolutionFromRenderer(views[i], renderer)
      })
    } else {
      tiles.setResolutionFromRenderer(views[0], renderer)
    }

    // the margin to either side, from where the head is, at a little less detail
    const head = seen[0]
    const size = new THREE.Vector2()
    renderer.getDrawingBufferSize(size)
    // each of the headset's eyes carries the size of its own picture; anything else is the page's size
    const headHeight = (head as THREE.Camera & { viewport?: THREE.Vector4 }).viewport?.w || size.y
    const perPixel = 2 / head.projectionMatrix.elements[5] / Math.max(1, headHeight)
    for (const { view, turn } of this.margins) {
      view.matrixWorld.copy(views[0].matrixWorld).multiply(turn)
      view.matrixWorldInverse.copy(view.matrixWorld).invert()
      const pixels = (2 / view.projectionMatrix.elements[5] / perPixel) * (this.headset ? HEADSET_MARGIN_DETAIL : MARGIN_DETAIL)
      tiles.setResolution(view, pixels, pixels)
    }
    tiles.update()

    const lift = this.group.position.y
    this.clock += dt
    ;[this.inView, this.lastInView] = [this.lastInView, this.inView]
    this.inView.clear()
    // what the eyes themselves can see, without the margins to either side
    this.sights.length = views.length
    views.forEach((view, i) => {
      const sight = (this.sights[i] ??= new THREE.Frustum())
      sight.setFromProjectionMatrix(this.sightMatrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse))
    })
    for (const tile of tiles.visibleTiles) {
      const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene
      if (!scene) continue
      if (this.inSight(scene, this.sights, lift)) {
        this.inView.add(tile)
        // (since when: a piece that goes out of view and comes back begins again)
        if (!this.lastInView.has(tile) || scene.userData.since === undefined) scene.userData.since = this.clock
      }
      let ball = scene.userData.ball as THREE.Sphere | undefined
      if (!ball) {
        // where it is and how big, worked out once (the ground only ever shifts up or down a little after this)
        scene.updateWorldMatrix(true, true)
        this.flatten(scene)
        ball = scene.userData.ball = new THREE.Box3().setFromObject(scene).getBoundingSphere(new THREE.Sphere())
      }
      scene.visible = Math.hypot(ball.center.x - eye.x, ball.center.z - eye.z) - ball.radius < DRAW_WITHIN
    }
    // Press flat under the runways every piece that is drawn or can be measured (which
    // includes those behind you), before anything is drawn or measured this frame.
    const asks: Pressed[] = []
    if (this.strips.length) {
      for (const set of [tiles.visibleTiles, tiles.activeTiles]) {
        for (const tile of set) {
          const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene
          if (!scene || !scene.parent) continue
          const pressed = ((scene.userData.pressed as Pressed[] | undefined) ??= this.press(scene))
          for (const piece of pressed) {
            if (piece.lift !== lift) this.settle(piece, lift)
            if (set === tiles.visibleTiles && piece.count > 0) asks.push(piece)
          }
        }
      }
    }

    if (this.locked) return
    if (this.strips.length) this.fitToRunways(dt, asks)
    else this.fitAtAnchor(dt)
  }

  /** Tiles that were asked for and did not come, and are waiting to be asked for again. */
  get notLoaded(): number {
    return (this.tiles as unknown as { stats?: { failed?: number } }).stats?.failed ?? 0
  }

  /**
   * Mark every tile that failed to load as not yet asked for, so that it is asked for again.
   * The tile library has a call for this (`resetFailedTiles`), but in the version used here
   * it stops with an error at the first tile it has not yet opened: the rest were never
   * asked for again, and the error threw away the rest of that frame, every time it was
   * tried. Seen when Google refused tiles for a while (error 429, too many requests).
   */
  private askAgain() {
    const tiles = this.tiles as unknown as {
      rootLoadingState: number
      stats?: { failed: number }
      traverse(before: (tile: { internal?: { loadingState: number } }) => boolean, after: null, opened: boolean): void
    }
    const FAILED = -1
    const UNLOADED = 0
    if (tiles.rootLoadingState === FAILED) tiles.rootLoadingState = UNLOADED
    if (!tiles.stats || tiles.stats.failed === 0) return
    tiles.traverse(
      (tile) => {
        if (tile.internal?.loadingState === FAILED) tile.internal.loadingState = UNLOADED
        return false
      },
      null,
      false,
    )
    tiles.stats.failed = 0
  }

  /**
   * Ask again for what did not come. The tile library marks a tile that failed and never
   * asks for it a second time, so a moment without Wi-Fi left a patch of ground coarse for
   * the rest of the flight, with nothing said. They are asked for again after a few
   * seconds, then at longer and longer intervals up to a minute (one that will never come
   * costs a request a minute). Failing to get started at all is tried three times before
   * giving up: `failed` is set only then.
   */
  private retry(dt: number) {
    this.sinceRetry += dt
    if (this.startError !== null) {
      if (this.sinceRetry < START_RETRY_S) return
      this.sinceRetry = 0
      if (this.startFailures >= START_TRIES) {
        this.failed = this.startError
      } else {
        this.startError = null
        this.askAgain()
      }
      return
    }
    if (this.notLoaded === 0) {
      this.retries = 0
      return
    }
    if (this.sinceRetry < Math.min(RETRY_LONGEST_S, RETRY_FIRST_S * 2 ** this.retries)) return
    this.sinceRetry = 0
    this.retries++
    this.askAgain()
  }

  /**
   * Raise or lower Google's ground to meet the sim's on the runways, going by its finest tiles.
   *
   * Google's ground is not one thing: it is whichever tiles are showing, coarse from a
   * distance and finer close to, and they differ by a metre or more. (At Rufforth the 90 m
   * tiles lie up to 2.5 m above the 45 m ones. Matched at one point in the middle of the
   * runway, on a 90 m tile, everything near the aircraft was left 2.4 m low.) So every
   * piece that lies on a runway says how far it would need raising, and the finest ones in
   * view decide. A coarser set never overrules a finer one, so the ground only moves when
   * something better arrives, and once close-to tiles have agreed twice it is left for good.
   */
  private fitToRunways(dt: number, asks: Pressed[]) {
    this.sinceFit += dt
    if (this.sinceFit < 1) return
    this.sinceFit = 0
    // The first tiles to arrive are whole-country ones, kilometres out in height. The real
    // difference is never more than the error in the first guess, a few metres over Britain.
    const fair = asks.filter((p) => Math.abs(p.need) < 40).sort((a, b) => a.across - b.across)
    if (!fair.length) return
    // the finest there are, and coarser ones as well only while those have too few corners on the runway to go by
    let by = fair.filter((p) => p.across <= fair[0].across * 1.05)
    for (let k = by.length; k < fair.length && by.reduce((sum, p) => sum + p.count, 0) < 6; k++) by = fair.slice(0, k + 1)
    const coarsest = by[by.length - 1].across
    if (coarsest > this.finest * 1.05) return
    const finer = coarsest < this.finest * 0.95
    this.finest = Math.min(this.finest, coarsest)
    const want = middle(by.map((p) => ({ value: p.need, weight: p.count })))
    const out = want - this.group.position.y
    this.agreed = !finer && Math.abs(out) <= 0.15 ? this.agreed + 1 : 0
    // a small difference on the same tiles is left alone: the ground should not shuffle
    if (!this.matched || finer || Math.abs(out) > 0.15) this.group.position.y = want
    this.matched = true
    if (coarsest < CLOSE_TILE && this.agreed >= 2) this.locked = true
  }

  /** The same for a place with no runway: at one point, the anchor. */
  private fitAtAnchor(dt: number) {
    // Now and then, see how high Google's ground is at the anchor and move the whole of it
    // up or down to meet the sim's. A reading is used only if its tile is as fine as the
    // finest yet seen there, and then it is used exactly. Coarser ones are ignored. Once
    // two readings from a fine tile agree, it is locked for good.
    this.sinceMeasure += dt
    if (this.sinceMeasure < 1) return
    this.sinceMeasure = 0
    const hit = this.sound(this.anchor.e, this.anchor.n)
    if (!hit) return
    const out = this.anchor.height - (hit.point.y + this.flat(this.anchor.e, this.anchor.n))
    if (Math.abs(out) > 40) return
    const across = tileSize(hit.object)
    if (across > this.finest * 1.05) return
    this.finest = Math.min(this.finest, across)
    this.agreed = Math.abs(out) <= 0.25 ? this.agreed + 1 : 0
    if (Math.abs(out) > 0.05) this.group.position.y += out
    this.matched = true
    if (across < FINE_TILE && this.agreed >= 2) this.locked = true
  }

  /**
   * Find the corners of a newly arrived piece of Google's ground that lie on or beside a
   * runway, ready to be pressed onto the sim's own ground there.
   *
   * On the runway itself and a few metres either side they are pressed fully; over the next
   * few metres less and less, so the runway runs out into Google's ground without a step.
   * The sim's ground under a runway has already been made smooth (see runwayGround.ts), so
   * Google's comes out smooth too, whatever stood on the runway when it was photographed
   * and however coarse the tile. Only the corners move: the picture stays where it was, so
   * an aircraft that stood there is still painted on the ground, flat.
   *
   * Nothing is kept or changed but what is being drawn: the tile is as Google sent it when
   * it is next fetched.
   */
  private press(scene: THREE.Object3D): Pressed[] {
    const found: Pressed[] = []
    const lift = this.group.position.y
    scene.updateWorldMatrix(true, true)
    const p = new THREE.Vector3()
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry) return
      const geometry = mesh.geometry
      const position = geometry.attributes.position as THREE.BufferAttribute | undefined
      if (!position || !(position.array instanceof Float32Array) || (position as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) return
      // how wide it is, noted before anything is moved: other things go by it
      const across = (mesh.userData.across = tileSize(mesh))
      if (!(across < 4000)) return
      const ball = geometry.boundingBox!.getBoundingSphere(new THREE.Sphere()).applyMatrix4(mesh.matrixWorld)
      // a coarse tile's corners are tens of metres apart: reach out by that much, or a triangle lying right across the runway is not moved at all
      const apart = Math.min(FLAT_REACH, across / Math.sqrt(Math.max(1, position.count)))
      const side = FLAT_SIDE + apart
      const fade = Math.max(FLAT_FADE, apart)
      const near = this.strips.filter((s) => Math.hypot(ball.center.x - s.mid[0], -ball.center.z - s.mid[1]) < ball.radius + s.length / 2 + s.half + BEYOND_M + side + fade)
      if (!near.length) return
      const index: number[] = []
      const own: number[] = []
      const weight: number[] = []
      const target: number[] = []
      const height: number[] = []
      const needs: number[] = []
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i)
        const [x, y, z] = [p.x, p.y, p.z]
        p.applyMatrix4(mesh.matrixWorld)
        const e = p.x
        const n = -p.z
        let w = 0
        let on = false
        for (const s of near) {
          const de = e - s.a[0]
          const dn = n - s.a[1]
          const along = de * s.u[0] + dn * s.u[1]
          const off = Math.abs(dn * s.u[0] - de * s.u[1])
          const beyond = Math.max(-along, along - s.length)
          w = Math.max(w, ease(1 - (off - s.half - side) / fade) * ease(1 - (beyond - BEYOND_M - apart) / fade))
          on ||= off <= s.half && beyond <= 0
        }
        if (w <= 0) continue
        const sim = this.ground(e, n)
        // as it will be drawn: raised by the curve's drop here (a few centimetres on an airfield)
        const was = p.y + this.flat(e, n) - lift
        // wildly off the sim's ground: a tile that is not what it will be
        if (Math.abs(sim - was) > 60) continue
        index.push(i)
        own.push(x, y, z)
        weight.push(w)
        target.push(sim)
        height.push(was)
        if (on) needs.push(sim - was)
      }
      if (!index.length) return
      needs.sort((a, b) => a - b)
      const back = mesh.matrixWorld.clone().invert().elements
      found.push({
        geometry,
        position,
        index: Uint32Array.from(index),
        own: Float32Array.from(own),
        weight: Float32Array.from(weight),
        target: Float32Array.from(target),
        height: Float32Array.from(height),
        up: new THREE.Vector3(back[4], back[5], back[6]),
        lift: NaN,
        across,
        need: needs.length ? needs[needs.length >> 1] : 0,
        count: needs.length,
      })
    })
    return found
  }

  /** Press a piece's corners onto the sim's ground, for Google's ground raised by `lift`. */
  private settle(piece: Pressed, lift: number) {
    const { position, index, own, weight, target, height, up } = piece
    for (let k = 0; k < index.length; k++) {
      const d = weight[k] * (target[k] - height[k] - lift)
      position.setXYZ(index[k], own[k * 3] + up.x * d, own[k * 3 + 1] + up.y * d, own[k * 3 + 2] + up.z * d)
    }
    position.needsUpdate = true
    piece.geometry.computeBoundingBox()
    piece.geometry.computeBoundingSphere()
    piece.lift = lift
  }

  /**
   * How far to raise what the pilot sees so that the aircraft rides on Google's ground,
   * metres; call every frame. See ride.ts: it follows the ground and passes over roofs and
   * trees. `simGround` is the sim's own ground height under the aircraft and `agl` its
   * height above that.
   */
  rideHeight(e: number, n: number, simGround: number, agl: number, dt: number): number {
    return this.viewRide.update(e, n, simGround, agl, dt, this.matched, (se, sn) => this.surfaceAt(se, sn))
  }
  private readonly viewRide = new ViewRide()
  /** How far Google's surface sits above the sim's ground under the aircraft, metres, as last sounded (from 1,000 ft down). */
  get under(): number {
    return this.viewRide.under
  }

  /** How far Google's surface is raised at a point to lie on the sim's flat map, metres: nothing at the airfield, 50 m at 25 km. */
  flat(e: number, n: number): number {
    const de = e - this.flatFrom.value.x
    const dn = -n - this.flatFrom.value.y
    return (de * de + dn * dn) * this.flatK.value
  }

  /** Make a newly arrived piece of Google's ground draw itself raised by that much, and be looked for where it is drawn. */
  private flatten(scene: THREE.Object3D) {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry) return
      for (const material of [mesh.material].flat()) this.flatMaterial(material)
      // three.js leaves out what lies outside the view, going by a ball round each piece: move the ball with the piece
      const geometry = mesh.geometry
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      const ball = geometry.boundingSphere!
      const centre = ball.center.clone().applyMatrix4(mesh.matrixWorld)
      const rise = this.flat(centre.x, -centre.z)
      if (rise < 0.25) return
      const back = mesh.matrixWorld.clone().invert().elements
      ball.center.add(new THREE.Vector3(back[4], back[5], back[6]).multiplyScalar(rise))
      // the far side of a piece rises a little more than the near side
      ball.radius *= 1 + 2 * Math.sqrt(rise * this.flatK.value)
    })
  }

  private flatMaterial(material: THREE.Material) {
    if (material.userData.flat) return
    material.userData.flat = true
    // whatever else has a hand in the shader (the dissolve, on the page) keeps it
    const before = material.onBeforeCompile
    const key = material.customProgramCacheKey
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer)
      shader.uniforms.flatFrom = this.flatFrom
      shader.uniforms.flatK = this.flatK
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 flatFrom;\nuniform float flatK;').replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        {
          // raised by what the earth's curve has dropped it: straight up in the world, worked out from where it is on the map
          vec4 flatWorld = modelMatrix * vec4( transformed, 1.0 );
          vec2 flatOff = flatWorld.xz - flatFrom;
          mvPosition.xyz += viewMatrix[ 1 ].xyz * ( dot( flatOff, flatOff ) * flatK );
          gl_Position = projectionMatrix * mvPosition;
        }`,
      )
    }
    material.customProgramCacheKey = () => `flat:${key.call(material)}`
    material.needsUpdate = true
  }

  /**
   * Google's ground at a point: its height in metres above sea level, how wide the tile it
   * comes from is, in metres (the narrower, the finer and the more to be trusted), whether
   * that spot is in view of an eye, and which piece of ground it is. Null where nothing is loaded.
   */
  surfaceAt(e: number, n: number): Sounded | null {
    const hit = this.sound(e, n)
    if (!hit) return null
    // the piece of ground it belongs to: the whole of the tile
    let piece = hit.object
    while (piece.parent && piece.parent !== this.tiles.group) piece = piece.parent
    // (in view as the eyes were when the ground was last chosen: before that, nothing is)
    const shown = this.sights.some((sight) => sight.containsPoint(hit.point))
    return { height: hit.point.y + this.flat(e, n), across: tileSize(hit.object), shown, settled: shown && this.settled(piece), piece: this.numberOf(piece) }
  }

  /**
   * Whether any of a piece of ground may be in view of an eye: its box, as it came, against
   * what each eye sees. `lift` is how far Google's ground is raised now.
   */
  private inSight(scene: THREE.Object3D, sights: THREE.Frustum[], lift: number): boolean {
    let lies = scene.userData.box as { box: THREE.Box3; lift: number } | undefined
    if (!lies) {
      scene.updateWorldMatrix(true, true)
      lies = scene.userData.box = { box: new THREE.Box3().setFromObject(scene), lift }
    }
    const box = this.sightBox.copy(lies.box)
    box.min.y += lift - lies.lift
    box.max.y += lift - lies.lift
    return sights.some((sight) => sight.intersectsBox(box))
  }

  /** Whether a piece of ground has been in view for a moment or two. */
  private settled(scene: THREE.Object3D): boolean {
    return this.clock - ((scene.userData.since as number | undefined) ?? Infinity) >= SETTLED_AFTER
  }

  /** The number a piece of ground goes by. */
  private numberOf(scene: THREE.Object3D): number {
    return (scene.userData.piece ??= ++this.pieces) as number
  }

  /**
   * Where Google's ground has changed since this was last asked: each an oblong on the
   * map, from east to east and north to north, metres, with the number of the piece of
   * ground now there, how wide it is, whether any of it may be in view, and whether it has
   * been for a moment or two. A piece newly come is a finer or a coarser tile taking the
   * place of what was there, at a height a metre or ten off it, so what stands there may
   * have to be stood on it (`standAgain` says); and so is a piece that has come into view
   * as the head turned, and one in view that has settled.
   */
  takeChanges(): Changed[] {
    const out: Changed[] = []
    const active = this.tiles.activeTiles as Set<unknown>
    const nowSettled = new Set<unknown>()
    for (const tile of active) {
      const scene = (tile as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene
      if (!scene) continue
      const inView = this.inView.has(tile)
      const settled = inView && this.settled(scene)
      if (settled) nowSettled.add(tile)
      if (this.wasActive.has(tile) && (!inView || this.wasShown.has(tile)) && (!settled || this.wasSettled.has(tile))) continue
      // where it reaches on the map and how wide it is, worked out once (it only ever moves up and down)
      let reach = scene.userData.reach as number[] | undefined
      if (!reach) {
        scene.updateWorldMatrix(true, true)
        const box = new THREE.Box3().setFromObject(scene)
        let across = Infinity
        scene.traverse((part) => {
          if ((part as THREE.Mesh).geometry) across = Math.min(across, tileSize(part))
        })
        reach = [box.min.x, box.max.x, -box.max.z, -box.min.z, across]
        scene.userData.reach = reach
      }
      out.push({ e0: reach[0], e1: reach[1], n0: reach[2], n1: reach[3], piece: this.numberOf(scene), inView, settled, across: reach[4] })
    }
    this.wasActive = new Set(active)
    this.wasShown = new Set(this.inView)
    this.wasSettled = nowSettled
    return out
  }

  /** Where a piece of ground lies and how far it reaches, worked out once. */
  private liesAt(scene: THREE.Object3D): THREE.Sphere {
    let lies = scene.userData.lies as THREE.Sphere | undefined
    if (!lies) {
      scene.updateWorldMatrix(true, true)
      lies = scene.userData.lies = new THREE.Box3().setFromObject(scene).getBoundingSphere(new THREE.Sphere())
    }
    return lies
  }

  /**
   * Where a line straight down meets Google's ground as it came (not yet raised by `flat`).
   *
   * The tile library finds this by going down its tree of tiles, box by box, and Google's
   * boxes do not always hold what is in them. At Oxenhope a strip 30 m wide runs north to
   * south across both runways where the boxes of the fine tiles stop short of the ground
   * they hold. A sounding there met nothing, or met a tile 12 km wide that happened to be
   * held as well, whose ground is 9 m out. The mown runway's corners in that strip were
   * stood on that, and showed as pale pyramids ten metres high on the runway.
   *
   * So unless the library's answer is from a fine tile, every piece being shown is tried
   * as well, and the finest one met is the answer. That is a few hundred pieces to pass by on
   * where they lie, and one or two to look into.
   */
  private sound(e: number, n: number): THREE.Intersection | null {
    this.group.updateMatrixWorld(true)
    this.ray.set(new THREE.Vector3(e, 9000, -n), new THREE.Vector3(0, -1, 0))
    let best: THREE.Intersection | null = this.ray.intersectObject(this.tiles.group, true)[0] ?? null
    let across = best ? tileSize(best.object) : Infinity
    if (across <= SOUND_FINE) return best
    const met: THREE.Intersection[] = []
    for (const tile of this.tiles.activeTiles) {
      const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene
      if (!scene) continue
      // most are passed by on where they lie alone
      const lies = this.liesAt(scene)
      if ((e - lies.center.x) ** 2 + (-n - lies.center.z) ** 2 > lies.radius ** 2) continue
      met.length = 0
      this.ray.intersectObject(scene, true, met)
      for (const hit of met) {
        const wide = tileSize(hit.object)
        // the finer tile, and of two as fine, the higher surface
        if (wide < across * 0.99 || (wide <= across * 1.01 && best !== null && hit.point.y > best.point.y)) {
          best = hit
          across = Math.min(across, wide)
        }
      }
    }
    return best
  }

  /** Google's ground height at a point, metres above sea level, or null where nothing is loaded. For checking the fit. */
  heightAt(e: number, n: number): number | null {
    const hit = this.sound(e, n)
    return hit ? hit.point.y + this.flat(e, n) : null
  }

  dispose() {
    Scheduler.setXRSession(null as unknown as XRSession)
    this.group.removeFromParent()
    this.tiles.dispose()
    this.draco.dispose()
  }
}

/** How wide the tile a ray has hit is, metres. */
function tileSize(tile: THREE.Object3D): number {
  // noted when it arrived, if any of it has since been pressed flat under a runway
  if (typeof tile.userData.across === 'number') return tile.userData.across
  const geometry = (tile as THREE.Mesh).geometry
  if (!geometry) return Infinity
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const across = geometry.boundingBox!.getSize(new THREE.Vector3())
  return Math.max(across.x, across.y, across.z)
}
