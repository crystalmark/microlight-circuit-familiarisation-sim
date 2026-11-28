import type { AircraftSpec } from './flightModel'

const MPH = 0.44704

// P&M QuikR with a Rotax 912S.
//
// Fitted to the owner's own aircraft:
// - One person on board, it is trimmed to fly hands-off and level at 75 mph
//   with the engine at 3,300 rpm. The thrust curve passes through that point.
//   (He first quoted 5,300 and corrected it the next day.)
// - His SkyDemon track of 21 November 2026 (tracks/, read with tools/track_report.py):
//   * Take-off his way for a bumpy field: bar fully forward from the start, so it
//     unsticks at minimum speed. It was doing 33 mph over the ground 5 s and 25 m
//     after first moving, into a 6 kt headwind, with the first 20 m of runway 11
//     running nearly 3% downhill. He then eases the bar back, stays low, and
//     reached about 58 mph over the ground at 9 s, before climbing away.
//     From his videos, he is off in about 6 s even with a passenger.
//   * Full-throttle climb of 1,100 to 1,250 ft/min at about 64 mph through the air.
//   * Steepest descent of about 650 ft/min over 20 s, throttle closed. The owner says 650 ft/min
//     is also the most he has ever seen it come down. So drag (cd0) is set to give
//     650 ft/min with the throttle closed at 75 mph.
//     (The track put that descent at 62 to 65 mph through the air, and level cruise at 68.
//     I first took the GPS figures as reading a tenth under his ASI. Wrong: the QuikR has a
//     trimmer, which he sets anywhere from 65 to 85 mph, and it was at about 68 that day.
//     Take GPS airspeeds at face value. The model is still fixed at a 75 mph trim; a trim
//     control is on the to-do list.)
//   Full-throttle thrust (staticThrustN, thrustFadeMs) is set from the take-off
//   and the climb.
//
// - On full throttle, from the owner: letting go of the bar does not make it dive; with the
//   bar pulled right back it runs to over 100 mph and it is hard to make it descend.
//   He has not been past 90 mph himself; VNE is 120 mph. With the drag above, full
//   throttle and the bar right back gives about 105 mph still climbing gently.
//
// - The brake stops it from 70 mph in about 5 seconds (brakeG).
//
// - The bar and speed, from the owner after flying the sim: throttle closed and the bar neutral
//   it comes down at 75 mph. Easing the bar out a little slows the descent at first, then
//   it carries on down at a lower airspeed, without climbing. Final is flown below 65 mph.
//   Bar fully out it slows to below 38 mph, the stall at maximum weight. So equal
//   movements of the bar give equal changes of speed (a quarter out is about 64 mph, half
//   54, three-quarters 43, fully out about 36), the wing takes most of a second to follow
//   the bar (barSettleS), and only half of any extra lift bends the flight path (pathShare).
//
// - Corrected by the owner on 27 November 2026: throttle closed and the bar neutral, the real
//   aircraft comes down a few mph UNDER the 75 mph trim, and pulling the bar back does not
//   often take it above 80. The track agrees: its one real descent (72 s, 1,810 to 1,220 ft)
//   averaged 65 mph through the air against 68 in level flight, 4% slower, and was never
//   faster than level cruise. So with the throttle closed the trim is 3 mph slower
//   (idleTrimDropMs: 72 mph, about 600 ft/min), and the pull is progressive, to stand in
//   for the bar getting heavy, which the headset cannot give.
//
// - And later the same day: it will not do 105 mph with the throttle closed, even with the
//   bar on the chest; it only reaches that sort of speed in a descent with high rpm. So how
//   fast the bar on the chest takes it depends on the engine (idleFastMs to fastMs): about
//   85 mph and 840 ft/min with the throttle closed, 93 mph at the 3,300 rpm of level
//   cruise, and 105 only on full throttle. Throttle closed, 10 cm back is about 75 mph.
//   The 85 is a guess from "does not often go above 80"; he has not given a figure.
//
// - And later still (27 November 2026), flying East Fortune's runway 11, where the final turn
//   may not be below 200 ft and the final is very short: throttle closed and bar right in, the
//   sim did not come down fast enough to make the runway, and the real aircraft does. So the
//   wing is now draggy with the bar pulled in past trim (barInDragK): throttle closed and bar
//   on the chest it is still 85 mph but comes down at about 1,230 ft/min, about 1 in 6, where
//   it was 840 and 1 in 9. Nothing changes at or below trim speed. The price is at the top
//   end: full throttle with the bar right back is now about 95 mph and level, not 105 and
//   climbing, even with full-throttle thrust held up at speed (thrustHoldMs, thrustRise).
//   He once said it should run to over 100 like that, but has not been past 90 himself; the
//   two cannot both be had without figures for how hard the engine pulls at speed.
//
// - And on the flare (27 November 2026). His landing: throttle closed, round out, then the bar
//   slowly forward as the speed goes, to touch as slowly as it will fly with the bar fully
//   forward. In the sim that ballooned, kept its speed and would not settle. Three causes:
//   * The wing was far too slippery slow: 9:1 at 42 mph, so held off it took nine or ten
//     seconds to lose its speed. It now drags hard as the bar goes out with the throttle
//     closed (highLiftDragK, highLiftCl): 520 ft/min at 52 mph, 690 at 42, about 1,050 in the
//     mush with the bar on the strut. All of those are fitted to the flare feeling right, not
//     measured; a VSI reading at 45 mph with the throttle closed would pin them down.
//   * A push was taken as a wing angle whatever the speed, so the last half of the bar's
//     travel at 55 mph asked for two or three times the aircraft's weight in lift. The real
//     bar pushes back and nobody gets it there at that speed. Now the further out the bar,
//     the less of the extra lift goes into bending the path upwards (pushAsForce, pushFromCl).
//     Steady flight, and so every speed-for-bar-position figure above, is unchanged.
//   * The wing took 0.8 s to follow the bar, which near the ground means pushing, seeing
//     nothing happen, pushing more, and then getting all of it at once. Now 0.5 s.
//
// - Full throttle shows 5,800 rpm. That is for take-off only: beyond the take-off the
//   pilot should use no more than 5,400.
//
// Still first guesses: the stall, the rpm below which the prop gives no push (2,200
// here), idle (1,800), and so the shape of the thrust curve below 3,300.
// Best glide works out at about 10:1.
export const QUIK_R: AircraftSpec = {
  name: 'P&M QuikR 912S',
  massKg: 335,
  mtowKg: 409,
  wingAreaM2: 10.6,
  stallAtMtowMs: 38 * MPH,
  soloMassKg: 335,
  trimMs: 75 * MPH,
  fastMs: 95 * MPH,
  idleFastMs: 85 * MPH,
  idleTrimDropMs: 3 * MPH,
  vneMs: 120 * MPH,
  cd0: 0.03,
  k: 0.061,
  barInDragK: 1.9,
  highLiftDragK: 0.16,
  highLiftCl: 0.6,
  staticThrustN: 2560,
  thrustFadeMs: 20,
  thrustHoldMs: 34.5,
  thrustRise: 0.8,
  maxRollRate: 0.6,
  idleRpm: 1800,
  maxRpm: 5800,
  maxContinuousRpm: 5400,
  zeroThrustRpm: 2200,
  cruiseRpm: 3300,
  cruiseAltFt: 1500,
  trikeDragShare: 0.5,
  brakeG: 0.56,
  barSettleS: 0.5,
  pathShare: 0.5,
  pushAsForce: 1,
  pushFromCl: 0.75,
  handsOffSettleS: 4.5,
  spanM: 8.4,
  wingHeightM: 3.2,
  // Microlight undercarriages are built to meet the ground at about 2.1 m/s (415 ft/min) at
  // the most (BCAR Section S, for this wing loading). Past about 3 m/s (590 ft/min) it is taken to give way.
  gearLimitMs: 2.1,
  gearFailMs: 3.0,
  // Crosswind on the ground. With these, hands off the bar on the take-off roll, 5 kt across
  // tilts the wing about 4 degrees, 10 kt about 9, and at 15 kt the tip goes on the ground;
  // held down with half the bar's travel, 15 kt across is manageable. 15 kt is taken as the
  // QuikR's crosswind limit: a figure from memory of the handbook, to be checked.
  crosswindHoldMs2: 140,
  groundTiltMaxRad: 0.26,
  // About 34 mph of air over the wing, which is nearly flying speed: a tip down slower than
  // that is a taxying mishap, not the end of the run. It was 22 mph, and a drive across
  // Glassonby at 25 to 30 mph with the bar off-centre kept ending in a restart (28 November 2026).
  tipStrikeMs: 15,
  weathercock: 0.02,
  driftFailMs: 10,
  eyeHeightM: 1.3,
}

/** The same aircraft loaded for one or two people. */
export function quikR(crew: 1 | 2): AircraftSpec {
  return crew === 2 ? { ...QUIK_R, massKg: QUIK_R.mtowKg } : QUIK_R
}
