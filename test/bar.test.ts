// Checks on turning hand positions into bar input (the headset's bar). Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BAR_PITCH_TRAVEL, CHEST, DEFAULT_NEUTRAL, backTravel, barCentre, barInput, barPlace, heldBarPlace, holdingBar, neutralFrom, strutStop } from '../src/bar.ts'

// hands at a point this far in front of the eyes (metres), and this far to the right
const hands = (ahead: number, right = 0) => ({ x: right, y: -0.35, z: -ahead })
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, message ?? `${actual} is not ${expected}`)

test('with the usual neutral, the bar moves fully both ways', () => {
  const n = DEFAULT_NEUTRAL
  near(barInput(hands(0.4), n).pitch, 0)
  near(barInput(hands(0.6), n).pitch, -1, '20 cm forward is fully out')
  near(barInput(hands(0.2), n).pitch, 1, '20 cm back is fully in')
  near(barInput(hands(0.3), n).pitch, 0.5)
  near(barInput(hands(0.5), n).pitch, -0.5)
})

test('a neutral set close to the body still lets the bar be pulled fully back', () => {
  // hands only 25 cm in front of the eyes when neutral was taken: just 10 cm of room before the chest
  const close = hands(0.25)
  assert.ok(Math.abs(backTravel(close) - 0.1) < 1e-9)
  near(barInput(hands(CHEST), close).pitch, 1, 'full back by the time the hands reach the chest')
  assert.ok(Math.abs(barInput(hands(0.2), close).pitch - 0.5) < 1e-9)
  near(barInput(hands(0.25 + BAR_PITCH_TRAVEL), close).pitch, -1, 'forward travel is unchanged')
})

test('even a neutral right against the chest leaves some pull', () => {
  const tight = hands(0.16)
  assert.ok(backTravel(tight) >= 0.06)
  near(barInput(hands(0.1), tight).pitch, 1)
})

test('bar left rolls right, bar right rolls left', () => {
  const n = DEFAULT_NEUTRAL
  near(barInput(hands(0.4, -0.25), n).roll, 1)
  near(barInput(hands(0.4, 0.25), n).roll, -1)
  near(barInput(hands(0.4, 0), n).roll, 0)
})

test('setting hands-off with the arms stretched out, or tucked in, uses the nearest sensible place', () => {
  const stretched = neutralFrom(hands(0.7))
  near(-stretched.z, 0.5)
  // from there the bar still moves both ways: back to full by 30 cm, and the stretched-out hands read as fully forward
  near(barInput(hands(0.3), stretched).pitch, 1)
  near(barInput(hands(0.7), stretched).pitch, -1)
  near(barInput(hands(0.5), stretched).pitch, 0)

  near(-neutralFrom(hands(0.1)).z, 0.25)
  near(-neutralFrom(hands(0.4)).z, 0.4, 'a sensible position is kept as it is')
})

test('palm down takes hold, thumb up lets go, and in between nothing changes', () => {
  assert.equal(holdingBar(0.1, false), true, 'palm down grabs')
  assert.equal(holdingBar(0.95, true), false, 'thumb up lets go')
  assert.equal(holdingBar(0.6, true), true, 'half turned: still holding')
  assert.equal(holdingBar(0.6, false), false, 'half turned: still off')
  assert.equal(holdingBar(-0.3, false), true, 'turned past flat still holds')
})

test('the bar is placed by whichever hands hold it', () => {
  const left = { x: -0.25, y: -0.35, z: -0.4 }
  const right = { x: 0.25, y: -0.35, z: -0.4 }
  const offsets = [{ x: -0.25, y: 0, z: 0 }, { x: 0.25, y: 0, z: 0 }]
  assert.equal(barCentre([null, null], offsets), null, 'no hands, no hold')
  const both = barCentre([left, right], offsets)!
  near(both.x, 0)
  near(both.z, -0.4)
  // one hand lets go: the middle of the bar stays where it was
  const one = barCentre([left, null], offsets)!
  near(one.x, 0)
  near(one.z, -0.4)
  // and moving that one hand moves the bar
  const pushed = barCentre([{ x: -0.15, y: -0.35, z: -0.5 }, null], offsets)!
  near(pushed.x, 0.1)
  near(pushed.z, -0.5)
})

test('taking hold does not move the bar, and it then moves with the hands', () => {
  const n = DEFAULT_NEUTRAL
  // hands take hold 5 cm below and 3 cm to the right of the bar, which is at neutral
  const grab = { x: 0.03, y: -0.4, z: -0.42 }
  const still = heldBarPlace(n, grab, grab, n)
  near(still.x, n.x)
  near(still.z, n.z)
  near(barInput(still, n).pitch, 0, 'no input from taking hold')
  // push 10 cm forward and 5 cm left
  const moved = heldBarPlace(n, grab, { x: grab.x - 0.05, y: grab.y, z: grab.z - 0.1 }, n)
  near(barInput(moved, n).pitch, -0.5)
  near(barInput(moved, n).roll, 0.2)
})

test('let go, the bar is drawn back at neutral, wherever it was held', () => {
  const n = DEFAULT_NEUTRAL
  const home = barPlace({ pitch: 0, roll: 0 }, n)
  near(home.x, n.x)
  near(home.y, n.y)
  near(home.z, n.z)
  // and on the way back it sits where the input says, so the two always agree
  for (const input of [{ pitch: 0.6, roll: -0.3 }, { pitch: -1, roll: 1 }, { pitch: 1, roll: 0 }]) {
    const back = barInput(barPlace(input, n), n)
    near(back.pitch, input.pitch)
    near(back.roll, input.roll)
  }
})

test('hands that take hold close to the body can still pull the bar fully back', () => {
  const n = DEFAULT_NEUTRAL
  // took hold only 25 cm in front of the eyes: 10 cm of room before the chest, but the bar needs 20
  const grab = hands(0.25)
  near(barInput(heldBarPlace(n, grab, hands(CHEST), n), n).pitch, 1, 'fully back at the chest')
  near(barInput(heldBarPlace(n, grab, hands(0.2), n), n).pitch, 0.5)
  near(barInput(heldBarPlace(n, grab, hands(0.35), n), n).pitch, -0.5, 'pushing forward is not geared')
  // with plenty of room, the bar moves exactly as the hands do
  near(heldBarPlace(n, hands(0.45), hands(0.35), n).z, n.z + 0.1)
})

test('the held bar stops at the front strut and at the chest, however far the hands go', () => {
  const n = DEFAULT_NEUTRAL
  const grab = hands(0.4)
  // hands pushed 45 cm forward: the bar stops at full travel, which is where the front strut is
  const out = heldBarPlace(n, grab, hands(0.85), n)
  near(out.z, n.z - BAR_PITCH_TRAVEL)
  near(barInput(out, n).pitch, -1)
  // along its usual swing (rising 10 cm as it goes 20 cm forward) full travel is just short of the strut
  assert.ok(n.z - BAR_PITCH_TRAVEL > strutStop(n.y + 0.096) - 0.001 && n.z - BAR_PITCH_TRAVEL < strutStop(n.y + 0.096) + 0.01)
  // held 25 cm higher, where the strut leans nearer, it stops sooner, and never passes the strut
  const high = heldBarPlace(n, grab, { x: 0, y: n.y + 0.25, z: -0.85 }, n)
  assert.ok(high.z > n.z - BAR_PITCH_TRAVEL + 0.03 && high.z >= strutStop(high.y) - 1e-9)
  // hands pulled back past the chest: the bar stops at the chest
  const back = heldBarPlace(n, grab, hands(0.02), n)
  near(back.z, n.z + backTravel(n))
  near(barInput(back, n).pitch, 1)
})
