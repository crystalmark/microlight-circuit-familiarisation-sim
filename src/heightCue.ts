// A height cue for the landing: ticks that come faster and higher as the wheels near the
// ground, like a parking sensor. A real flexwing has nothing of the kind. It is here because
// height is hard to judge in a headset, where the ground close by is a flat photo and there
// is no feel of the air: it lets the round-out and hold-off be flown looking at the far end
// of the runway, as they should be. It can be switched off on the page.

const FT = 3.28084

/** Ticks begin below this height, feet. */
export const CUE_FROM_FT = 30
/** It has to have been above this since leaving the ground, feet, so a take-off is silent. */
export const CUE_ARMED_ABOVE_FT = 40

/**
 * The tick for a wheel height: how long between ticks, seconds, and their pitch, Hz. Null
 * above the height they begin at. One a second at 30 ft, three a second at 10 ft, ten a
 * second from 3 ft down; the pitch rises an octave on the way.
 */
export function tickFor(heightFt: number): { every: number; hz: number } | null {
  if (heightFt >= CUE_FROM_FT) return null
  const h = Math.max(0, heightFt)
  return { every: Math.max(0.1, h / CUE_FROM_FT), hz: 520 * 2 ** (1 - h / CUE_FROM_FT) }
}

export class HeightCue {
  enabled = true
  private audio: AudioContext | null = null
  private armed = false
  private wait = 0

  constructor() {
    // browsers only let sound start from something the user did: a click, a key, entering the headset
    const wake = () => {
      try {
        this.audio ??= new AudioContext()
        void this.audio.resume()
      } catch {
        // no sound on this device: the cue stays silent
      }
    }
    for (const kind of ['pointerdown', 'keydown'] as const) addEventListener(kind, wake)
    this.wake = wake
  }

  /** Call when the headset session starts, which also counts as something the user did. */
  readonly wake: () => void

  /** `height` is the wheels above the ground, metres. */
  update(dt: number, height: number, onGround: boolean) {
    const feet = height * FT
    if (onGround) {
      this.armed = false
      return
    }
    if (feet > CUE_ARMED_ABOVE_FT) this.armed = true
    const tick = this.armed && this.enabled ? tickFor(feet) : null
    if (!tick) {
      this.wait = 0
      return
    }
    this.wait -= dt
    if (this.wait > 0) return
    this.wait = tick.every
    this.sound(tick.hz)
  }

  private sound(hz: number) {
    const a = this.audio
    if (!a || a.state !== 'running') return
    const osc = a.createOscillator()
    const gain = a.createGain()
    osc.type = 'sine'
    osc.frequency.value = hz
    // a short tick with soft edges, quiet enough not to be a nuisance
    const t = a.currentTime
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.16, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07)
    osc.connect(gain).connect(a.destination)
    osc.start(t)
    osc.stop(t + 0.08)
  }
}
