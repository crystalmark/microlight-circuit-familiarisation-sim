// Flight model. No graphics in here: it only knows numbers, so it can later
// run on the computer as a separate program feeding the headset.
//
// This version treats the aircraft as a point with a bank angle. The bar sets
// how hard the wing is working (its lift coefficient); speed, climb and turn
// follow from lift, drag, thrust and weight. The engine is described by its
// rpm, as the pilot reads it. The proper two-body weight-shift model (wing
// hinged to trike) replaces this later.
//
// Axes: e east, n north, u up, all metres. u is the height of the wheels above
// sea level. Heading is radians clockwise from north.

import { DEFAULT_GROUND, type Ground } from './surface.ts'

export interface Controls {
  /** Bar fore/aft. +1 = pulled fully in (fast), -1 = pushed fully out (slow). */
  pitch: number
  /** +1 = roll right (bar moved left), -1 = roll left. */
  roll: number
  /** 0 = idle, 1 = full. Sets the rpm the engine settles at. */
  throttle: number
  /** Nosewheel steering on the ground. +1 = turn right. */
  steer: number
  /** 0 to 1. */
  brake: number
}

export interface World {
  groundHeight(e: number, n: number): number
  /** Wind as the direction the air is moving, m/s. */
  wind: { e: number; n: number }
  /** What the wheels are on at a point; long dry grass if not given. */
  surface?: (e: number, n: number) => Ground
}

export interface AircraftSpec {
  name: string
  /** Weight it is flying at: aircraft, fuel and crew. */
  massKg: number
  mtowKg: number
  wingAreaM2: number
  /** Stall speed at maximum weight. */
  stallAtMtowMs: number
  /** The weight the trim and cruise figures below were noted at (one person on board). */
  soloMassKg: number
  /** Hands-off indicated airspeed, solo. Heavier, the same trim flies faster. */
  trimMs: number
  /** Indicated airspeed with the bar fully in, solo, on full throttle. */
  fastMs: number
  /** The same with the throttle closed: without the engine driving it, it will not go nearly as fast. */
  idleFastMs: number
  /** How much slower it sits hands-off with the throttle closed than it does in level cruise. */
  idleTrimDropMs: number
  vneMs: number
  cd0: number
  /** Induced drag factor: cd = cd0 + k * cl^2. */
  k: number
  /**
   * Extra drag with the bar pulled in past the trim position, for every unit the lift
   * coefficient falls below its trim value, squared. A flexwing is not a clean wing at
   * speed: pulled in, the sail flattens and flutters and the trike and crew drag hard, so
   * it comes down steeply without going much faster.
   */
  barInDragK: number
  /**
   * Extra drag with the bar pushed out, for every unit the lift coefficient rises above
   * `highLiftCl`, squared. Slow, a flexwing's wing is working at a steep angle with its tips
   * twisted off, and it drags far more than the tidy cd0 + k cl^2 of a rigid wing: which is
   * why it loses its speed in a few seconds when it is held off just above the ground.
   *
   * It is a fit, not a measurement, and it applies in full only with the throttle closed. On
   * full throttle the real aircraft gathers speed quickly just after leaving the ground
   * (36 to 65 mph through the air in 4 s on the owner's track), which with the thrust as fitted
   * leaves no room for this drag; throttle closed it loses speed quickly in the hold-off,
   * which needs it. An idling propeller is a brake and a driving one is not, which is some
   * of the difference. So it fades out as the engine drives, and is gone by full throttle.
   */
  highLiftDragK: number
  highLiftCl: number
  /** Full-throttle thrust standing still, and the airspeed by which it has halved. */
  staticThrustN: number
  thrustFadeMs: number
  /**
   * Above this airspeed full-throttle thrust stops falling away, and then rises by
   * `thrustRise` of itself for each further multiple of that speed. The propeller is
   * pitched for cruise: as the speed builds it unloads, the engine revs up and gives more
   * power, which more than makes up for the thrust a fixed power would lose.
   */
  thrustHoldMs: number
  thrustRise: number
  maxRollRate: number
  idleRpm: number
  /** Full throttle. */
  maxRpm: number
  /** The most the engine should be run at for longer than a take-off. */
  maxContinuousRpm: number
  /** In flight the prop gives no push below about this. */
  zeroThrustRpm: number
  /** The rpm that holds level flight hands-off, solo, at cruiseAltFt. The thrust curve is fitted to it. */
  cruiseRpm: number
  cruiseAltFt: number
  /** Share of the cd0 drag that is on the trike and crew, not the wing. */
  trikeDragShare: number
  /** How hard the wheel brakes slow it when fully on, as a fraction of g. */
  brakeG: number
  /** How long the wing takes to follow a bar that is held, seconds. */
  barSettleS: number
  /**
   * How much of any lift beyond what holds the flight path steady goes into bending it.
   * 1 would be a bare point; less than that stands for the trike swinging under the wing,
   * which takes the snatch out of a push or a pull on the bar.
   */
  pathShare: number
  /**
   * How far a push on the bar is taken as a force and not a position, 0 to 1. The real bar
   * pushes back: the faster the aircraft is going for where the bar is, the harder it is to
   * hold there, so a steady push lets the bar creep forward only as the speed comes off.
   * Hands in a headset feel nothing and can put the bar anywhere. With this, lift beyond
   * what the flight path needs bends the path less the further out the bar is, as it would
   * if the push were the same strength.
   */
  pushAsForce: number
  /** The lift coefficient, about that of the approach, up to which a push is taken at its full value. */
  pushFromCl: number
  /**
   * Help with the hold-off, 0 (none) to 1. In the real aircraft the bar gets heavy as it is
   * pushed out at speed and the pilot feels the aircraft start to rise, so a balloon is
   * caught as it begins. A headset gives neither, and the same push goes on to a balloon of
   * several feet and a heavy arrival from the top of it. So within a few feet of the ground
   * with the throttle closed, lift to spare still stops the descent but mostly does not turn
   * into a climb: the aircraft floats level and loses its speed there. It is at full
   * strength below flareAssistFullM and has faded out by flareAssistTopM, and any power
   * above a slow idle turns it off, so a go-around climbs away as it should.
   */
  flareAssist: number
  flareAssistFullM: number
  flareAssistTopM: number
  /** Roughly how long a let-go bar takes to float back to its hands-off place, seconds. */
  handsOffSettleS: number
  /** Wing span, and how high the wing is above the ground with the wheels on it, metres: for ground effect. */
  spanM: number
  wingHeightM: number
  /**
   * How fast the undercarriage can meet the ground, m/s: the most it is built to take, and
   * the speed at which it gives way. Between the two it is damaged but holds.
   */
  gearLimitMs: number
  gearFailMs: number
  /**
   * Crosswind on the ground. A wind across the nose gets under the into-wind wing and
   * lifts it, the harder the faster the aircraft is moving. `crosswindHoldMs2` is the
   * crosswind times the airspeed, in m/s each, at which it takes the bar hard over to hold
   * the wing level; `groundTiltMaxRad` is how far the wing can tilt before its tip is on
   * the ground.
   */
  crosswindHoldMs2: number
  /** The wind lifts the wing no harder for air over it faster than this, m/s: see the ground roll. */
  crosswindFullMs: number
  groundTiltMaxRad: number
  /**
   * The air over the wing, m/s, above which a tip on the ground ends the run. Slower than
   * this (taxying) it only rests there: in a headset the bar is easily left to one side
   * while the hands are on the sticks, and that should not end a drive across the airfield.
   */
  tipStrikeMs: number
  /** How fast the nose swings into a wind across it once the wing has the weight, rad/s for each m/s of crosswind. */
  weathercock: number
  /** Sideways speed over the ground at touchdown that rolls it over, m/s. */
  driftFailMs: number
  eyeHeightM: number
}

const G = 9.80665
const RHO0 = 1.225
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const densityAt = (heightM: number) => RHO0 * Math.exp(-heightM / 9000)

/** What was happening as the wheels met the ground. */
export interface Touchdown {
  /** Counts up with each touchdown, bounces included. */
  count: number
  e: number
  n: number
  /** Radians clockwise from north: the way the nose was pointing. */
  heading: number
  /** Rate of descent on to the ground, m/s. */
  sinkMs: number
  /** Speed through the air and over the ground along the nose, m/s. */
  airMs: number
  groundMs: number
  /** Speed sideways over the ground, m/s: + is sliding to the right. */
  driftMs: number
  bankRad: number
}

export class FlightModel {
  e = 0
  n = 0
  u = 0
  /** True airspeed, m/s. */
  v = 0
  /** Flight path angle, radians, + is climbing. */
  gamma = 0
  heading = 0
  /**
   * Where the nose points, radians clockwise from north. `heading` is the way the aircraft
   * is going (over the ground on its wheels, through the air in flight). The two are the
   * same except for a moment after leaving the ground or touching down in a crosswind,
   * while the trike swings round: draw the view from this.
   */
  nose = 0
  /** In flight, the bank. On the wheels, how far the wind (or the pilot) has tilted the wing: + is right wing down. */
  bank = 0
  rollRate = 0
  /** Nose attitude for the view, radians. */
  pitch = 0
  cl = 0
  /** Engine speed, lagging the throttle a little. */
  rpm = 0
  onGround = true
  stalled = false
  crashed: string | null = null
  /** The last time the wheels met the ground from the air, or null if they have not yet. */
  touchdown: Touchdown | null = null
  /** How much the ground is helping the wing now, 0 (well clear of it) to about 0.15 (wheels on it). */
  cushion = 0
  /** Wheels above the ground, metres. */
  private agl = 0
  /** Rate of climb, m/s. */
  climb = 0

  readonly spec: AircraftSpec
  private readonly clMax: number
  private readonly clTrim: number
  /** How sharply thrust builds between zeroThrustRpm and maxRpm. */
  private readonly thrustPower: number

  // The trike hangs from the wing on a pivot, and the engine pushes the trike, not the
  // wing. More thrust swings the trike forward under the wing, so under power it sits
  // nose-up, and with the throttle closed it hangs nose-down. The wing itself is free to
  // keep its own angle to the air, so this changes the view from the seat, not the speed.
  /** How far the trike is swung forward compared with level cruise, radians. */
  swing = 0
  /** Swing of the trike in level cruise, the reference. */
  private readonly cruiseSwing: number
  /** The thrust that holds level flight hands-off, solo. */
  private readonly cruiseThrustN: number
  /** The engine's thrust now as a share of that: 0 with the throttle closed, 1 in level cruise, about 2 on full throttle at speed. */
  power = 0

  constructor(spec: AircraftSpec) {
    this.spec = spec
    const clAt = (massKg: number, ias: number) => (massKg * G) / (0.5 * RHO0 * ias * ias * spec.wingAreaM2)
    this.clMax = clAt(spec.mtowKg, spec.stallAtMtowMs)
    this.clTrim = clAt(spec.soloMassKg, spec.trimMs)
    this.cl = this.clTrim
    this.rpm = spec.idleRpm

    // Fit the thrust curve so that cruiseRpm exactly balances drag hands-off, solo, at cruiseAltFt.
    const sigma = densityAt(spec.cruiseAltFt / 3.28084) / RHO0
    const tas = spec.trimMs / Math.sqrt(sigma)
    const drag = 0.5 * RHO0 * spec.trimMs * spec.trimMs * spec.wingAreaM2 * (spec.cd0 + spec.k * this.clTrim * this.clTrim)
    const full = this.fullThrust(tas) * sigma
    const part = (spec.cruiseRpm - spec.zeroThrustRpm) / (spec.maxRpm - spec.zeroThrustRpm)
    this.thrustPower = Math.log(clamp(drag / full, 0.01, 0.99)) / Math.log(clamp(part, 0.01, 0.99))

    const trikeDrag = spec.trikeDragShare * spec.cd0 * 0.5 * RHO0 * spec.trimMs * spec.trimMs * spec.wingAreaM2
    this.cruiseSwing = (drag - trikeDrag) / (spec.soloMassKg * G)
    this.cruiseThrustN = drag
  }

  reset(e: number, n: number, headingDeg: number, world: World) {
    this.e = e
    this.n = n
    this.u = world.groundHeight(e, n)
    this.heading = (headingDeg * Math.PI) / 180
    this.nose = this.heading
    this.v = 0
    this.gamma = 0
    this.bank = 0
    this.rollRate = 0
    this.pitch = 0
    this.rpm = this.spec.idleRpm
    this.swing = 0
    this.power = 0
    this.climb = 0
    this.cl = this.clTrim
    this.onGround = true
    this.stalled = false
    this.crashed = null
    this.touchdown = null
    this.cushion = 0
  }

  /**
   * Put it in the air already flying, throttle closed: for starting on final approach.
   * `headingDeg` is the way it is to travel over the ground, so in a crosswind the nose is
   * set off into wind by the crab that holds that track. `ias` is airspeed, m/s; `gamma`
   * the angle of the path through the air, radians (down is negative).
   */
  startInAir(e: number, n: number, u: number, headingDeg: number, ias: number, gamma: number, world: World) {
    this.reset(e, n, headingDeg, world)
    const track = (headingDeg * Math.PI) / 180
    // the wind across the track, + from the left; the nose goes that way to cancel it
    const across = world.wind.e * Math.cos(track) - world.wind.n * Math.sin(track)
    this.heading = (track - Math.asin(clamp(across / ias, -0.7, 0.7)) + 2 * Math.PI) % (2 * Math.PI)
    this.nose = this.heading
    this.onGround = false
    this.u = Math.max(u, world.groundHeight(e, n) + 5)
    this.v = ias
    this.gamma = gamma
    this.climb = ias * Math.sin(gamma)
    // the wing already at the angle that carries it at this speed, so it does not lurch
    this.cl = Math.min(this.clMax, (this.spec.massKg * G) / (0.5 * this.density() * ias * ias * this.spec.wingAreaM2))
  }

  /**
   * Ground effect. Close to the ground the air cannot swirl down behind the wing as freely,
   * so the wing lifts a little more and drags less for the lift it makes: the float in a
   * flare. It depends on how high the wing is compared with its span. A flexwing's wing
   * sits high above its wheels, so it gets less of this than a low-wing aeroplane: about a
   * seventh off the drag-due-to-lift with the wheels on the ground, and almost nothing by
   * 15 ft up. (Wieselsberger's figures.)
   */
  private groundEffect(agl: number): number {
    const x = (Math.max(0, agl) + this.spec.wingHeightM) / this.spec.spanM
    return clamp((1 - 1.32 * x) / (1.05 + 7.4 * x), 0, 1)
  }

  /** Indicated airspeed, m/s. On the wheels `v` is speed over the ground, so the wind along the nose is added back. */
  get ias() {
    const through = this.onGround ? Math.max(0, this.v + this.headwind) : this.v
    return through * Math.sqrt(this.density() / RHO0)
  }
  /** The wind along the nose at the last moment on the wheels, m/s (+ = from ahead). */
  private headwind = 0

  /** The speed the bar's furthest-forward position asks for, at the solo weight: a little under the stall. */
  private get slowMs() {
    return this.spec.trimMs * Math.sqrt(this.clTrim / (this.clMax * 1.12))
  }

  /**
   * The speed the bar asks for, at the solo weight.
   *
   * Pushing out, equal movements give equal changes of speed, as they feel in the air: a
   * quarter of the way out is about 10 mph slower, not 20. (Lift goes with the square of
   * the speed, so sharing the lift out evenly along the bar's travel made the first few
   * centimetres far too powerful.)
   *
   * Pulling in, the first part of the travel does little and the last part a lot. On the
   * real aircraft the bar gets heavy quickly as it comes back, so a normal pull adds only
   * a few mph; in the headset there is no weight to feel, and the travel is shaped to
   * stand in for it.
   *
   * The engine matters at both ends. With the throttle closed the hands-off speed is a
   * few mph slower than under power. And how fast the bar on the chest will take it
   * depends on how hard the engine is driving: about 85 mph with the throttle closed,
   * and over 100 only on something like full throttle.
   */
  private speedFor(pitch: number, power: number) {
    const p = clamp(pitch, -1, 1)
    const trim = this.spec.trimMs - this.spec.idleTrimDropMs * (1 - clamp(power, 0, 1))
    const fast = lerp(this.spec.idleFastMs, this.spec.fastMs, clamp(power / 2, 0, 1))
    return p >= 0 ? lerp(trim, fast, p * p) : lerp(trim, this.slowMs, -p)
  }

  /** The lift coefficient a bar position gives. */
  private clFor(pitch: number, power: number) {
    return this.clTrim * (this.spec.trimMs / this.speedFor(pitch, power)) ** 2
  }

  /**
   * The bar position (as Controls.pitch) that holds this indicated airspeed in steady flight
   * at the present weight. `power` is 0 with the throttle closed, 1 in level cruise and 2 on
   * full throttle; left out, it is taken as the engine is now.
   */
  barFor(iasMs: number, power = this.power) {
    const cl = (this.spec.massKg * G) / (0.5 * RHO0 * iasMs * iasMs * this.spec.wingAreaM2)
    // the speed that lift coefficient means at the solo weight, which is what the bar's travel is marked in
    const speed = this.spec.trimMs * Math.sqrt(this.clTrim / cl)
    const trim = this.speedFor(0, power)
    return speed >= trim
      ? Math.sqrt(clamp((speed - trim) / (this.speedFor(1, power) - trim), 0, 1))
      : -clamp((trim - speed) / (trim - this.slowMs), 0, 1)
  }

  /** Thrust at full throttle and sea-level density: strong standing still, fading as the speed builds. */
  private fullThrust(v: number) {
    const s = this.spec
    const faster = Math.max(0, v - s.thrustHoldMs) / s.thrustHoldMs
    return (s.staticThrustN / (1 + clamp(v, 0, s.thrustHoldMs) / s.thrustFadeMs)) * (1 + s.thrustRise * faster)
  }

  /** The throttle setting (0 to 1) that gives this rpm. */
  throttleFor(rpm: number) {
    return clamp((rpm - this.spec.idleRpm) / (this.spec.maxRpm - this.spec.idleRpm), 0, 1)
  }

  private density() {
    return densityAt(this.u)
  }

  private thrust(v: number) {
    const s = this.spec
    if (this.rpm <= s.zeroThrustRpm) {
      // a slowly turning prop is a small brake
      return (-0.01 * v * v * (s.zeroThrustRpm - this.rpm)) / (s.zeroThrustRpm - s.idleRpm)
    }
    const full = this.fullThrust(v) * (this.density() / RHO0)
    const part = (this.rpm - s.zeroThrustRpm) / (s.maxRpm - s.zeroThrustRpm)
    return full * Math.pow(clamp(part, 0, 1), this.thrustPower)
  }

  step(dt: number, c: Controls, world: World) {
    if (this.crashed) return
    const s = this.spec

    const wanted = lerp(s.idleRpm, s.maxRpm, clamp(c.throttle, 0, 1))
    this.rpm += (wanted - this.rpm) * Math.min(1, dt / 0.6)

    // The bar sets the lift coefficient the wing settles at. A bar that is held gets there
    // quickly. A bar that has been let go floats back to its hands-off place in its own
    // time, so the speed can build as it does and the nose does not drop away.
    const handsOff = Math.abs(c.pitch) < 0.05
    this.power = clamp(this.thrust(this.v) / this.cruiseThrustN, 0, 2)
    this.cl += (this.clFor(c.pitch, this.power) - this.cl) * Math.min(1, dt / (handsOff ? s.handsOffSettleS : s.barSettleS))

    // past the stall the wing mushes: less lift, more drag
    this.stalled = this.cl > this.clMax
    const over = Math.max(0, this.cl - this.clMax)
    const clEff = this.cl - over * 1.6
    const flattened = Math.max(0, this.clTrim - clEff)
    this.agl = this.onGround ? 0 : this.u - world.groundHeight(this.e, this.n)
    this.cushion = this.groundEffect(this.agl)
    const steep = Math.max(0, clEff - s.highLiftCl)
    // The slow-speed drag is at its full value with the throttle closed and fades away as the
    // engine drives: see highLiftDragK. It is left off on the wheels, where the trike holds
    // the wing well short of the mush.
    const idle = 1 - clamp(this.power / 2, 0, 1)
    const cd =
      s.cd0 + s.k * (1 - this.cushion) * clEff * clEff + s.barInDragK * flattened * flattened + over * 0.5 + (this.onGround ? 0 : s.highLiftDragK * idle * steep * steep)
    // and a little more lift for the same bar
    const clNear = clEff * (1 + 0.35 * this.cushion)

    // (not on the take-off roll: the unstick was fitted to the real aircraft without it)
    if (this.onGround) this.stepGround(dt, c, world, clEff, cd)
    else this.stepAir(dt, c, world, clNear, cd)

    // the nose follows the way the aircraft is going, quicker on its wheels than in the air
    const off = ((this.heading - this.nose + 3 * Math.PI) % (2 * Math.PI)) - Math.PI
    this.nose = (this.nose + off * Math.min(1, dt / (this.onGround ? 0.45 : 0.7)) + 2 * Math.PI) % (2 * Math.PI)
  }

  private stepAir(dt: number, c: Controls, world: World, clEff: number, cd: number) {
    const s = this.spec
    const m = s.massKg
    const v = Math.max(this.v, 6)
    const q = 0.5 * this.density() * v * v
    const drag = q * s.wingAreaM2 * cd
    const thrust = this.thrust(v)
    const speeding = (thrust - drag) / m - G * Math.sin(this.gamma)

    // thrust on the trike, less the trike's own drag, swings it forward; it takes a moment to get there
    const trikeDrag = s.trikeDragShare * s.cd0 * q * s.wingAreaM2
    const swingNow = (thrust - trikeDrag) / (m * G) - this.cruiseSwing
    this.swing += (swingNow - this.swing) * Math.min(1, dt / 0.7)

    // The trike hangs under the wing like a pendulum. Slowing down swings it forwards,
    // which is the same as the bar coming in: the wing eases off. Speeding up does the
    // opposite. This is what stops a flexwing porpoising and lets it sit level hands-off.
    const swing = clamp(1 + 1.5 * (speeding / G), 0.75, 1.25)
    const lift = q * s.wingAreaM2 * clEff * swing

    // roll: the bar asks for a roll rate; heavier to move at low speed
    const authority = clamp(v / s.trimMs, 0.5, 1.3)
    const want = clamp(c.roll, -1, 1) * s.maxRollRate * authority - 0.04 * this.bank
    this.rollRate += (want - this.rollRate) * Math.min(1, dt / 0.4)
    this.bank = clamp(this.bank + this.rollRate * dt, -1.4, 1.4)

    const cg = Math.cos(this.gamma)
    this.v = Math.max(3, this.v + speeding * dt)
    // a pushed-out bar bends the path upwards less than its position alone would: see pushAsForce
    const spare = lift * Math.cos(this.bank) - m * G * cg
    let give = spare > 0 ? lerp(1, clamp(s.pushFromCl / this.cl, 0, 1), s.pushAsForce) : 1
    // Close to the ground with the throttle closed, lift to spare stops the descent but is
    // kept from turning into a climb: see flareAssist.
    const idle = 1 - clamp(this.power / 0.5, 0, 1)
    const held = s.flareAssist * idle * clamp(1 - (this.agl - s.flareAssistFullM) / (s.flareAssistTopM - s.flareAssistFullM), 0, 1)
    if (held > 0 && this.gamma >= 0) {
      if (spare > 0) give *= 1 - held
      // and what climb there already is dies away
      this.gamma -= this.gamma * held * Math.min(1, dt / 0.35)
    }
    this.gamma = clamp(this.gamma + ((s.pathShare * give * spare) / (m * v)) * dt, -1.3, 1.3)
    this.heading += ((lift * Math.sin(this.bank)) / (m * v * Math.max(cg, 0.2))) * dt
    this.heading = (this.heading + 2 * Math.PI) % (2 * Math.PI)

    const horiz = this.v * Math.cos(this.gamma)
    const ve = horiz * Math.sin(this.heading) + world.wind.e
    const vn = horiz * Math.cos(this.heading) + world.wind.n
    this.climb = this.v * Math.sin(this.gamma)
    const groundBefore = world.groundHeight(this.e, this.n)
    this.e += ve * dt
    this.n += vn * dt
    this.u += this.climb * dt

    // nose attitude of the trike: the flight path, plus how far the trike is swung forward by the
    // engine. Under full power it sits well nose-up; with the throttle closed it hangs nose-down.
    this.pitch = this.gamma + this.swing * 0.8

    const ground = world.groundHeight(this.e, this.n)
    if (this.u <= ground) {
      // how fast we met the ground, allowing for the ground itself rising or falling under us
      const sink = (ground - groundBefore) / dt - this.climb
      this.u = ground
      const along = ve * Math.sin(this.heading) + vn * Math.cos(this.heading)
      this.touchdown = {
        count: (this.touchdown?.count ?? 0) + 1,
        e: this.e,
        n: this.n,
        heading: this.heading,
        sinkMs: sink,
        airMs: horiz,
        groundMs: along,
        driftMs: ve * Math.cos(this.heading) - vn * Math.sin(this.heading),
        bankRad: this.bank,
      }
      if (sink > s.gearFailMs) this.crashed = 'Heavy landing: the undercarriage gave way'
      else if (Math.abs(this.bank) > 0.45) this.crashed = 'Wingtip strike'
      else if (Math.abs(this.touchdown.driftMs) > s.driftFailMs) this.crashed = 'Rolled over: too much sideways drift at touchdown'
      else {
        this.onGround = true
        // On the wheels, speed is over the ground, not through the air: take the wind off. (It
        // used to keep the airspeed. Into a wind the ground roll then began too fast by the
        // wind's speed, which was enough lift to fly again; each touch added the wind once more,
        // so a landing into even 5 kt skipped along at 80 mph for ever with the brake doing nothing.)
        //
        // In a crosswind the aircraft arrives pointing into wind and travelling along the
        // runway. The tyres take hold and the trike swings round to the way it is going,
        // which is how a flexwing is landed: so on the wheels it goes the way it was
        // travelling, and the nose follows over the next moment.
        const over = Math.hypot(ve, vn)
        if (over > 1) this.heading = (Math.atan2(ve, vn) + 2 * Math.PI) % (2 * Math.PI)
        this.v = over > 1 ? over : Math.max(0, along)
        this.gamma = 0
        this.bank = clamp(this.bank, -s.groundTiltMaxRad, s.groundTiltMaxRad)
        this.rollRate = 0
        this.climb = 0
      }
    }
  }

  private stepGround(dt: number, c: Controls, world: World, clEff: number, cd: number) {
    const s = this.spec
    const m = s.massKg
    const w = m * G
    const he = Math.sin(this.heading)
    const hn = Math.cos(this.heading)

    // slope of the ground under the wheels, along the way we are pointing
    const ahead = world.groundHeight(this.e + he * 2, this.n + hn * 2)
    const behind = world.groundHeight(this.e - he * 2, this.n - hn * 2)
    const slope = Math.atan2(ahead - behind, 4)

    // airspeed over the wing = ground speed plus the headwind
    const headwind = -(world.wind.e * he + world.wind.n * hn)
    this.headwind = headwind
    const air = Math.max(0, this.v + headwind)
    // and the air moving across the nose, m/s: + is from the left, going to the right
    const across = world.wind.e * hn - world.wind.n * he
    const q = 0.5 * this.density() * air * air
    const lift = q * s.wingAreaM2 * clEff
    const drag = q * s.wingAreaM2 * cd
    const onWheels = Math.max(0, w * Math.cos(slope) - lift)

    // on its wheels the trike cannot swing: the bar alone sets the wing
    this.swing = 0
    const push = this.thrust(air) - drag - w * Math.sin(slope)
    // Rolling on whatever is under the wheels, plus the brake. Rolling drag fades as the wing takes the weight;
    // the brake is taken at its full strength whatever the speed, which is how it behaves
    // in practice (the pilot's weight and the nose-down pitch of braking keep the wheels loaded).
    const under = world.surface?.(this.e, this.n) ?? DEFAULT_GROUND
    const grip = under.rolling * onWheels + s.brakeG * under.grip * clamp(c.brake, 0, 1) * w
    if (this.v < 0.05 && Math.abs(push) <= grip) {
      this.v = 0
    } else {
      this.v = Math.max(0, this.v + ((push - grip) / m) * dt)
    }

    // nosewheel steering, limited so it cannot corner harder than half a g
    let turn = (this.v * Math.tan(clamp(c.steer, -1, 1) * 0.45)) / 1.9
    if (this.v > 1) turn = clamp(turn, -(0.5 * G) / this.v, (0.5 * G) / this.v)
    // Weathercocking: a wind across the nose swings it into wind. The nosewheel holds it while
    // the weight is on the wheels; as the wing takes the weight there is less and less to hold it.
    const light = clamp(lift / (w * Math.cos(slope)), 0, 1)
    if (this.v > 2) turn -= s.weathercock * across * light
    this.heading = (this.heading + turn * dt + 2 * Math.PI) % (2 * Math.PI)

    // The wind gets under the into-wind wing and lifts it; the pilot holds it down with the
    // bar. Left alone in enough crosswind, the wing goes over until its tip is on the ground.
    const through = Math.hypot(air, across)
    // The wind's lifting grows with the air over the wing only up to `crosswindFullMs`, about
    // the speed the wheels leave the ground at; the bar's hold on the wing goes on growing.
    // It was fitted to the take-off roll, which never gets faster than that on the wheels, and
    // was left growing with the square of the speed: on the landing roll, arriving at 60 mph,
    // 5 kt across with the bar left alone had the tip on the ground in two and a half seconds.
    const felt = Math.min(through, s.crosswindFullMs)
    const lifting = clamp((across * felt) / s.crosswindHoldMs2, -1.5, 1.5)
    const authority = (speed: number) => clamp(speed / s.trimMs, 0.3, 1.3)
    const want = (clamp(c.roll, -1, 1) * authority(through) + lifting * authority(felt)) * s.maxRollRate
    this.rollRate += (want - this.rollRate) * Math.min(1, dt / 0.4)
    this.bank += (this.rollRate - this.bank / 1.5) * dt
    if (Math.abs(this.bank) >= s.groundTiltMaxRad) {
      this.bank = Math.sign(this.bank) * s.groundTiltMaxRad
      this.rollRate = 0
      // standing or taxiing it just rests there; at speed it is a wingtip dug in
      if (through > s.tipStrikeMs && this.v > 5) {
        // say whose doing it was: the wind's, or the bar held over further than the wind was pushing
        const held = Math.sign(c.roll) === Math.sign(this.bank) && Math.abs(c.roll) * authority(through) > Math.abs(lifting) * authority(felt)
        this.crashed = `${held ? 'The wing was held over' : 'The wind got under the wing'}: wingtip on the ground`
      }
    }

    this.e += this.v * he * dt
    this.n += this.v * hn * dt
    this.u = world.groundHeight(this.e, this.n)
    // the nose comes down onto its wheel over a moment, not in an instant
    this.pitch += (slope - this.pitch) * Math.min(1, dt / 0.25)
    this.climb = this.v * Math.sin(slope)

    const stall = s.stallAtMtowMs * Math.sqrt(s.massKg / s.mtowKg)
    if (lift > w * Math.cos(slope) && air > stall * 0.9 && !this.crashed) {
      this.onGround = false
      // Through the air it is going at its speed over the ground less the wind. In a crosswind
      // that is not the way the wheels were pointing: the path over the ground carries on
      // along the runway, and the nose swings into wind (the model's `nose` follows `heading`).
      const ae = this.v * he - world.wind.e
      const an = this.v * hn - world.wind.n
      this.v = Math.hypot(ae, an)
      this.heading = (Math.atan2(ae, an) + 2 * Math.PI) % (2 * Math.PI)
      this.gamma = slope
      this.u += 0.05
    }
  }
}
