import type { Category } from "./api"
import { describe, expect, it } from "vitest"
import { type Action, type Game, duplicateName, elapsedMs, imposterSettings, initialGame, maxImposters, imposterHint, isScored, newGameKey, nextVoter, pickImposters, reducer, remainingMs, selectedCategories, shownHints } from "./game"

const word = { id: 1, category: 1, text: "Pizza", hints: ["okruglo"], round_id: "r1" }
const play = (game: Game, ...actions: Action[]) => actions.reduce(reducer, game)
/** A whole ballot in which everybody votes for `target`, and `target` for the first other player. */
const kick = (target: number) => (game: Game): Game => {
  let g = reducer(game, { type: "vote", now: 0 })
  const seats = g.players.map((_, i) => i).filter((i) => !g.round!.ballots.some((b) => b.out === i))
  for (const voter of seats) {
    const to = voter === target ? seats.find((s) => s !== voter)! : target
    g = reducer(g, { type: "castVote", voter, target: to })
  }
  return g
}
const vote = (voter: number, target: number): Action => ({ type: "castVote", voter, target })
const guess = (guessed: boolean): Action => ({ type: "guess", guessed })
const withPlayers = (n: number) =>
  play(initialGame, ...Array.from({ length: n - 4 }, (): Action => ({ type: "addPlayer" })))
const start = (players: number, imposters: number[]) =>
  play(withPlayers(players), { type: "startRound", word, imposters, newGame: true })
const points = (g: Game) => g.players.map((p) => p.points)

describe("voting", () => {
  const voting = (players: number, imposters: number[]) => play(start(players, imposters), { type: "vote", now: 0 })
  const voter = (g: Game) => nextVoter(g.players.length, g.round!)

  it("goes round everyone still in, in seat order", () => {
    let g = voting(5, [2])
    const asked: (number | null)[] = []
    for (const target of [1, 0, 1, 1, 1]) {
      asked.push(voter(g))
      g = reducer(g, vote(voter(g)!, target))
    }
    expect(asked).toEqual([0, 1, 2, 3, 4])
    expect(g.screen).toBe("result")
    expect(g.round?.ballots).toHaveLength(1)
    expect(g.round?.ballots[0].out).toBe(1)
    g = play(g, { type: "vote", now: 0 }, vote(0, 2))
    expect(voter(g)).toBe(2)
  })

  it("ignores votes out of turn, for oneself or for a player who is out", () => {
    const g = voting(5, [2])
    for (const bad of [vote(1, 0), vote(0, 0), vote(0, 9)]) expect(reducer(g, bad)).toBe(g)
    const later = play(kick(1)(g), { type: "vote", now: 0 })
    expect(reducer(later, vote(0, 1))).toBe(later)
  })

  it("takes one vote each, also in the first ballot with two impostors", () => {
    const g = play(voting(6, [0, 1]), vote(0, 1))
    expect(g.round?.votes).toEqual([{ voter: 0, target: 1 }])
  })

  it("lets the group settle a tie among the tied only", () => {
    let g = play(voting(4, [3]), vote(0, 1), vote(1, 0), vote(2, 1), vote(3, 0))
    expect(g.screen).toBe("vote")
    expect(voter(g)).toBeNull()
    expect(reducer(g, { type: "eject", seat: 2 })).toBe(g)
    g = reducer(g, { type: "eject", seat: 0 })
    expect(g.screen).toBe("result")
    expect(g.round?.ballots[0]).toMatchObject({ out: 0, votes: { length: 4 } })
  })

  it("starts over after going back to the discussion", () => {
    const g = play(voting(4, [3]), vote(0, 1), { type: "discuss", now: 0 })
    expect(g.round?.votes).toEqual([])
  })
})

describe("end of a round", () => {
  it("waits for the single impostor's guess before giving points", () => {
    let g = kick(2)(start(4, [2]))
    expect(g.round?.winner).toBe("civilians")
    expect(points(g)).toEqual([0, 0, 0, 0])
    expect(g.rounds).toBe(0)
    g = reducer(g, guess(true))
    expect(g.screen).toBe("board")
    expect(g.round?.guessed).toBe(true)
    expect(points(g)).toEqual([3, 3, 2, 3])
    expect(g.rounds).toBe(1)
    expect(reducer(g, guess(false))).toBe(g)
  })

  it("scores at once when the impostors win", () => {
    const g = kick(2)(kick(1)(start(4, [0])))
    expect(g.round?.winner).toBe("imposters")
    expect(g.round?.guessed).toBeNull()
    // Seats 1 and 2 also voted once for the impostor, the second only in the later ballot.
    expect(points(g)).toEqual([6, 2, 1, 0])
    expect(reducer(g, { type: "vote", now: 0 })).toBe(g)
  })

  it("keeps points into the next round and clears them in a new game", () => {
    const g = play(kick(2)(start(4, [2])), guess(false))
    const next = (newGame: boolean, gameKey?: string): Action => ({ type: "startRound", word, imposters: [0], newGame, gameKey })
    expect(points(reducer(g, next(false)))).toEqual(points(g))
    expect(points(reducer(g, next(true)))).toEqual([0, 0, 0, 0])
    expect(reducer({ ...g, key: "a" }, next(false)).key).toBe("a")
    expect(reducer({ ...g, key: "a" }, next(true, "b")).key).toBe("b")
    expect(reducer(g, { type: "reset" }).key).toBeNull()
  })
})

describe("skipping a round", () => {
  const skip: Action = { type: "skip", now: 5000 }

  it("shows the board without points, from the discussion or between ballots", () => {
    const discussing = play(start(5, [2]), { type: "discuss", now: 1000 })
    for (const g of [discussing, kick(1)(discussing)]) {
      const skipped = reducer(g, skip)
      expect(skipped.screen).toBe("board")
      expect(skipped.rounds).toBe(0)
      expect(points(skipped)).toEqual([0, 0, 0, 0, 0])
      expect(skipped.round).toMatchObject({ skipped: true, winner: null, gained: [], runningSince: null })
      // Unscored, so it is not sent to the server.
      expect(isScored(skipped.round!)).toBe(false)
      expect(reducer(skipped, skip)).toBe(skipped)
    }
  })

  it("is not possible while voting or once the round is decided", () => {
    const voting = play(start(4, [2]), { type: "vote", now: 0 })
    expect(reducer(voting, skip)).toBe(voting)
    const caught = kick(2)(start(4, [2]))
    expect(reducer(caught, skip)).toBe(caught)
  })

  it("keeps earlier points, and the next round is not skipped", () => {
    const next: Action = { type: "startRound", word, imposters: [0], newGame: false }
    const scored = play(kick(2)(start(4, [2])), guess(false))
    const skipped = play(scored, next, { type: "discuss", now: 0 }, skip)
    expect(points(skipped)).toEqual(points(scored))
    expect(skipped.rounds).toBe(1)
    expect(reducer(skipped, next).round?.skipped).toBeUndefined()
  })
})

it("makes a UUID without crypto.randomUUID", () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  expect(newGameKey()).toMatch(uuid)
  const real = crypto.randomUUID
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true })
  try {
    expect(newGameKey()).toMatch(uuid)
  } finally {
    Object.defineProperty(crypto, "randomUUID", { value: real, configurable: true })
  }
})

describe("hints", () => {
  const round = (players: number, imposters: number[], hints: string[]) =>
    play(withPlayers(players), { type: "startRound", word: { ...word, hints }, imposters, newGame: true })
  const given = (g: Game) => g.round!.imposters.map((seat) => imposterHint(g.round!, seat))

  it("gives every imposter a different one, in the order the server sent", () => {
    const g = round(7, [1, 4, 6], ["a", "b", "c", "d"])
    expect(given(g)).toEqual(["a", "b", "c"])
    expect(imposterHint(g.round!, 0)).toBeUndefined()
    expect(shownHints(g, g.round!)).toEqual(["a", "b", "c"])
  })

  it("reuses them when there are too few", () => {
    const g = round(7, [1, 4, 6], ["a", "b"])
    expect(given(g)).toEqual(["a", "b", "a"])
    expect(shownHints(g, g.round!)).toEqual(["a", "b"])
  })

  it("shows none for a game without hints", () => {
    const g = round(4, [2], ["a"])
    expect(shownHints({ ...g, hint: false }, g.round!)).toEqual([])
  })
})

it("picks distinct imposters, never more than allowed", () => {
  for (let n = 3; n <= 12; n++) {
    const picked = pickImposters(n, 99)
    expect(new Set(picked).size).toBe(maxImposters(n))
    expect(picked.every((i) => i >= 0 && i < n)).toBe(true)
  }
})

it("lowers the imposter count when players leave", () => {
  const g = play(withPlayers(5), { type: "setImposters", count: 2 }, { type: "removePlayer", index: 0 })
  expect(g.imposters).toBe(1)
})

it("stops the clock while paused and voting", () => {
  let g = start(3 + 1, [0])
  for (let i = 0; i < 4; i++) g = reducer(g, { type: "nextTurn", now: 1000 })
  expect(g.screen).toBe("discuss")
  g = reducer(g, { type: "pauseClock", now: 4000 })
  expect(elapsedMs(g.round!, 9000)).toBe(3000)
  g = play(g, { type: "discuss", now: 10_000 }, { type: "vote", now: 12_000 })
  expect(elapsedMs(g.round!, 99_000)).toBe(5000)
})

it("finds duplicate names, defaults included", () => {
  const g = play(initialGame, { type: "rename", index: 0, name: " igrač 2 " })
  expect(duplicateName(g.players)).toBe("Igrač 2")
  expect(duplicateName(initialGame.players)).toBeNull()
})

describe("category selection", () => {
  const category = (id: number, access: Category["access"] = "open"): Category => ({
    id,
    name: `Kategorija ${id}`,
    icon: "shapes",
    required_role: "basic",
    access,
    words_left: null,
  })
  const available = [category(5, "locked"), category(3), category(8), category(2)]
  const toggle = (id: number): Action => ({ type: "toggleCategory", id, available })
  const selected = (g: Game) => selectedCategories(g.categories, available)

  it("starts with the first two open categories", () => {
    expect(initialGame.categories).toBeNull()
    expect(selected(initialGame)).toEqual([3, 8])
    expect(selectedCategories(null, [])).toEqual([])
  })

  it("toggles from the default selection", () => {
    expect(selected(play(initialGame, toggle(2)))).toEqual([3, 8, 2])
    expect(selected(play(initialGame, toggle(3)))).toEqual([8])
  })

  it("keeps an emptied selection empty", () => {
    const g = play(initialGame, toggle(3), toggle(8))
    expect(g.categories).toEqual([])
    expect(selected(g)).toEqual([])
  })

  it("leaves out ids that disappeared or closed, without forgetting closed ones", () => {
    expect(selectedCategories([99, 5, 8], available)).toEqual([8])
    expect(selectedCategories([5], available)).toEqual([])
    const g = play({ ...initialGame, categories: [5] }, toggle(3))
    expect(g.categories).toEqual([5, 3])
  })
})

describe("word feedback", () => {
  const feedback = { rating: "down", comment: "", sent: false } as const
  const rate: Action = { type: "feedback", roundId: "r1", feedback }

  it("is kept with the round and dropped with the next one", () => {
    const g = play(kick(2)(start(4, [2])), rate)
    expect(g.round?.feedback).toEqual(feedback)
    const next: Action = { type: "startRound", word: { ...word, round_id: "r2" }, imposters: [0], newGame: false }
    expect(play(g, next).round?.feedback).toBeUndefined()
  })

  it("ignores an answer for another round", () => {
    const g = kick(2)(start(4, [2]))
    expect(play(g, { ...rate, roundId: "r0" })).toBe(g)
    expect(play(initialGame, rate)).toBe(initialGame)
  })
})

it("returns to the default when every chosen category was deleted", () => {
  const available = [{ id: 1, name: "Općenito", icon: "shapes", required_role: "basic" as const, access: "open" as const, words_left: null }]
  expect(selectedCategories([7, 8], available)).toEqual([1])
  expect(selectedCategories([], available)).toEqual([])
  const g = reducer({ ...initialGame, categories: [7, 8] }, { type: "toggleCategory", id: 1, available })
  expect(g.categories).toEqual([])
})

describe("time limit", () => {
  const discussing = (...settings: Action[]) =>
    play(start(5, [2]), ...settings, { type: "discuss", now: 0 })

  it("is off until turned on, and keeps the minutes within bounds", () => {
    const g = discussing()
    expect(remainingMs(g, g.round!, 1000)).toBeNull()
    expect(play(g, { type: "setMinutes", minutes: 0 }).minutes).toBe(1)
    expect(play(g, { type: "setMinutes", minutes: 99 }).minutes).toBe(30)
  })

  it("counts down to zero and stands still while paused", () => {
    const g = discussing({ type: "toggleTimed" }, { type: "setMinutes", minutes: 2 })
    expect(remainingMs(g, g.round!, 30_000)).toBe(90_000)
    expect(remainingMs(g, g.round!, 500_000)).toBe(0)
    const paused = play(g, { type: "pauseClock", now: 30_000 })
    expect(remainingMs(paused, paused.round!, 500_000)).toBe(90_000)
  })

  it("gives the full time again after a ballot, but not after a vote called off", () => {
    const g = discussing({ type: "toggleTimed" }, { type: "setMinutes", minutes: 2 })
    const back = play(g, { type: "vote", now: 30_000 }, { type: "discuss", now: 40_000 })
    expect(remainingMs(back, back.round!, 40_000)).toBe(90_000)
    const paused = play(g, { type: "pauseClock", now: 30_000 })
    const next = play(kick(1)(paused), { type: "discuss", now: 60_000 })
    expect(remainingMs(next, next.round!, 60_000)).toBe(120_000)
  })
})

describe("points", () => {
  it("scores the rounds with the game's points, kept within range", () => {
    const set = (reason: "hidden" | "civilOut", points: number): Action => ({ type: "setPoints", reason, points })
    const custom = play(withPlayers(5), set("hidden", 5), set("civilOut", 99))
    expect(custom.points).toMatchObject({ hidden: 5, civilOut: 5 })
    expect(play(custom, set("hidden", -1)).points.hidden).toBe(0)
    // Three civilians out: the impostor wins, paid for two of them.
    const g = play(custom, { type: "startRound", word, imposters: [4], newGame: true }, { type: "discuss", now: 0 })
    const won = kick(2)(kick(1)(kick(0)(g)))
    expect(won.round?.winner).toBe("imposters")
    expect(points(won)).toEqual([0, 0, 0, 0, 5 + 5 + 5])
  })

  it("goes back to the defaults, and is recorded with the other settings", () => {
    const g = play(initialGame, { type: "setPoints", reason: "hit", points: 3 }, { type: "toggleTimed" }, { type: "setMinutes", minutes: 4 })
    expect(imposterSettings(g)).toEqual({ imposters: 1, hints: true, timer: 4, points: { ...initialGame.points, hit: 3 } })
    expect(play(g, { type: "resetPoints" }).points).toEqual(initialGame.points)
    expect(imposterSettings(play(g, { type: "toggleTimed" })).timer).toBeNull()
  })

  it("stays the same for the next game", () => {
    const g = play(initialGame, { type: "setPoints", reason: "word", points: 0 }, { type: "reset" })
    expect(g.points.word).toBe(0)
  })
})
