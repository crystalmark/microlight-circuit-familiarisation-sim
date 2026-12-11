// Checks on the rule that says whether Google's 3D ground has the trees and buildings of a
// square in it already, so the sim's own are to be hidden there.
// Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beside, between, carriedBy, carriedOver, farShare, findMast, doubtOf, fineRoundAbout, judge, middleLift, modelledRoundAbout, nearFirst, nearLift, ROUND_ABOUT_M, sameTiles, standAgain, standAt, standsOn, type Reading, type Sounded } from '../src/googleMatch.ts'

/** A 6 m house, with how far Google's surface stands proud at it, seen through a fine tile or a coarse one. */
const near = (proud: number): Reading => ({ proud, height: 6, across: 120 })
const far = (proud: number): Reading => ({ proud, height: 6, across: 900 })

test('near to, a flat photo keeps the sim’s buildings and a modelled town hides them', () => {
  const photo = [0.3, -0.2, 0.5, 0.1, 0.8, -0.4, 0.2, 0.6, 0.0, 0.4].map((p) => near(p))
  assert.equal(judge(photo, false).hide, false)
  const town = [5.5, 6.2, 0.4, 7.1, 4.8, 9.0, 0.2, 6.6, 5.1, 3.9].map((p) => near(p))
  assert.equal(judge(town, false).hide, true)
})

test('a hillside where Google’s ground is metres off the survey is not taken for houses', () => {
  // every house well above the sim's ground, by differing amounts, but nothing standing proud of Google's own
  const moor = [0.3, 0.1, 0.4, 0.2, 0.3, 0.0, 0.5, 0.2].map((p) => near(p))
  assert.equal(judge(moor, false).hide, false)
})

test('far off, on coarse tiles, how much is enough goes by what has been settled near to', () => {
  // three in ten standing proud, as a town reads from a mile away
  const blurred = [5, 0.5, 0.8, 6, 1.0, 0.2, 4.5, 0.9, 0.1, 1.2].map((p) => far(p))
  assert.equal(farShare(0, 0), 0.2, 'nothing known yet')
  assert.equal(judge(blurred, false, 10, farShare(0, 0)).hide, true)
  assert.equal(farShare(40, 60), 0.12, 'the place is known to be modelled')
  assert.equal(judge(blurred, false, 10, farShare(40, 60)).hide, true)
  assert.equal(farShare(1, 60), 0.4, 'the place is known to be a photo')
  assert.equal(judge(blurred, false, 10, farShare(1, 60)).hide, false)
  // one in ten, as open country reads from a mile away: hidden only where the place is known to be modelled... and not even then
  const country = [5, 0.5, 0.8, 0.3, 1.0, 0.2, 0.4, 0.9, 0.1, 1.2].map((p) => far(p))
  assert.equal(judge(country, false, 10, farShare(0, 0)).hide, false)
  assert.equal(judge(country, false, 10, farShare(40, 60)).hide, false)
})

test('fine readings overrule coarse ones once there are enough of them', () => {
  const coarseSaysTown = [5, 6, 4, 7, 5, 6].map((p) => far(p))
  const fineSaysPhoto = [0.2, 0.1, 0.4, 0.3, 0.0].map((p) => near(p))
  assert.equal(judge(coarseSaysTown, false, 11).hide, true)
  assert.equal(judge([...coarseSaysTown, ...fineSaysPhoto], true, 11).hide, false)
})

test('nothing is decided on too little, unless that is all there is', () => {
  const two = [near(6), near(7)]
  assert.equal(judge(two, false, 20).hide, false, 'two looks at a square of many')
  assert.equal(judge(two, true, 20).hide, true, 'and it stays as it was')
  assert.equal(judge(two, false, 2).hide, true, 'a square of only two buildings is judged by both')
  assert.equal(judge([], false, 0).hide, false)
})

test('a square of only two or three, such as an airfield’s hangars, goes by the place it is in', () => {
  // one of the three reads as standing proud: beside a runway, where Google's ground is pressed flat, that happens
  const hangars = [near(3.1), near(0.1), near(0.0)]
  assert.equal(judge(hangars, false, 3).hide, true, 'judged by themselves, one odd reading hides all three')
  assert.equal(modelledRoundAbout(0, 60), false, 'open country: a photo')
  assert.equal(judge(hangars, false, 3, 0.2, modelledRoundAbout(0, 60)).hide, false, 'in open country they stay')
  assert.equal(judge(hangars, true, 3, 0.2, modelledRoundAbout(0, 60)).hide, false, 'and come back if they had gone')
  assert.equal(modelledRoundAbout(40, 60), true, 'a modelled town')
  assert.equal(judge([near(0.2), near(0.1), near(0.0)], false, 3, 0.2, modelledRoundAbout(40, 60)).hide, true, 'in a modelled town they go, whatever they read')
  assert.equal(modelledRoundAbout(2, 10), null, 'too little known')
  assert.equal(judge(hangars, false, 3, 0.2, modelledRoundAbout(2, 10)).hide, false, 'until the place is known they stay as they are')
  assert.equal(judge(hangars, true, 3, 0.2, modelledRoundAbout(2, 10)).hide, true)
})

test('once hidden, a square does not flicker back at the margin', () => {
  const margin = [5, 0.2, 0.3, 0.1, 6, 0.4, 0.2, 0.3, 0.1, 0.5].map((p) => near(p)) // two in ten
  assert.equal(judge(margin, false, 10).hide, false)
  assert.equal(judge(margin, true, 10).hide, true)
})

test('on coarse tiles one odd reading does not hide a square: it takes two', () => {
  // one farm in five reads as standing proud through a coarse tile: that was enough, and hid farms Google has only a photo of
  assert.equal(judge([far(3.4), far(0.2), far(0.1), far(0.3), far(0.0)], false, 5).hide, false)
  assert.equal(judge([far(3.4), far(3.9), far(0.1), far(0.3), far(0.0)], false, 5).hide, true, 'two in five is a sign')
  // a lone farm has only itself to go by
  assert.equal(judge([far(3.4)], false, 1).hide, true)
})

test('the squares an airfield stands in are judged on fine tiles or not at all', () => {
  const coarse = [far(3.4), far(3.9), far(4.1), far(0.3), far(0.0)]
  assert.equal(judge(coarse, false, 5).hide, true, 'anywhere else, that hides them')
  assert.equal(judge(coarse, false, 5, 0.2, undefined, true).hide, false, 'the hangars stay until fine tiles say otherwise')
  assert.equal(judge([...coarse, near(0.1), near(0.2), near(0.0), near(0.1), near(0.3)], false, 10, 0.2, undefined, true).hide, false, 'fine tiles: a photo')
  assert.equal(judge([near(3.1), near(4.2), near(0.0), near(5.1), near(0.3)], false, 5, 0.2, undefined, true).hide, true, 'fine tiles: Google has the hangars itself')
})

test('a look is thrown away when its soundings came from tiles of different widths', () => {
  assert.equal(sameTiles(185, 185.2), true)
  assert.equal(sameTiles(185, 370), false, 'a finer tile beside a coarser one lies at another height')
  assert.equal(sameTiles(11903, 185), false)
})

test('a building stands on Google’s ground as it is drawn now, within limits', () => {
  assert.equal(standAt(-2.4), -2.4)
  assert.equal(standAt(-14.9), -14.9, 'a coarse tile 15 m under the fine one it stands in for: the building goes down with it')
  assert.equal(standAt(60), 25, 'but a wild reading does not send it into the sky')
  assert.equal(standAt(-60), -25)
})

test('the trees of a square move as one, by the middle of what was sounded', () => {
  assert.equal(middleLift([]), 0)
  assert.equal(middleLift([1.2]), 1.2)
  assert.equal(middleLift([-2, 0.4, 0.6, 0.5, 9]), 0.5, 'one tree on a lump and one in a hole do not move the rest')
  assert.equal(middleLift([1, 2]), 1.5)
})

test('squares close by take their turn sooner', () => {
  assert.equal(nearFirst(100), 6)
  assert.equal(nearFirst(400), 6)
  assert.equal(nearFirst(1200), 2)
  assert.equal(nearFirst(5000), 1)
})

test('the look to each side is wider on coarse tiles, within limits', () => {
  assert.equal(beside(100), 12)
  assert.equal(beside(500), 30)
  assert.equal(beside(2000), 40)
})

test('what the place is goes by the squares round about, not by the far side of the pack', () => {
  // a town 6 km to the east, which Google has modelled: every house stands proud on fine tiles
  const house: Reading = { proud: 6, height: 6, across: 100 }
  const flat: Reading = { proud: 0.2, height: 6, across: 100 }
  const town = Array.from({ length: 12 }, (_, i) => ({ centre: [6000 + (i % 4) * 512, Math.floor(i / 4) * 512] as [number, number], seen: Array.from({ length: 8 }, () => house) }))
  // open country round the airfield, a flat photo: the few farms there lie flat
  const farms = Array.from({ length: 6 }, (_, i) => ({ centre: [(i % 3) * 512 - 512, Math.floor(i / 3) * 512] as [number, number], seen: Array.from({ length: 4 }, () => flat) }))
  const hangars: [number, number] = [0, 0]
  const all = fineRoundAbout([...town, ...farms], hangars, Infinity)
  assert.equal(modelledRoundAbout(all.proud, all.fine), true, 'taking the whole pack, the town says "modelled" for the airfield too')
  const near = fineRoundAbout([...town, ...farms], hangars)
  assert.deepEqual(near, { fine: 24, proud: 0 })
  assert.equal(modelledRoundAbout(near.proud, near.fine), false, 'round about, it is plainly a photo')
  // so three hangars, one of them with an odd reading beside the pressed runway, stay
  assert.equal(judge([house, flat, flat], false, 3, farShare(near.proud, near.fine), modelledRoundAbout(near.proud, near.fine)).hide, false)
  // and in the town itself it is plainly modelled
  const there = fineRoundAbout([...town, ...farms], [6500, 500])
  assert.equal(modelledRoundAbout(there.proud, there.fine), true)
  // coarse readings never count, and with too few fine ones near by nothing is known yet
  const coarse = fineRoundAbout([{ centre: [0, 0], seen: [{ ...house, across: 900 }, undefined] }], hangars)
  assert.deepEqual(coarse, { fine: 0, proud: 0 })
  assert.equal(modelledRoundAbout(0, 0), null)
  assert.ok(ROUND_ABOUT_M > 1000 && ROUND_ABOUT_M < 3000)
})

test('a wind turbine in Google’s own ground is found, and a hillside or a barn is not taken for one', () => {
  const side = 17
  const grid = (f: (east: number, north: number) => number | null) => Array.from({ length: side * side }, (_, i) => f(((i % side) - 8) * 2, (Math.floor(i / side) - 8) * 2))
  // level ground at 300 m with a 40 m column 3 m across standing 9 m east and 5 m south of where the map has the turbine
  const mast = findMast(grid((e, n) => (Math.hypot(e - 9, n + 5) < 1.6 ? 340 : 300)), side, 2, 38)
  assert.ok(mast)
  assert.ok(Math.abs(mast.east - 9) < 1.1 && Math.abs(mast.north + 5) < 1.1, `found at ${mast.east.toFixed(1)}, ${mast.north.toFixed(1)}`)
  assert.equal(mast.ground, 300)
  assert.equal(mast.tall, 40)
  assert.equal(findMast(grid(() => 300), side, 2, 38), null, 'a flat photo: none')
  assert.equal(findMast(grid((e) => 300 + e * 2.5), side, 2, 38), null, 'a steep hillside: none')
  assert.equal(findMast(grid((e, n) => (Math.abs(e) < 9 && Math.abs(n) < 12 ? 322 : 300)), side, 2, 38), null, 'a big shed: none')
  assert.equal(findMast(grid((e) => (e > 4 ? null : 300)), side, 2, 38), null, 'ground not all loaded: not yet')
})

test('a change found at one thing is carried over to its neighbours, within the same limit', () => {
  assert.equal(carriedOver(21, 0.4), 0.4, 'a fence post left 21 m up by a coarse tile, and the post beside it just sounded at 0.4 m')
  assert.equal(carriedOver(0.4, 21), 21, 'and the other way, when the coarse tile comes back')
  assert.equal(carriedOver(1.2, 0.6), 1.2, 'the half metre between one post and the next is not passed on')
})

test('in view a thing stands on the ground as drawn; out of view only on finer ground than it has', () => {
  const fine: Sounded = { height: 21, across: 740, shown: true, settled: false, piece: 7 }
  // behind you, what a sounding meets is a stand-in kilometres wide and metres out
  const standIn: Sounded = { height: 4.6, across: 5924, shown: false, settled: false, piece: 3 }
  assert.equal(standsOn(fine, 20.5, 740), true)
  assert.equal(standsOn({ ...fine, across: 370 }, 20.5, 740), true, 'in view and finer: at once')
  // coming round to ground seen before, a coarse piece is drawn for a few frames until the fine one is back
  assert.equal(standsOn({ ...fine, across: 2900 }, 20.5, 740), false, 'in view and coarser: not until it has settled')
  assert.equal(standsOn({ ...fine, across: 2900, settled: true }, 20.5, 740), true, 'in view, coarser, and there to stay')
  assert.equal(standsOn(standIn, 20.5, 740), false, 'out of view and coarser: left as it was')
  assert.equal(standsOn(standIn, 20.5), true, 'never yet stood: better than nothing')
  // to the side of the view a coarse piece and its finer quarters take turns as the head moves
  const quarter: Sounded = { height: 19.8, across: 370, shown: false, settled: false, piece: 9 }
  assert.equal(standsOn(quarter, 20.5, 740), true, 'out of view but finer')
  assert.equal(standsOn({ ...quarter, across: 740, piece: 4 }, 20.5, 370), false, 'and not back onto the coarse one')
  assert.equal(standsOn({ ...quarter, across: 372, piece: 10 }, 20.5, 370), false, 'nor onto one as fine: only finer')
  assert.equal(standsOn(null, 20.5), false, 'nothing loaded there')
  assert.equal(standsOn({ ...fine, height: 120 }, 20.5), false, 'a tile not loaded properly yet')
})

test('a thing is sounded again for another piece in view, or a finer one out of view', () => {
  assert.equal(standAgain(7, 7), false, 'the same piece, only out of view for a moment')
  assert.equal(standAgain(7, 8), true, 'another tile has taken its place')
  assert.equal(standAgain(undefined, 7), true, 'never yet stood')
  assert.equal(standAgain(7, 8, false, 740, 370), false, 'a coarser piece out of view')
  assert.equal(standAgain(7, 8, false, 185, 370), true, 'a finer piece out of view')
  assert.equal(standAgain(undefined, 8, false, 5924), true, 'never yet stood, out of view')
  assert.equal(standAgain(7, 7, false, 185, 370), false)
  assert.equal(standAgain(7, 8, true, 740, 370, false), false, 'a coarser piece in view, not settled')
  assert.equal(standAgain(7, 8, true, 740, 370, true), true, 'and once it has')
  assert.equal(standAgain(7, 8, true, 370, 370, false), true, 'one as fine, in view')
})

test('a neighbour that has stood before is moved with the one sounded only for a big step', () => {
  // a whole tile far off the one it replaces: everything on it is off by as much
  assert.equal(carriedBy(2, 15), 17)
  assert.equal(carriedBy(2, -21), -19)
  // among trees one building goes down 4.9 m for a finer tile and the next one up: each waits for its own sounding
  assert.equal(carriedBy(15.2, 4.9), 15.2)
  assert.equal(carriedBy(15.2, -4.9), 15.2)
  // never past the limit
  assert.equal(carriedBy(20, 12), 25)
})

test('a tree stands on the ground as it runs between the four soundings round it', () => {
  // level ground is level; a slope is followed; a corner is the sounding itself
  assert.equal(between(10, 10, 10, 10, 0.3, 0.8), 10)
  assert.equal(between(0, 8, 0, 8, 0.25, 0.9), 2)
  assert.equal(between(0, 0, 8, 8, 0.1, 0.5), 4)
  assert.equal(between(1, 2, 3, 4, 1, 1), 4)
  assert.equal(between(1, 2, 3, 4, 0, 0), 1)
  // woodland on one side and a clearing on the other: half-way between in the middle
  assert.equal(between(12, 0, 12, 0, 0.5, 0.5), 6)
})

test('until all four are sounded the trees go by those that are, or by the middle of the square', () => {
  assert.equal(nearLift([null, null, null, null], 7), 7)
  assert.equal(nearLift([2, null, null, 4], 7), 3)
  assert.equal(nearLift([0, 0, 0, null], 7), 0)
})

test('a tree is sunk a little where the soundings round it disagree, and not where they agree', () => {
  assert.equal(doubtOf([3, 3, 3, 3]), 0)
  assert.ok(Math.abs(doubtOf([0, 12, 1, 11]) - 1.2) < 1e-9)
  assert.ok(Math.abs(doubtOf([-4, 6, 0, 0]) - 1) < 1e-9)
})
