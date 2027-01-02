import { expect, it } from "vitest"
import { GAMES, GUESS_NAME, IMPOSTER_NAME, TRIO_NAME } from "./games"

it("lists each game once, each with a name, a tagline and a way to play", () => {
  expect(GAMES.map((g) => g.name)).toEqual([IMPOSTER_NAME, GUESS_NAME, TRIO_NAME])
  expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length)
  for (const game of GAMES) {
    expect(game.tagline && game.players).toBeTruthy()
    expect(game.ways.length).toBeGreaterThan(0)
  }
  // A way to play belongs to one game only.
  const ways = GAMES.flatMap((g) => g.ways.map((w) => w.opens))
  expect(new Set(ways).size).toBe(ways.length)
})
