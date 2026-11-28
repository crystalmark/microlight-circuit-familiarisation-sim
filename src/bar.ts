// Turning where the pilot's hands are into bar input, for the headset.
// Kept free of graphics so it can be checked by the tests.
//
// Positions are metres in the cockpit's own axes, measured from the pilot's eyes:
// x to the right, y up, and -z forwards (so a hand held out in front has a negative z).

export interface Point3 {
  x: number
  y: number
  z: number
}

/** Bar movement for full input: forwards (and back, when there is room) and sideways. */
export const BAR_PITCH_TRAVEL = 0.2
export const BAR_ROLL_TRAVEL = 0.25
/** Hands cannot come back further than this far in front of the eyes: the pilot's chest is there. */
export const CHEST = 0.15

/**
 * Where the bar sits hands-off until the pilot sets their own: 40 cm in front of the
 * eyes and 35 cm below them, about where a trike's bar is with the arms comfortably bent.
 */
export const DEFAULT_NEUTRAL: Point3 = { x: 0, y: -0.35, z: -0.4 }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * The front strut, as a line from its foot in the pod to the hang point, in the same axes.
 * It leans back towards the pilot as it rises, so the higher the bar is held, the sooner
 * the two meet. The foot is placed so that the bar pushed fully out along its usual swing
 * (20 cm forward, rising 10 cm) comes to rest against the strut.
 */
export const FRONT_STRUT = { foot: { y: -0.95, z: -1.125 }, top: { y: 1.0, z: 0.25 } }
/** The bar's middle can come no nearer the strut's than this: the two tubes touching. */
const STRUT_CLEAR = 0.034

/** The furthest forward (most negative z) the bar can be at a given height, with the strut in the way. */
export function strutStop(y: number): number {
  const { foot, top } = FRONT_STRUT
  return foot.z + ((y - foot.y) / (top.y - foot.y)) * (top.z - foot.z) + STRUT_CLEAR
}

/** Hands-off must sit between these distances in front of the eyes, so there is room to move the bar both ways. */
export const NEUTRAL_NEAREST = 0.25
export const NEUTRAL_FURTHEST = 0.5

/**
 * Where to put hands-off when the pilot asks for it to be where their hands are.
 * If the hands are too close in or too far out, the nearest sensible place is used,
 * so setting it with the arms stretched out does not leave the bar stuck at one end.
 */
export function neutralFrom(hands: Point3): Point3 {
  return { x: hands.x, y: hands.y, z: -clamp(-hands.z, NEUTRAL_NEAREST, NEUTRAL_FURTHEST) }
}

/** How far the bar can be pulled back from this neutral before the hands reach the chest. */
export function backTravel(neutral: Point3): number {
  return clamp(-neutral.z - CHEST, 0.06, BAR_PITCH_TRAVEL)
}

/**
 * Bar input from where the hands are now and where they sit hands-off.
 * pitch: +1 = pulled fully back, -1 = pushed fully forward. roll: +1 = bar moved fully left (roll right).
 *
 * Pulling back always reaches full input by the time the hands meet the chest, however
 * close to the body the neutral was set. Without that, a neutral taken with the hands
 * near the body leaves nowhere to pull to.
 */
export function barInput(hands: Point3, neutral: Point3): { pitch: number; roll: number } {
  const back = hands.z - neutral.z // + = towards the pilot
  const pitch = back >= 0 ? Math.min(1, back / backTravel(neutral)) : Math.max(-1, back / BAR_PITCH_TRAVEL)
  const roll = clamp(-(hands.x - neutral.x) / BAR_ROLL_TRAVEL, -1, 1)
  return { pitch, roll }
}

/**
 * The other way round: where the bar sits for a given input. Used to draw the bar
 * springing back to neutral once it is let go.
 */
export function barPlace(input: { pitch: number; roll: number }, neutral: Point3): Point3 {
  const back = input.pitch >= 0 ? input.pitch * backTravel(neutral) : input.pitch * BAR_PITCH_TRAVEL
  return { x: neutral.x - input.roll * BAR_ROLL_TRAVEL, y: neutral.y, z: neutral.z + back }
}

/**
 * Where the bar is while held. It moves by as much as the hands have moved since they
 * took hold, from wherever it was at that moment, so taking hold never makes it jump
 * and its neutral place stays put.
 *
 * One exception: hands that took hold close to the body have little room to come back
 * before they meet the chest. Their pull is then geared up, so the bar is still fully
 * back by the time they get there.
 */
export function heldBarPlace(barAtGrab: Point3, handsAtGrab: Point3, hands: Point3, neutral: Point3): Point3 {
  let back = hands.z - handsAtGrab.z // + = towards the pilot
  if (back > 0) {
    const room = Math.max(0.06, -handsAtGrab.z - CHEST)
    const needed = neutral.z + backTravel(neutral) - barAtGrab.z
    back *= Math.max(1, needed / room)
  }
  const y = barAtGrab.y + hands.y - handsAtGrab.y
  // The bar stops where the real one does: against the front strut going forward (full travel,
  // or sooner if it is held high, where the strut is nearer), and at the chest coming back.
  // The hands can go on; the bar cannot.
  const furthest = Math.max(neutral.z - BAR_PITCH_TRAVEL, strutStop(y))
  return {
    x: barAtGrab.x + hands.x - handsAtGrab.x,
    y,
    z: clamp(barAtGrab.z + back, Math.min(furthest, neutral.z), neutral.z + backTravel(neutral)),
  }
}

// ---- holding the bar and letting go
//
// The controllers are always in the pilot's hands, so the sim needs another way to tell
// "holding the bar" from "hands off". It goes by how the hand is turned: palm down, as
// when gripping a bar, holds it; thumb up, the way a controller is normally held, lets go.

/** Turned flatter than this, the hand takes hold. 1 = thumb straight up, 0 = palm flat. */
export const GRAB_BELOW = 0.45
/** Turned more upright than this, the hand lets go. Between the two, nothing changes, so it does not flicker. */
export const RELEASE_ABOVE = 0.7

/** Is this hand holding the bar, given how upright it is now and whether it was holding a moment ago? */
export function holdingBar(thumbUp: number, was: boolean): boolean {
  if (thumbUp < GRAB_BELOW) return true
  if (thumbUp > RELEASE_ABOVE) return false
  return was
}

/**
 * Where the middle of the bar is, from whichever hands are holding it (null = not holding).
 * `offsets` is how far each hand sits from the middle, so one hand alone can still place it.
 */
export function barCentre(hands: (Point3 | null)[], offsets: Point3[]): Point3 | null {
  let n = 0
  const sum = { x: 0, y: 0, z: 0 }
  hands.forEach((h, i) => {
    if (!h) return
    sum.x += h.x - offsets[i].x
    sum.y += h.y - offsets[i].y
    sum.z += h.z - offsets[i].z
    n++
  })
  return n ? { x: sum.x / n, y: sum.y / n, z: sum.z / n } : null
}
