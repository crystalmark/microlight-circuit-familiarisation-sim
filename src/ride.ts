// With Google's ground showing: how far to raise what the pilot sees so that the aircraft
// rides on Google's ground and not on the sim's.
//
// Google's ground is matched to the sim's on the runways. Away from them the two differ by
// a metre or so: enough, sitting in a field, to bury the wheels or to leave the eyes level
// with the grass. So near the ground the view is lifted by the difference under the
// aircraft, eased in over the last 200 ft of a descent and out again climbing away. Only
// the view moves: the wheels, the altimeter and the world stay as they are.
//
// But Google's surface is not only ground. A sounding straight down lands on whatever is
// there: a roof, a hedge, the top of a wood. Taking every one as ground, the view went up
// and over each house on a low approach, by metres, with the altimeter standing still. The
// difference between the two grounds changes slowly, a metre in a few hundred; a roof is a
// step of several metres in a few. So a sounding is taken as ground only if it follows on
// from the last one that was, allowing for how far the aircraft has moved since. One that
// does not is passed over. If none has followed on for a while, the ground is found afresh.

export interface Sounding {
  /** Google's surface, metres above sea level. */
  height: number
  /** How wide the tile it comes from is, metres: the narrower, the finer. */
  across: number
}

/** Above this the view is not moved at all, metres above the sim's ground (1,000 ft and more). */
const LOOK_BELOW = 330
/** The view is moved by none of the difference at this height and all of it on the ground, metres (200 ft). */
const EASE_FROM = 60
/** A first sounding further than this from the sim's ground is not ground, metres. */
export const SEED_WITHIN = 4
/** From one sounding to the next the ground's difference may change by this much, metres, */
const STEP_ROOM = 0.4
/** and by this much more for every metre travelled between them. */
const SLOPE_ROOM = 0.03
/** With no sounding following on for this long, or this far, the ground is found afresh: seconds, metres. */
const LOST_S = 3
const LOST_M = 80

export class ViewRide {
  /**
   * How far Google's surface sits above the sim's ground under the aircraft, metres, as last
   * sounded: whatever is there, a roof included. The aircraft's shadow lies on it.
   */
  under = 0
  private ride = 0
  private target = 0
  private since = 1
  private clock = 0
  private fineAt = -Infinity
  private finest = Infinity
  /** The difference between the two grounds that the view rides on, or null while none is known. */
  private ground: number | null = null
  private at: [number, number] = [0, 0]
  private followed = 0

  /**
   * Call every frame. `simGround` is the sim's own ground height under the aircraft, `agl`
   * its height above that, `matched` whether Google's ground has been set to the runway's
   * height yet, and `sound` looks straight down at Google's surface. Returns the lift, metres.
   */
  update(e: number, n: number, simGround: number, agl: number, dt: number, matched: boolean, sound: (e: number, n: number) => Sounding | null): number {
    this.clock += dt
    this.since += dt
    if (this.since >= 0.2) {
      this.since = 0
      if (agl > LOOK_BELOW || !matched) {
        this.target = 0
        this.under = 0
        this.ground = null
      } else {
        const there = sound(e, n)
        // Use the finest tiles only, so it does not bob as coarser ones are swapped in; but if
        // nothing that fine has been seen for a while, this place has none, and take what there is.
        const stale = this.clock - this.fineAt > 4
        if (there && (there.across <= this.finest * 1.5 || stale) && Math.abs(there.height - simGround) < 15) {
          this.finest = stale ? there.across : Math.min(this.finest, there.across)
          this.fineAt = this.clock
          const now = there.height - simGround
          this.under = now
          const moved = Math.hypot(e - this.at[0], n - this.at[1])
          const lost = this.ground === null || this.clock - this.followed > LOST_S || moved > LOST_M
          const follows = this.ground !== null && Math.abs(now - this.ground) <= STEP_ROOM + SLOPE_ROOM * moved
          if (follows || (lost && Math.abs(now) <= SEED_WITHIN)) {
            this.ground = now
            this.at = [e, n]
            this.followed = this.clock
          } else if (lost) {
            // nothing here to go by: back to the sim's own ground
            this.ground = null
          }
        }
        this.target = (this.ground ?? 0) * Math.min(1, Math.max(0, 1 - agl / EASE_FROM))
      }
    }
    this.ride += (this.target - this.ride) * Math.min(1, dt / 0.6)
    return this.ride
  }
}
