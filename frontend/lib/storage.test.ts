import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { initialGame, reducer } from "./game"
import { loadGame, saveGame } from "./storage"

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

const save = (word: object) => {
  const round = { word, imposters: [1], out: [], turn: 2 }
  stored.set("imposter-v3", JSON.stringify({ savedAt: Date.now(), game: { ...initialGame, screen: "pass", round } }))
}

it("continues a round saved with a single hint", () => {
  save({ id: 1, category: 1, text: "Pizza", hint: "okruglo", round_id: "r1" })
  const game = loadGame()
  expect(game?.screen).toBe("pass")
  expect(game?.round?.turn).toBe(2)
  expect(game?.round?.word).toEqual({ id: 1, category: 1, text: "Pizza", hints: ["okruglo"], round_id: "r1" })
})

it("leaves a round with hints as it is", () => {
  const word = { id: 1, category: 1, text: "Pizza", hints: ["a", "b"], round_id: "r1" }
  save(word)
  expect(loadGame()?.round?.word).toEqual(word)
})

const old = (screen: string, round: object) => {
  const word = { id: 1, category: 1, text: "Pizza", hints: ["a"] }
  const rest = { word, imposters: [1], turn: 3, elapsed: 5, runningSince: null, winner: null, gained: [], ...round }
  const { key: _, ...game } = initialGame
  stored.set("imposter-v3", JSON.stringify({ savedAt: Date.now(), game: { ...game, screen, round: rest } }))
  return loadGame()!
}

it("continues an old vote from the discussion, with the players already out", () => {
  const game = old("vote", { out: [2], pick: 0 })
  expect(game.screen).toBe("discuss")
  expect(game.key).toBeNull()
  expect(game.round).toMatchObject({ ballots: [{ votes: [], out: 2 }], votes: [], guessed: null })
  expect(game.round).not.toHaveProperty("out")
  expect(game.round).not.toHaveProperty("pick")
  expect(reducer(game, { type: "vote", now: 0 }).screen).toBe("vote")
})

it("keeps an old finished round finished", () => {
  const game = old("board", { out: [1], pick: 1, winner: "civilians", gained: [1, 0, 1, 1] })
  expect(game.screen).toBe("board")
  expect(game.round?.gained).toEqual([1, 0, 1, 1])
})

it("continues a vote after a reload with the same voter and the earlier votes", () => {
  const word = { id: 1, category: 1, text: "Pizza", hints: ["a"], round_id: "r1" }
  let game = reducer(initialGame, { type: "startRound", word, imposters: [2], newGame: true, gameKey: "k" })
  game = reducer(game, { type: "vote", now: 0 })
  game = reducer(game, { type: "castVote", voter: 0, target: 2 })
  saveGame(game)
  expect(loadGame()).toEqual(game)
})

it("continues a vote saved with a second suspect", () => {
  const word = { id: 1, category: 1, text: "Pizza", hints: ["a"], round_id: "r1" }
  let game = reducer(initialGame, { type: "startRound", word, imposters: [2], newGame: true, gameKey: "k" })
  game = reducer(game, { type: "vote", now: 0 })
  const earlier = { voter: 0, target: 2, suspect: 3 }
  saveGame({ ...game, round: { ...game.round!, votes: [earlier] } })
  const next = reducer(loadGame()!, { type: "castVote", voter: 1, target: 2 })
  expect(next.round?.votes).toEqual([earlier, { voter: 1, target: 2 }])
})

it("plays a game saved before the points were a setting with the defaults, and keeps changed ones", () => {
  const { points: _, ...before } = initialGame
  stored.set("imposter-v3", JSON.stringify({ savedAt: Date.now(), game: before }))
  expect(loadGame()?.points).toEqual(initialGame.points)
  saveGame(reducer(initialGame, { type: "setPoints", reason: "word", points: 4 }))
  expect(loadGame()?.points.word).toBe(4)
  stored.set("imposter-v3", JSON.stringify({ savedAt: 0, game: { ...before, points: { hit: 99, word: "x" } } }))
  expect(loadGame()?.points).toEqual({ ...initialGame.points, hit: 5 })
})
