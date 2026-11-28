import type { Direction, Leg } from './circuit.ts'

// What to say on the radio at each point round a circuit or an overhead join, as the UK
// Radiotelephony Manual (CAP 413) has it for the two kinds of airfield a microlight mostly
// uses:
//
// - An air/ground station ("East Fortune Radio"). Someone may answer with the runway in use,
//   the wind and known traffic, but gives no instructions. The first call carries the
//   station's name and the full callsign; after that each call starts with the callsign,
//   shortened once contact is made.
// - Nobody on the ground ("Troutbeck Traffic"), on the airfield's own frequency or on
//   SafetyCom, which many airfields share. Every call is a broadcast to other aircraft, so
//   every call starts with the place and the full callsign.
//
// These are the calls a pilot makes whether or not anyone replies. They are a prompt for
// practising, not a substitute for the airfield's own briefing.

export interface Station {
  /** As spoken: "East Fortune Radio", "Troutbeck Traffic". */
  name: string
  /** As it is written on a plate, for example "118.755". */
  frequency: string
  /** True when the airfield publishes nothing and SafetyCom has been taken as the default. */
  assumed?: boolean
}

/** SafetyCom: the UK frequency for airfields with none of their own. */
export const SAFETYCOM = '135.480'

/** The station to use at an airfield: its own if one is recorded, otherwise "<name> Traffic" on SafetyCom. */
export function stationFor(airfieldName: string, given?: { station: string; frequency: string }): Station {
  if (given?.station && given.frequency) return { name: given.station, frequency: given.frequency }
  return { name: `${airfieldName} Traffic`, frequency: SAFETYCOM, assumed: true }
}

/** The callsign flown under until the pilot types their own: the made-up one the Radiotelephony Manual uses in its examples. */
export const DEFAULT_CALLSIGN = 'G-ABCD'

/** A typed callsign tidied up: capitals, letters, figures and hyphens only, eight at most; or null if nothing is left. */
export function tidyCallsign(typed: string | null | undefined): string | null {
  const tidy = (typed ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8)
  return tidy.replace(/-/g, '').length >= 2 ? tidy : null
}

/** "G-ABCD" shortened as a ground station would shorten it: the first letter and the last two, "G-CD". */
export function shortCallsign(callsign: string) {
  const letters = callsign.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  return letters.length > 3 ? `${letters[0]}-${letters.slice(-2)}` : callsign.toUpperCase()
}

export interface Calls {
  /** On the way in, a few miles out, before joining overhead. */
  inbound: string
  /** Before rolling for take-off. */
  departure: string
  /** Clear of the runway after landing. */
  vacated: string
  /** At each leg, where there is a call to make there. */
  legs: Partial<Record<Leg, string>>
  /**
   * The same calls cut down to their key words, without the station or the callsign: short
   * enough to sit under a leg's name in the sky without getting in the way.
   */
  brief: { departure: string; legs: Partial<Record<Leg, string>> }
}

const ft = (n: number) => n.toLocaleString('en-GB')

/**
 * The calls for one runway direction. `joinFt` is the height the overhead join arrives at,
 * feet above the runway. The pilot's own position and height in the first call are left as
 * a reminder in brackets, since the sign cannot know where it will be read from.
 */
export function radioCalls(station: Station, callsign: string, d: Direction, joinFt: number, type = 'flexwing'): Calls {
  const full = callsign.toUpperCase()
  const unattended = /traffic$/i.test(station.name)
  // to other aircraft every time, the place and the whole callsign; to a ground station, the short callsign
  const me = unattended ? `${station.name}, ${full}` : shortCallsign(full)
  const runway = `runway ${d.number}`
  // left-hand is the rule and is not said; a right-hand circuit is
  const hand = d.hand === 'right' ? ' right-hand' : ''
  const brief: Calls['brief'] = {
    departure: unattended ? `lining up ${runway}, taking off` : `ready for departure, ${runway}`,
    legs: {
      overhead: 'overhead, descending dead side',
      deadside: 'dead side, descending',
      join: 'crosswind',
      downwind: `downwind${hand}, ${runway}, to land`,
      base: 'base leg',
      final: `final, ${runway}, to land`,
    },
  }
  const whole = (words: string) => `${me}, ${words}`
  return {
    inbound: unattended
      ? `${station.name}, ${full}, ${type}, (where you are, your height), joining overhead for ${runway}`
      : `${station.name}, ${full}, ${type}, (where you are, your height), inbound, request airfield information`,
    departure: whole(brief.departure),
    vacated: whole('runway vacated'),
    legs: {
      overhead: whole(`overhead, ${ft(joinFt)} ft, descending dead side, ${runway}`),
      deadside: whole(`dead side, descending, ${runway}`),
      join: whole(`crosswind, ${runway}`),
      downwind: whole(brief.legs.downwind!),
      base: whole(`base leg, ${runway}`),
      final: whole(brief.legs.final!),
    },
    brief,
  }
}

/** Break a call into lines of about `width` letters, at its commas, for a sign. */
export function wrapCall(call: string, width = 38): string[] {
  const parts = call.split(', ')
  const lines: string[] = []
  let line = ''
  for (const part of parts) {
    const next = line ? `${line}, ${part}` : part
    if (line && next.length > width) {
      lines.push(`${line},`)
      line = part
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}
