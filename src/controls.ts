import * as THREE from 'three'
import { DEFAULT_NEUTRAL, barCentre, barInput, barPlace, heldBarPlace, holdingBar, neutralFrom, type Point3 } from './bar'
import type { Controls } from './sim/flightModel'

// Turns the keyboard and the headset's controllers into bar, throttle, steering and brake.
//
// In the headset the bar is in your hands, and how you turn them says whether you are
// holding it: palms down, as on a bar, takes hold; thumbs up lets go. Squeezing a grip
// button also holds it. The bar has one neutral place in the cockpit. Taking hold does not
// move it: it then moves by as much as your hands do. With one hand on the bar the other is
// free. Let go with both and the bar springs back to neutral and the aircraft flies hands-off.

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const slew = (x: number, target: number, rate: number, dt: number) => x + clamp(target - x, -rate * dt, rate * dt)
const UP = new THREE.Vector3(0, 1, 0)
/** How long A or X is held down for a screenshot, milliseconds. Let go sooner, it recentres the view. */
const SHOT_HOLD_MS = 700

export class Input {
  readonly out: Controls = { pitch: 0, roll: 0, throttle: 0, steer: 0, brake: 0 }
  /** Set for one frame when the pilot asks for it. */
  resetRequested = false
  /** Start again on short final for the runway the guidance is for: F, or Y in the headset. */
  finalRequested = false
  recentreRequested = false
  /** Set for one frame to make the map show more ground (+1) or less (-1). */
  zoomRequested = 0
  /** Set for one frame to move on to the next circuit (or to none). */
  circuitRequested = false
  /** Set for one frame to change between the circuit and the overhead join. */
  joinRequested = false
  /** Set when the pilot asks for a screenshot: K, or A or X held down in the headset. Cleared by whoever takes it. */
  shotRequested = false
  /** When A or X went down on each hand, milliseconds; -1 once holding it has taken a screenshot. */
  private readonly aDown = new Map<string, number>()
  /** True while the headset's controllers are in charge of the bar (held or let go). */
  usingControllers = false
  /** True while at least one hand is holding the bar. */
  holding = false
  /** Where the bar is, in the cockpit's own axes: moving with the hands while held, springing back to neutral otherwise. */
  barAt: THREE.Vector3 | null = null

  /** Where the bar sits hands-off in the headset, once that is known. */
  get barHome(): THREE.Vector3 | null {
    return this.neutral
  }

  private keys = new Set<string>()
  private handThrottle = 0
  private neutral: THREE.Vector3 | null = null
  private neutralFromHands = false
  /** where the bar and the hands were at the moment of taking hold */
  private barAtGrab = new THREE.Vector3()
  private handsAtGrab = new THREE.Vector3()
  private wasPressed = new Map<string, boolean>()
  private sessionStart = 0
  // one entry for each controller
  private readonly hand = [0, 1].map((i) => ({
    side: 'none' as string,
    holding: false,
    squeezed: false,
    /** how far this hand sits from the middle of the bar; a guess until both hands have held it */
    offset: new THREE.Vector3(i === 0 ? -0.25 : 0.25, 0, 0),
  }))

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly grips: THREE.Object3D[],
    private readonly rays: THREE.XRTargetRaySpace[],
  ) {
    addEventListener('keydown', (e) => {
      this.keys.add(e.code)
      if (e.code === 'KeyR') this.resetRequested = true
      if (e.code === 'KeyF') this.finalRequested = true
      if (e.code === 'KeyC') this.circuitRequested = true
      if (e.code === 'KeyJ') this.joinRequested = true
      if (e.code === 'KeyK' && !e.repeat) this.shotRequested = true
      if (e.code === 'BracketRight' || e.code === 'Equal') this.zoomRequested = -1
      if (e.code === 'BracketLeft' || e.code === 'Minus') this.zoomRequested = 1
      if (e.code.startsWith('Arrow')) e.preventDefault()
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    renderer.xr.addEventListener('sessionstart', () => {
      this.neutral = null
      this.sessionStart = performance.now()
      for (const h of this.hand) h.holding = h.squeezed = false
    })
    rays.forEach((ray, i) => {
      const h = this.hand[i]
      ray.addEventListener('connected', (e) => {
        h.side = e.data.handedness
        h.offset.set(h.side === 'left' ? -0.25 : 0.25, 0, 0)
      })
      ray.addEventListener('disconnected', () => (h.holding = h.squeezed = false))
      ray.addEventListener('squeezestart', () => (h.squeezed = true))
      ray.addEventListener('squeezeend', () => (h.squeezed = false))
    })
  }

  update(dt: number) {
    const k = (code: string) => (this.keys.has(code) ? 1 : 0)
    const o = this.out

    // W/S move the engine about 400 rpm a second, so it is easy to settle on a figure. Shift is quicker.
    const rate = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 0.4 : 0.1) * dt
    if (k('KeyW')) this.handThrottle += rate
    if (k('KeyS')) this.handThrottle -= rate

    let footThrottle = 0
    let steer = k('KeyX') - k('KeyZ')
    let brake = k('KeyB')
    let held: { pitch: number; roll: number } | null = null

    const session = this.renderer.xr.getSession()
    if (session) {
      for (const src of session.inputSources) {
        const pad = src.gamepad
        if (!pad) continue
        const stickX = pad.axes[2] ?? 0
        const stickY = pad.axes[3] ?? 0
        const trigger = pad.buttons[0]?.value ?? 0
        if (src.handedness === 'right') {
          // a gentle push changes rpm slowly, a full push quickly
          if (Math.abs(stickY) > 0.2) this.handThrottle -= Math.sign(stickY) * stickY * stickY * 0.35 * dt
          footThrottle = Math.max(footThrottle, trigger)
          // pressing the right stick in: circuit or overhead join
          if (this.pressed('join', pad.buttons[3]?.pressed)) this.joinRequested = true
        } else if (src.handedness === 'left') {
          if (Math.abs(stickX) > 0.15) steer = stickX
          brake = Math.max(brake, trigger)
          // pressing the left stick in: the next circuit
          if (this.pressed('circuit', pad.buttons[3]?.pressed)) this.circuitRequested = true
          // left stick forward or back: one step of the map's zoom for each push
          if (this.pressed('zoomIn', stickY < -0.7 && Math.abs(stickX) < 0.5)) this.zoomRequested = -1
          if (this.pressed('zoomOut', stickY > 0.7 && Math.abs(stickX) < 0.5)) this.zoomRequested = 1
        }
        // A or X: a press recentres the view, as it is let go; held down for a moment, it takes a screenshot instead
        const a = !!pad.buttons[4]?.pressed
        const down = this.aDown.get(src.handedness)
        if (a && down === undefined) {
          this.aDown.set(src.handedness, performance.now())
        } else if (a && down !== undefined && down >= 0 && performance.now() - down > SHOT_HOLD_MS) {
          this.aDown.set(src.handedness, -1)
          this.shotRequested = true
          this.buzz(0.8)
        } else if (!a && down !== undefined) {
          this.aDown.delete(src.handedness)
          if (down >= 0) this.calibrate()
        }
        // B (right hand): back to the runway. Y (left hand): onto short final, to practise the landing.
        if (this.pressed(src.handedness + 'b', pad.buttons[5]?.pressed)) {
          if (src.handedness === 'left') this.finalRequested = true
          else this.resetRequested = true
        }
      }

      const tracked = this.grips.some((g) => g.visible)
      // A moment after the headset goes on, centre the view and put hands-off at its usual place.
      if (tracked && !this.neutral && !this.recentreRequested && performance.now() - this.sessionStart > 1500) {
        this.neutralFromHands = false
        this.recentreRequested = true
      }

      const was = this.holding
      const centre = this.neutral ? this.heldBar() : null
      this.holding = centre !== null
      if (this.holding !== was) this.buzz(this.holding ? 0.5 : 0.2)
      if (this.neutral && centre) {
        if (!was || !this.barAt) {
          // just taken hold: the bar stays where it is, and moves with the hands from here
          this.barAtGrab.copy(this.barAt ?? this.neutral)
          this.handsAtGrab.set(centre.x, centre.y, centre.z)
        }
        const at = heldBarPlace(this.barAtGrab, this.handsAtGrab, centre, this.neutral)
        this.barAt = (this.barAt ?? new THREE.Vector3()).set(at.x, at.y, at.z)
        held = barInput(at, this.neutral)
      }
    } else {
      this.holding = false
    }

    this.usingControllers = session !== null && this.neutral !== null
    if (held) {
      o.pitch = held.pitch
      o.roll = held.roll
    } else {
      // keys, or a bar that has been let go: ease towards full deflection, spring back to neutral when released
      o.pitch = slew(o.pitch, k('ArrowUp') - k('ArrowDown'), 2.5, dt)
      o.roll = slew(o.roll, k('ArrowRight') - k('ArrowLeft'), 3, dt)
    }

    if (session && this.neutral) {
      if (!held) {
        // let go: the bar goes back to its neutral place along with the input
        const to = barPlace(o, this.neutral)
        this.barAt = (this.barAt ?? this.neutral.clone()).lerp(new THREE.Vector3(to.x, to.y, to.z), Math.min(1, dt / 0.08))
      }
    } else {
      this.barAt = null
    }

    this.handThrottle = clamp(this.handThrottle, 0, 1)
    o.throttle = Math.max(this.handThrottle, footThrottle)
    o.steer = slew(o.steer, steer, 4, dt)
    o.brake = brake
  }

  /** Throttle back to idle, e.g. after a reset. */
  closeThrottle() {
    this.handThrottle = 0
  }

  /** Put the hand throttle at a setting between 0 (idle) and 1 (full). */
  setThrottle(value: number) {
    this.handThrottle = clamp(value, 0, 1)
  }

  /** The pilot pressed A or X: recentre the view, then take where the hands are as hands-off (see main.ts). */
  private calibrate() {
    this.neutralFromHands = true
    this.recentreRequested = true
  }

  /** Set hands-off: where the bar is held now if the pilot asked, otherwise the usual place in front of them. */
  captureNeutral() {
    const held = this.neutralFromHands ? this.heldBar() : null
    const at = held ? neutralFrom(held) : DEFAULT_NEUTRAL
    this.neutral = new THREE.Vector3(at.x, at.y, at.z)
    // the bar starts again from its new neutral place; hands still on it take hold afresh
    this.barAt = null
    this.out.pitch = this.out.roll = 0
  }

  /**
   * Work out which hands are holding the bar, and from them where its middle is, in the
   * cockpit's own axes. Null when neither hand has hold of it.
   */
  private heldBar(): Point3 | null {
    const up = new THREE.Vector3()
    const hands = this.hand.map((h, i) => {
      const grip = this.grips[i]
      if (!grip.visible) {
        h.holding = false
        return null
      }
      // how upright the controller is: its own "up" against the cockpit's up
      const thumbUp = up.copy(UP).applyQuaternion(this.rays[i].quaternion).y
      h.holding = h.squeezed || holdingBar(thumbUp, h.holding)
      if (!h.holding) return null
      // controllers are reported relative to where the headset started; the parent holds the recentre
      const p = grip.position.clone()
      return grip.parent ? p.applyMatrix4(grip.parent.matrix) : p
    })
    const [a, b] = hands
    if (a && b) {
      // both hands on: remember how far each sits from the middle, for when one lets go
      const mid = a.clone().add(b).multiplyScalar(0.5)
      this.hand[0].offset.copy(a).sub(mid)
      this.hand[1].offset.copy(b).sub(mid)
    }
    return barCentre(hands, this.hand.map((h) => h.offset))
  }

  /** A short buzz in the controllers that are tracked, to mark taking hold or letting go. */
  private buzz(strength: number) {
    const session = this.renderer.xr.getSession()
    if (!session) return
    for (const src of session.inputSources) {
      const actuator = (src.gamepad as unknown as { hapticActuators?: { pulse?: (v: number, ms: number) => void }[] } | undefined)?.hapticActuators?.[0]
      try {
        actuator?.pulse?.(strength, 60)
      } catch {
        // no haptics on this controller: nothing to do
      }
    }
  }

  private pressed(id: string, now: boolean | undefined): boolean {
    const before = this.wasPressed.get(id) ?? false
    this.wasPressed.set(id, !!now)
    return !!now && !before
  }
}
