import { existsSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { DEFAULTS, SPEC, clamp, complete, isDefault, reset } from "./game-settings"

const shared = new URL("../../docs/game-settings.json", import.meta.url)

// The Docker build sees only the frontend, so it has a copy; outside it, the copy must be the same file.
it.skipIf(!existsSync(shared))("is the same as docs/game-settings.json", () => {
  expect(SPEC).toEqual(JSON.parse(readFileSync(shared, "utf8")))
})

it("has the defaults of the file", () => {
  expect(DEFAULTS.imposter).toEqual({ imposters: 1, hints: true, timer: null, points: { hit: 1, first: 1, allCaught: 1, civilOut: 2, hidden: 2, word: 2 } })
  expect(DEFAULTS.guess).toEqual({ seconds: 60, forbidden: false, points: { hit: 1, forbidden: -1, skip: 0 } })
  expect(DEFAULTS.trio).toEqual({ seconds: 90, betting: true, coins: { start: 9, words: [1, 2, 3], bonus: 3, maxStake: 10 } })
})

describe("complete", () => {
  it("fills in what is missing and keeps what is given", () => {
    expect(complete("imposter", { timer: 5, points: { word: 0 } })).toEqual({ ...DEFAULTS.imposter, timer: 5, points: { ...DEFAULTS.imposter.points, word: 0 } })
    expect(complete("guess", undefined)).toEqual(DEFAULTS.guess)
    expect(complete("trio", { coins: { words: [0, 5, 10] } }).coins.words).toEqual([0, 5, 10])
  })

  it("brings numbers into range and replaces wrong types by the default", () => {
    const s = complete("guess", { seconds: 1000, forbidden: "yes", points: { hit: 9, forbidden: 3, skip: "x" } })
    expect(s).toEqual({ seconds: 180, forbidden: false, points: { hit: 5, forbidden: 0, skip: 0 } })
    expect(complete("trio", { seconds: 100, coins: { words: [1, 2], start: -4 } }).coins).toMatchObject({ words: [1, 2, 3], start: 0 })
    expect(complete("trio", { seconds: 100 }).seconds).toBe(105)
    expect(complete("imposter", { timer: 0 }).timer).toBe(1)
    expect(complete("imposter", { timer: "5" }).timer).toBeNull()
  })

  it("does not keep keys the file does not have", () => {
    expect(complete("guess", { extra: 1 })).not.toHaveProperty("extra")
  })
})

it("clamps to the range and the step", () => {
  const seconds = SPEC.guess.seconds
  expect([clamp(seconds, 10), clamp(seconds, 62), clamp(seconds, 68), clamp(seconds, 999), clamp(seconds, NaN)]).toEqual([30, 60, 75, 180, 30])
  expect(clamp(SPEC.guess.points.forbidden, -9)).toBe(-5)
})

it("tells the defaults from changed settings, as a whole or in part", () => {
  expect(isDefault("trio", reset("trio"))).toBe(true)
  const changed = { ...reset("imposter"), points: { ...DEFAULTS.imposter.points, hit: 3 } }
  expect(isDefault("imposter", changed)).toBe(false)
  expect(isDefault("imposter", changed.points, ["points"])).toBe(false)
  expect(isDefault("imposter", 1, ["points", "first"])).toBe(true)
  expect(isDefault("guess", DEFAULTS.guess.points, ["points"])).toBe(true)
})

it("gives a new object each time", () => {
  const a = reset("trio")
  a.coins.words[0] = 9
  expect(reset("trio").coins.words[0]).toBe(1)
  expect(DEFAULTS.trio.coins.words[0]).toBe(1)
})
