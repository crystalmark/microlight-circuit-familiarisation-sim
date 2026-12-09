// How far to move the flight on for one drawn frame.
//
// The flight used to be moved on in fixed steps of 1/120 s, as many as had fallen due. At 60
// or 120 frames a second that is the same number every frame. A headset draws 72 or 90: then
// some frames got one step and some two, so at 67 mph the world went past 0.25 m in one
// frame and 0.50 m in the next where 0.42 m (or 0.33 m) each time was wanted. On the Mac it
// never showed. Now each frame is moved on by exactly its own length, in as many equal
// steps as keep each one no longer than the flight is tested at.

/** The steps to take for a frame `dt` seconds long, none longer than `longest`. */
export function paces(dt: number, longest: number): { count: number; each: number } {
  if (!(dt > 0) || !(longest > 0)) return { count: 0, each: 0 }
  const count = Math.max(1, Math.ceil(dt / longest - 1e-9))
  return { count, each: dt / count }
}
