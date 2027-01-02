import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { type Guess, type GuessAction, forgetGuess, guessReducer, initialGuess, loadGuess, saveGuess } from "./guess"
import { circle, explainer, firstTeam, isCircleDone, nameProblem, nextOutcome, onTurn, remainingMs, turnPoints } from "./teams"

const cards = (from: number, n: number, forbidden = true) =>
  Array.from({ length: n }, (_, i) => ({ id: from + i, text: `w${from + i}`, forbidden: forbidden ? ["a", "b", "c", "d", "e"] : [] }))
const run = (game: Guess, ...actions: GuessAction[]) => actions.reduce(guessReducer, game)
/** A started game, with the forbidden words on unless the patch says otherwise. */
const ready = (patch: Partial<Guess> = {}, seed = 1) => {
  const game = { ...initialGuess, forbidden: true, ...patch }
  return run(game, { type: "addCards", cards: cards(1, 20, game.forbidden), forbidden: game.forbidden }, { type: "startGame", seed })
}
/** The team that gets the points of the first turn. */
const starting = (seed = 1) => firstTeam({ teams: initialGuess.teams, seed })

/** One whole turn with this many guessed words. */
const turnOf = (game: Guess, hits: number) => {
  let g = run(game, { type: "addCards", cards: cards(1000 * (game.turns + 1), 50, game.forbidden), forbidden: game.forbidden }, { type: "startTurn", now: 0 })
  for (let i = 0; i < hits; i++) g = run(g, { type: "play", card: g.deck[0].id, outcome: "hit" })
  return run(g, { type: "endTurn", now: 60_000 }, { type: "confirm" })
}

it("keeps teams and members within the limits", () => {
  let g = run(initialGuess, { type: "removeTeam", team: 0 }, { type: "removeMember", team: 0, member: 0 })
  expect(g).toEqual(initialGuess)
  for (let i = 0; i < 20; i++) g = run(g, { type: "addTeam" }, { type: "addMember", team: 1 })
  expect(g.teams).toHaveLength(6)
  expect(new Set(g.teams.map((t) => t.color)).size).toBe(6)
  expect(g.teams.map((t) => t.members.length)).toEqual([2, 8, 2, 2, 2, 2])
})

it("finds a repeated name of a team, or of a member within one team", () => {
  const [a, b] = initialGuess.teams
  expect(nameProblem([a, b])).toBeNull()
  expect(nameProblem([{ ...a, name: "ekipa 2" }, b])).toContain("Ekipa 2")
  expect(nameProblem([{ ...a, members: ["Ana", "ana"] }, b])).toContain("ana")
  expect(nameProblem([{ ...a, members: ["Ana", "Iva"] }, { ...b, members: ["Ana", "Luka"] }])).toBeNull()
})

it("alternates the teams in a fixed order from a random one", () => {
  const teams = [0, 1, 2].map((color) => ({ ...initialGuess.teams[0], color }))
  const firsts = new Set<number>()
  for (let seed = 0; seed < 60; seed++) {
    const order = Array.from({ length: 7 }, (_, turns) => onTurn({ teams, turns, seed }).team)
    const first = firstTeam({ teams, seed })
    firsts.add(first)
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => (first + i) % 3))
  }
  expect(firsts).toEqual(new Set([0, 1, 2]))
})

it("lets everybody in a team explain once before anybody does again, never twice in a row", () => {
  const orders = new Set<string>()
  for (let seed = 0; seed < 200; seed++) {
    for (const members of [2, 3, 5]) {
      const order = Array.from({ length: members * 6 }, (_, nth) => explainer(members, seed, 0, nth))
      for (let cycle = 0; cycle < 6; cycle++) {
        expect(new Set(order.slice(cycle * members, (cycle + 1) * members)).size).toBe(members)
      }
      for (let i = 1; i < order.length; i++) expect(order[i]).not.toBe(order[i - 1])
      if (members === 3) orders.add(order.slice(0, 3).join(""))
    }
  }
  // Every order of three can come first, the one in which they were typed no more than the others.
  expect(orders.size).toBe(6)
})

it("draws the order of each team on its own, and the same one for the same seed", () => {
  const teams = [{ ...initialGuess.teams[0], members: ["a", "b", "c"] }, { ...initialGuess.teams[1], members: ["d", "e", "f", "g"] }]
  const order = (seed: number) => Array.from({ length: 14 }, (_, turns) => onTurn({ teams, turns, seed }))
  expect(order(7)).toEqual(order(7))
  expect(order(7)).not.toEqual(order(8))
  for (const { team, member } of order(7)) expect(member).toBeLessThan(teams[team].members.length)
  // The first explainer is not always the first name typed.
  const firsts = new Set(Array.from({ length: 50 }, (_, seed) => onTurn({ teams, turns: 0, seed }).member))
  expect(firsts.size).toBeGreaterThan(1)
})

it("starts each game with the seed it is given", () => {
  const g = ready({}, 42)
  expect(g).toMatchObject({ screen: "ready", seed: 42, turns: 0 })
  expect(onTurn(g).team).toBe(firstTeam(g))
})

it("scores a turn: a guess is +1, a forbidden word -1, a skip nothing", () => {
  let g = run(ready(), { type: "startTurn", now: 0 })
  for (const outcome of ["hit", "hit", "hit", "forbidden", "skip"] as const) g = run(g, { type: "play", card: g.deck[0].id, outcome })
  expect(turnPoints(g.turn!)).toBe(2)
  g = run(g, { type: "endTurn", now: 60_000 })
  // The word on the screen is listed as not guessed, and can be corrected.
  expect(g.turn!.played).toHaveLength(6)
  expect(g.turn!.played[5].outcome).toBe("skip")
  g = run(g, { type: "correct", index: 5, outcome: "hit" }, { type: "confirm" })
  expect(g.teams[starting()].points).toBe(3)
  expect(g.teams[1 - starting()].points).toBe(0)
  expect(g).toMatchObject({ screen: "ready", turns: 1, turn: null })
  expect(g.deck).toHaveLength(14)
})

it("lets any number of words be skipped, and ignores a late tap for an earlier card", () => {
  let g = run(ready(), { type: "startTurn", now: 0 })
  const first = g.deck[0].id
  for (let i = 0; i < 12; i++) g = run(g, { type: "play", card: g.deck[0].id, outcome: "skip" })
  expect(g.turn!.played).toHaveLength(12)
  expect(turnPoints(g.turn!)).toBe(0)
  expect(run(g, { type: "play", card: first, outcome: "hit" })).toBe(g)
})

it("stops the clock on a pause, and judges nothing meanwhile", () => {
  let g = run(ready(), { type: "startTurn", now: 0 }, { type: "pause", now: 10_000 })
  expect(remainingMs(g, g.turn!, 99_000)).toBe(50_000)
  expect(run(g, { type: "play", card: g.deck[0].id, outcome: "hit" })).toBe(g)
  g = run(g, { type: "resume", now: 100_000 })
  expect(remainingMs(g, g.turn!, 105_000)).toBe(45_000)
})

it("does not start a turn without cards", () => {
  const g = run(initialGuess, { type: "startGame", seed: 1 }, { type: "startTurn", now: 0 })
  expect(g.screen).toBe("ready")
})

it("does not add a card twice", () => {
  let g = run(ready(), { type: "startTurn", now: 0 })
  g = run(g, { type: "play", card: 1, outcome: "hit" }, { type: "addCards", cards: cards(1, 22), forbidden: true })
  expect(g.deck.map((c) => c.id)).toEqual([...cards(2, 21).map((c) => c.id)])
})

it("goes on, circle after circle, until somebody ends it", () => {
  let g = ready()
  for (let i = 0; i < 9; i++) {
    expect(circle(g)).toBe(Math.floor(i / 2) + 1)
    g = turnOf(g, 30)
  }
  expect(g.screen).toBe("ready")
  expect(isCircleDone(g)).toBe(false)
  expect(g.teams[starting()].points).toBe(150)
  expect(g.teams[1 - starting()].points).toBe(120)
  expect(run(g, { type: "finish" }).screen).toBe("final")
})

it("corrects the points of a team between turns and at the end, not during a turn", () => {
  const [a, b] = [starting(), 1 - starting()]
  let g = run(turnOf(ready(), 1), { type: "adjust", team: a, by: -1 }, { type: "adjust", team: a, by: -1 }, { type: "adjust", team: b, by: 1 })
  expect([g.teams[a].points, g.teams[b].points]).toEqual([-1, 1])
  const playing = run(g, { type: "startTurn", now: 0 })
  expect(run(playing, { type: "adjust", team: a, by: 1 })).toBe(playing)
  g = run(g, { type: "finish" }, { type: "adjust", team: a, by: 1 })
  expect(g.teams[a].points).toBe(0)
})

it("ends early with the standing, or back at the setup when nobody has played", () => {
  expect(run(ready(), { type: "finish" }).screen).toBe("setup")
  const g = run(turnOf(ready(), 2), { type: "startTurn", now: 0 }, { type: "finish" })
  expect(g).toMatchObject({ screen: "final", turn: null })
  expect(g.teams[starting()].points).toBe(2)
})

it("without forbidden words, has no forbidden outcome to play or to correct to", () => {
  let g = run(ready({ forbidden: false }), { type: "startTurn", now: 0 })
  expect(run(g, { type: "play", card: g.deck[0].id, outcome: "forbidden" })).toBe(g)
  g = run(g, { type: "play", card: g.deck[0].id, outcome: "hit" }, { type: "endTurn", now: 60_000 })
  expect(run(g, { type: "correct", index: 0, outcome: "forbidden" })).toBe(g)
  expect(nextOutcome(false, "hit")).toBe("skip")
  expect(nextOutcome(false, "skip")).toBe("hit")
  // A tap goes through the three outcomes with them.
  expect([nextOutcome(true, "hit"), nextOutcome(true, "forbidden"), nextOutcome(true, "skip")]).toEqual(["forbidden", "skip", "hit"])
})

it("starts without forbidden words, and drops the cards when they are switched on or off", () => {
  expect(initialGuess.forbidden).toBe(false)
  let g = run(initialGuess, { type: "addCards", cards: cards(1, 5, false), forbidden: false })
  expect(g.deck).toHaveLength(5)
  g = run(g, { type: "setForbidden", forbidden: true })
  expect(g).toMatchObject({ forbidden: true, deck: [] })
  // Cards drawn for the earlier setting arrive too late.
  expect(run(g, { type: "addCards", cards: cards(1, 5, false), forbidden: false }).deck).toEqual([])
  // Only in the setup.
  const started = ready()
  expect(run(started, { type: "setForbidden", forbidden: false })).toBe(started)
})

it("drops waiting cards when the categories change", () => {
  const available = [1, 2, 3].map((id) => ({ id, name: "", icon: "", required_role: "basic" as const, access: "open" as const, words_left: null }))
  const g = run(ready(), { type: "toggleCategory", id: 3, available })
  expect(g.categories).toEqual([1, 2, 3])
  expect(g.deck).toEqual([])
})

const stored = new Map<string, string>()
beforeEach(() => {
  stored.clear()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("continues a turn after a reload, paused, with the time it had", () => {
  vi.setSystemTime(20_000)
  saveGuess(run(ready(), { type: "startTurn", now: 0 }))
  vi.setSystemTime(500_000)
  const g = loadGuess()
  expect(g.screen).toBe("turn")
  expect(g.turn).toMatchObject({ elapsed: 20_000, runningSince: null })
})

it("keeps only teams and settings of an old game, and after signing out", () => {
  const game = turnOf(ready({ seconds: 90 }), 3)
  saveGuess(game)
  vi.setSystemTime(Date.now() + 4 * 60 * 60 * 1000)
  expect(loadGuess()).toMatchObject({ screen: "setup", seconds: 90, turns: 0, deck: [] })
  saveGuess(game)
  forgetGuess()
  expect(loadGuess()).toMatchObject({ screen: "setup", turns: 0, deck: [] })
  expect(loadGuess().teams[0].points).toBe(0)
})

it("starts over, with its teams, a game saved before the order was random", () => {
  const { seed: _, forbidden: __, ...old } = turnOf(ready(), 3)
  stored.set("guess-v1", JSON.stringify({ savedAt: Date.now(), game: { ...old, deck: cards(1, 3) } }))
  expect(loadGuess()).toMatchObject({ screen: "setup", turns: 0, deck: [], seed: 0, forbidden: false, teams: old.teams.map((t) => ({ ...t, points: 0 })) })
})

it("takes the teams from where the game was kept under its old name, and removes it", () => {
  const teams = initialGuess.teams.map((t, i) => ({ ...t, name: `T${i}` }))
  stored.set("taboo-v1", JSON.stringify({ savedAt: Date.now(), game: { ...initialGuess, teams, screen: "turn", seed: undefined } }))
  expect(loadGuess()).toMatchObject({ screen: "setup", teams })
  expect(stored.has("taboo-v1")).toBe(false)
  expect(loadGuess()).toEqual(initialGuess)
})

it("moves a game kept under the name Alias to its new place, and continues it", () => {
  const game = run(turnOf(ready(), 2), { type: "startTurn", now: Date.now() })
  stored.set("alias-v1", JSON.stringify({ savedAt: Date.now(), game }))
  expect(loadGuess()).toMatchObject({ screen: "turn", turns: 1, teams: game.teams })
  expect(stored.has("alias-v1")).toBe(false)
  saveGuess(loadGuess())
  expect(stored.has("guess-v1")).toBe(true)
})

it("prefers the game under its new name to one left under an old one", () => {
  const teams = initialGuess.teams.map((t, i) => ({ ...t, name: `N${i}` }))
  stored.set("guess-v1", JSON.stringify({ savedAt: Date.now(), game: { ...initialGuess, teams } }))
  stored.set("alias-v1", JSON.stringify({ savedAt: Date.now(), game: initialGuess }))
  expect(loadGuess().teams).toEqual(teams)
  expect(stored.has("alias-v1")).toBe(false)
})

it("scores with the game's points, set in the setup only and kept within range", () => {
  let g = run({ ...initialGuess, forbidden: true }, { type: "setPoints", points: { hit: 3, forbidden: -9 } }, { type: "setPoints", points: { skip: -1 } })
  expect(g.points).toEqual({ hit: 3, forbidden: -5, skip: -1 })
  g = run(g, { type: "addCards", cards: cards(1, 20), forbidden: true }, { type: "startGame", seed: 1 })
  expect(run(g, { type: "setPoints", points: { hit: 1 } })).toBe(g)
  g = run(g, { type: "startTurn", now: 0 })
  for (const outcome of ["hit", "hit", "forbidden", "skip"] as const) g = run(g, { type: "play", card: g.deck[0].id, outcome })
  expect(turnPoints(g.turn!, g.points)).toBe(3 + 3 - 5 - 1)
  g = run(g, { type: "endTurn", now: 60_000 }, { type: "confirm" })
  // The word on the screen when the time ran out counts as skipped.
  expect(g.teams[starting()].points).toBe(0 - 1)
  expect(run(g, { type: "finish" }, { type: "reset" }, { type: "resetPoints" }).points).toEqual(initialGuess.points)
})

it("keeps the seconds of a turn within their range and step", () => {
  expect(run(initialGuess, { type: "setSeconds", seconds: 500 }).seconds).toBe(180)
  expect(run(initialGuess, { type: "setSeconds", seconds: 10 }).seconds).toBe(30)
})

it("holds the key of the game from its start until it ends", () => {
  const g = run({ ...initialGuess }, { type: "addCards", cards: cards(1, 20, false), forbidden: false }, { type: "startGame", seed: 1, key: "k1" })
  expect(g.key).toBe("k1")
  expect(turnOf(g, 1).key).toBe("k1")
  expect(run(turnOf(g, 1), { type: "finish" })).toMatchObject({ screen: "final", key: null })
  expect(run(g, { type: "finish" })).toMatchObject({ screen: "setup", key: null })
})

it("plays a game saved before the points were a setting with the defaults, and keeps changed ones", () => {
  const { points: _, key: __, ...old } = turnOf(ready(), 2)
  stored.set("guess-v1", JSON.stringify({ savedAt: Date.now(), game: old }))
  expect(loadGuess()).toMatchObject({ screen: "ready", turns: 1, points: initialGuess.points, key: null })
  saveGuess(run(initialGuess, { type: "setPoints", points: { hit: 2 } }, { type: "setSeconds", seconds: 120 }))
  vi.setSystemTime(Date.now() + 4 * 60 * 60 * 1000)
  expect(loadGuess()).toMatchObject({ points: { hit: 2 }, seconds: 120 })
  stored.set("guess-v1", JSON.stringify({ savedAt: Date.now(), game: { ...initialGuess, seconds: 7, points: { hit: "x", skip: 4 } } }))
  expect(loadGuess()).toMatchObject({ seconds: 30, points: { hit: 1, forbidden: -1, skip: 0 } })
})
