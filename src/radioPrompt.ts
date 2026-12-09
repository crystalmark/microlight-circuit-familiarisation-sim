import { legName, LegTracker, type CircuitPoint, type GuidanceKind, type Leg } from './circuit.ts'
import type { Calls } from './radio.ts'

// Which radio call is due, for the plaque beside the radio. It follows the guidance drawn in
// the sky: the call before take-off while waiting on the ground, each leg's call as the leg
// begins, the first call a few miles out on the way in to an overhead join, and "runway
// vacated" once slowed down after landing. A call stays on the plaque until the next one is
// due, so it can be read when there is a moment to look down.

/** Within this far of the guidance line, in metres, you count as flying it. */
export const ON_LINE = 350
/** How long a call counts as newly due, seconds: the plaque marks it. */
export const FRESH_S = 12
/** How far out the first call comes up on the way in to an overhead join, metres (3 nm). */
const INBOUND_AT = 3 * 1852
/** Slower than this on the ground after a landing, m/s, and it is time for "runway vacated". */
const VACATED_BELOW = 8
/** This long after "runway vacated" came up, seconds, the next thing due is the call before take-off again. */
const NEXT_FLIGHT_S = 30

/** What the plaque shows: when the call is made, and the call itself with the callsign in it. */
export interface Prompt {
  when: string
  call: string
  /** True for the first few seconds after the call became due. */
  fresh: boolean
}

/** The guidance the calls follow, and the calls for it. */
export interface PromptGuidance {
  kind: GuidanceKind
  path: CircuitPoint[]
  /** Height of the runway above the sim's zero, metres. */
  runwayHeight: number
  calls: Calls
}

/** As much of the aircraft as the prompts need. */
export interface Whereabouts {
  e: number
  n: number
  u: number
  /** Speed, m/s: over the ground when on it. */
  v: number
  onGround: boolean
}

export class RadioPrompter {
  private guidance: PromptGuidance | null = null
  private due: { when: string; call: string; age: number } | null = null
  /** The last leg of the guidance flown along, so each call is prompted once as its leg begins. */
  private leg: Leg | null = null
  /** Whether it has left the ground since it was last put on the runway. */
  private flown = false
  /** How far it was from the circle over the airfield last time, to catch the moment of coming within range. */
  private lastRun = 0
  /** Which leg is being flown: by where the aircraft is and which way it is going. */
  private readonly tracker = new LegTracker()

  /** The guidance to follow, or none. Changing it starts the prompts afresh, but not the flight. */
  setGuidance(guidance: PromptGuidance | null) {
    this.guidance = guidance
    this.due = null
    this.leg = null
    this.lastRun = 0
    this.tracker.reset()
  }

  /** Back on the runway: nothing flown yet. */
  reset() {
    this.due = null
    this.leg = null
    this.flown = false
    this.lastRun = 0
    this.tracker.reset()
  }

  /** The call that is due now, or null if there is none (no guidance, or its calls are off). */
  update(dt: number, at: Whereabouts): Prompt | null {
    const g = this.guidance
    if (!g) return null
    if (this.due) this.due.age += dt
    const leg = this.tracker.update(g.path, { e: at.e, n: at.n, aal: at.u - g.runwayHeight, onGround: at.onGround }, ON_LINE)
    if (at.onGround) {
      this.leg = null
      if (!this.flown) this.say('Before take-off', g.calls.departure)
      else if (at.v < VACATED_BELOW) {
        this.say('Clear of the runway', g.calls.vacated)
        // still on the ground a while later: taxying back for another, so the next flight begins
        if (this.due && this.due.age > NEXT_FLIGHT_S) this.flown = false
      }
    } else {
      this.flown = true
      if (leg && leg !== this.leg) {
        const call = g.calls.legs[leg]
        if (call) this.say(legName(leg), call)
      }
      if (leg) this.leg = leg
      if (g.kind === 'overhead-join') {
        const run = Math.min(...g.path.filter((p) => p.leg === 'overhead').map((p) => Math.hypot(p.e - at.e, p.n - at.n)))
        if (!leg && this.lastRun > INBOUND_AT && run <= INBOUND_AT) this.say('Inbound', g.calls.inbound)
        this.lastRun = run
      }
    }
    return this.due ? { when: this.due.when, call: this.due.call, fresh: this.due.age < FRESH_S } : null
  }

  private say(when: string, call: string) {
    if (this.due?.call === call && this.due.when === when) return
    this.due = { when, call, age: 0 }
  }
}
