import * as THREE from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { TilesRenderer } from '3d-tiles-renderer'
import { GLTFExtensionsPlugin, GoogleCloudAuthPlugin, ReorientationPlugin, TileCompressionPlugin, TilesFadePlugin } from '3d-tiles-renderer/plugins'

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
// - raised or lowered so that Google's ground meets the sim's at the runway. Google
//   measures height from the ellipsoid, about 50 m below sea level over Britain, and its
//   ground is a metre or two out here and there, so this is measured, not looked up.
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
  /** The width of the finest tile yet seen at the anchor, metres. */
  private finest = Infinity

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
    /** Megabytes the tiles may take; left out, a figure to suit the page or the headset. */
    memoryMb?: number,
    /** Whether new tiles dissolve in. Left out: on the page yes, in a headset no. */
    dissolve?: boolean,
  ) {
    const lat = (latLon[0] * Math.PI) / 180
    const lon = (latLon[1] * Math.PI) / 180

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
      // one bad tile among thousands is not worth stopping for; failing to get started is
      if (!tile || !tiles.root) this.failed = error?.message ?? 'could not be loaded'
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
    return `${t.visibleTiles.size} tiles, ${held} of ${allowed} MB${t.loadProgress < 1 ? `, ${Math.round(t.loadProgress * 100)}% loaded` : ''}${this.memoryFull ? ' (MEMORY FULL: not sharpening)' : ''}`
  }

  /** Call once a frame. `eye` is where the pilot's head is in the world. */
  update(dt: number, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, eye: THREE.Vector3) {
    const tiles = this.tiles
    // Which views to choose tiles for. In the headset it has to be each eye by itself:
    // three.js's combined headset camera only covers what the left eye sees, so the strip
    // that only the right eye sees was being left empty until its tiles happened to load.
    let views: THREE.Camera[]
    if (renderer.xr.isPresenting) {
      const xr = renderer.xr.getCamera()
      views = xr.cameras.length ? xr.cameras : [xr]
      for (const eye of xr.cameras) tiles.setResolution(eye, eye.viewport.z, eye.viewport.w)
      tiles.errorTarget = 24
    } else {
      camera.updateMatrixWorld()
      views = [camera]
      tiles.errorTarget = 16
    }
    for (const old of this.watched) if (!views.includes(old)) tiles.deleteCamera(old)
    for (const view of views) if (!this.watched.includes(view)) tiles.setCamera(view)
    this.watched = views
    if (!renderer.xr.isPresenting) tiles.setResolutionFromRenderer(camera, renderer)

    // the margin to either side, from where the head is, at a little less detail
    const head = views[0]
    const size = new THREE.Vector2()
    renderer.getDrawingBufferSize(size)
    // each of the headset's eyes carries the size of its own picture; anything else is the page's size
    const headHeight = (head as THREE.Camera & { viewport?: THREE.Vector4 }).viewport?.w || size.y
    const perPixel = 2 / head.projectionMatrix.elements[5] / Math.max(1, headHeight)
    for (const { view, turn } of this.margins) {
      view.matrixWorld.copy(head.matrixWorld).multiply(turn)
      view.matrixWorldInverse.copy(view.matrixWorld).invert()
      const pixels = (2 / view.projectionMatrix.elements[5] / perPixel) * (this.headset ? HEADSET_MARGIN_DETAIL : MARGIN_DETAIL)
      tiles.setResolution(view, pixels, pixels)
    }
    tiles.update()

    for (const tile of tiles.visibleTiles) {
      const scene = (tile as unknown as { engineData?: { scene?: THREE.Object3D } }).engineData?.scene
      if (!scene) continue
      let ball = scene.userData.ball as THREE.Sphere | undefined
      if (!ball) {
        // where it is and how big, worked out once (the ground only ever shifts up or down a little after this)
        scene.updateWorldMatrix(true, true)
        ball = scene.userData.ball = new THREE.Box3().setFromObject(scene).getBoundingSphere(new THREE.Sphere())
      }
      scene.visible = Math.hypot(ball.center.x - eye.x, ball.center.z - eye.z) - ball.radius < DRAW_WITHIN
    }

    // Now and then, see how high Google's ground is at the anchor and move the whole of it
    // up or down to meet the sim's.
    //
    // Google's ground there is not one thing: it is whichever tile is showing, a coarse one
    // from a distance and finer ones close to, and they differ by a metre or more. Following
    // it closely made the whole ground heave up and down as tiles swapped, most of all
    // sitting still on the runway. Fitting it only roughly left it up to 1.5 m out where
    // Google has no fine tiles, enough to put the pilot's eyes under Google's sea at
    // Carradale Bay. So: a reading is used only if its tile is as fine as the finest yet seen
    // there, and then it is used exactly. Coarser ones are ignored. Once two readings from
    // a fine tile agree, it is locked for good.
    this.sinceMeasure += dt
    if (this.sinceMeasure < 1 || this.locked) return
    this.sinceMeasure = 0
    this.group.updateMatrixWorld(true)
    this.ray.set(new THREE.Vector3(this.anchor.e, this.anchor.height + 3000, -this.anchor.n), new THREE.Vector3(0, -1, 0))
    const hit = this.ray.intersectObject(tiles.group, true)[0]
    if (!hit) return
    const out = this.anchor.height - hit.point.y
    // The first tiles to arrive are whole-country ones, kilometres out in height. The real
    // difference is never more than the error in the first guess, a few metres over Britain.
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
   * How far to raise what the pilot sees so that the aircraft rides on Google's ground,
   * metres; call every frame. Google's ground is matched to the sim's at one point, the
   * middle of the runway, and away from there the two differ by a metre or so: enough,
   * sitting at the end of a runway, to bury the wheels or to leave the eyes level with the
   * sand. So on the ground the view is lifted by the difference under the aircraft, and
   * that is eased in over the last 200 ft of a descent and out again climbing away. Only
   * the view moves: the wheels, the altimeter and the world stay as they are.
   *
   * `simGround` is the sim's own ground height under the aircraft and `agl` its height above that.
   */
  rideHeight(e: number, n: number, simGround: number, agl: number, dt: number): number {
    this.rideClock += dt
    this.sinceRide += dt
    if (this.sinceRide >= 0.2) {
      this.sinceRide = 0
      if (agl > 330 || !this.matched) {
        this.rideTarget = 0
        this.under = 0
      } else {
        const there = this.surfaceAt(e, n)
        // Use the finest tiles only, so it does not bob as coarser ones are swapped in; but if
        // nothing that fine has been seen for a while, this place has none, and take what there is.
        const fineEnough = there && (there.across <= this.rideFinest * 1.5 || this.rideClock - this.rideGood > 4)
        if (there && fineEnough && Math.abs(there.height - simGround) < 15) {
          this.rideFinest = this.rideClock - this.rideGood > 4 ? there.across : Math.min(this.rideFinest, there.across)
          this.rideGood = this.rideClock
          this.under = there.height - simGround
          this.rideTarget = this.under * Math.min(1, Math.max(0, 1 - agl / 60))
        }
      }
    }
    this.ride += (this.rideTarget - this.ride) * Math.min(1, dt / 0.6)
    return this.ride
  }
  /** How far Google's ground sits above the sim's under the aircraft, metres, as last measured (from 1,000 ft down). */
  under = 0
  private ride = 0
  private rideTarget = 0
  private sinceRide = 1
  private rideClock = 0
  private rideGood = -Infinity
  private rideFinest = Infinity

  /**
   * Google's ground at a point: its height in metres above sea level, and how wide the tile
   * it comes from is, in metres (the narrower, the finer and the more to be trusted).
   * Null where nothing is loaded.
   */
  surfaceAt(e: number, n: number): { height: number; across: number } | null {
    this.group.updateMatrixWorld(true)
    this.ray.set(new THREE.Vector3(e, 9000, -n), new THREE.Vector3(0, -1, 0))
    const hit = this.ray.intersectObject(this.tiles.group, true)[0]
    return hit ? { height: hit.point.y, across: tileSize(hit.object) } : null
  }

  /** Google's ground height at a point, metres above sea level, or null where nothing is loaded. For checking the fit. */
  heightAt(e: number, n: number): number | null {
    this.group.updateMatrixWorld(true)
    this.ray.set(new THREE.Vector3(e, 9000, -n), new THREE.Vector3(0, -1, 0))
    return this.ray.intersectObject(this.tiles.group, true)[0]?.point.y ?? null
  }

  dispose() {
    this.group.removeFromParent()
    this.tiles.dispose()
    this.draco.dispose()
  }
}

/** How wide the tile a ray has hit is, metres. */
function tileSize(tile: THREE.Object3D): number {
  const geometry = (tile as THREE.Mesh).geometry
  if (!geometry) return Infinity
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const across = geometry.boundingBox!.getSize(new THREE.Vector3())
  return Math.max(across.x, across.y, across.z)
}
