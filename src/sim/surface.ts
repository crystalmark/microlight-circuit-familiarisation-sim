// What the wheels are running on, and what it does to rolling and braking.
//
// Figures are judgement, set against two things: the pilot's own "stops from 70 mph in
// about 5 seconds" on dry grass, and the surface factors taught on the BMAA Strip Skills
// course (after CAA Safety Sense 7c): compared with a hard dry runway, short dry grass
// adds 20% to the take-off distance and long dry grass 25%, wet grass 25 to 30%, and wet
// grass adds 35% to the landing distance. Those are cautious planning factors for
// aircraft in general. A QuikR one up has so much thrust for its weight that grass costs
// it less than that on take-off, but wet grass costs it more than that under braking.

export type SurfaceKind = 'hard' | 'short-grass' | 'long-grass' | 'sand'
export const SURFACES: SurfaceKind[] = ['hard', 'short-grass', 'long-grass', 'sand']

export interface Ground {
  /** Rolling drag as a fraction of the weight on the wheels. */
  rolling: number
  /** How much of the aircraft's dry-grass braking it gets here. */
  grip: number
}

/** Long dry grass: what the model assumed everywhere before surfaces were told apart. */
export const DEFAULT_GROUND: Ground = { rolling: 0.07, grip: 1 }

const DRY: Record<SurfaceKind, Ground> = {
  hard: { rolling: 0.025, grip: 1.15 },
  'short-grass': { rolling: 0.05, grip: 1 }, // mown to a centimetre or two
  'long-grass': DEFAULT_GROUND, // two to seven centimetres
  // A beach at low tide: the firm, damp sand below the high-water mark, which is what gets
  // landed on. It rolls a little heavier than mown grass and grips nearly as well. These are
  // a guess; no figures from the aircraft yet.
  sand: { rolling: 0.06, grip: 0.9 },
}

/** Wet: a little more drag from the water, and much less for the tyres to grip, on grass above all. */
const WET: Record<SurfaceKind, Ground> = {
  hard: { rolling: 0.03, grip: 0.85 },
  'short-grass': { rolling: 0.06, grip: 0.5 },
  'long-grass': { rolling: 0.085, grip: 0.5 },
  // sand with water lying on it, or soft: it drags at the wheels and gives under braking
  sand: { rolling: 0.1, grip: 0.6 },
}

export function ground(kind: SurfaceKind, wet = false): Ground {
  return (wet ? WET : DRY)[kind] ?? DEFAULT_GROUND
}

export function describe(kind: SurfaceKind, wet = false): string {
  if (kind === 'sand') return wet ? 'wet, soft sand' : 'firm sand'
  const name = kind === 'hard' ? 'hard runway' : kind === 'short-grass' ? 'short grass' : 'long grass'
  return wet ? `wet ${name}` : name
}
