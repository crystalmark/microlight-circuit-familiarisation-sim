// When the Enter VR button may be pressed.
//
// Going into the headset before the ground has arrived is a poor start: the sim's own
// photos are still being swapped for Google's, the ground has not yet been matched to the
// runway's height, and what there is of it is coarse. So the button waits, saying how far
// the loading has got, and opens when the ground in view has all arrived and is at the
// right height. It is a wait, not a lock: if the loading never settles (a slow connection,
// a tile Google will not send) it opens anyway after a while, since tiles go on loading
// once you are in.
//
// Nothing here touches the page: main.ts does that, so this can be tested by itself.

/** What is known of Google's ground while it loads. */
export interface GroundLoading {
  /** True once it has taken over from the sim's own ground. */
  ready: boolean
  /** True once it has been raised or lowered to meet the runway. */
  matched: boolean
  /** How much of what has been asked for has arrived, 0 to 1. */
  progress: number
}

/** The ground has to have been all there for this long before it counts, seconds: the first tiles ask for finer ones at once. */
export const SETTLED_S = 1.5
/** However it is going, the button opens after this long, seconds. */
export const GIVE_UP_S = 45

export class VrGate {
  private which: unknown = undefined
  private settled = 0
  private waited = 0
  private best = 0
  private opened = false

  /**
   * Call a few times a second with the time since the last call. `started` is whether the
   * sim itself has loaded. `ground` is Google's ground, or null on the sim's own scenery,
   * which is all there as soon as the sim has started; `which` is anything that changes
   * when a new lot of Google's ground is begun, so the wait starts again for it.
   * Returns whether the button may be pressed, and what it should say while it may not.
   */
  update(dt: number, started: boolean, ground: GroundLoading | null, which: unknown = ground ? 'google' : null): { open: boolean; label: string } {
    if (!started) return { open: false, label: 'LOADING' }
    if (which !== this.which) {
      this.which = which
      this.settled = this.waited = this.best = 0
      this.opened = false
    }
    if (!ground || this.opened) return { open: true, label: '' }
    this.waited += dt
    const there = ground.ready && ground.matched && ground.progress >= 1
    this.settled = there ? this.settled + dt : 0
    if (this.settled >= SETTLED_S || this.waited >= GIVE_UP_S) {
      this.opened = true
      return { open: true, label: '' }
    }
    // Before anything has been asked for, "all of nothing has arrived" reads as complete: no figure then.
    if (!ground.ready && ground.progress >= 1) return { open: false, label: 'LOADING GROUND' }
    // the figure only ever goes up, though the loading comes in waves as finer tiles are asked for
    this.best = Math.max(this.best, Math.min(0.99, Math.max(0, ground.progress)))
    return { open: false, label: `LOADING GROUND ${Math.floor(this.best * 100)}%` }
  }
}
