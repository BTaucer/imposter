import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
  type Taboo, type TabooAction, forgetTaboo, circle, initialTaboo, isCircleDone, loadTaboo, nameProblem, onTurn, remainingMs, saveTaboo, tabooReducer,
  turnPoints,
} from "./taboo"

const cards = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: from + i, text: `w${from + i}`, taboo: ["a", "b", "c", "d", "e"] }))
const run = (game: Taboo, ...actions: TabooAction[]) => actions.reduce(tabooReducer, game)
const ready = (patch: Partial<Taboo> = {}) =>
  run({ ...initialTaboo, ...patch }, { type: "addCards", cards: cards(1, 20) }, { type: "startGame" })

/** One whole turn with this many guessed words. */
const turnOf = (game: Taboo, hits: number) => {
  let g = run(game, { type: "addCards", cards: cards(1000 * (game.turns + 1), 50) }, { type: "startTurn", now: 0 })
  for (let i = 0; i < hits; i++) g = run(g, { type: "play", card: g.deck[0].id, outcome: "hit" })
  return run(g, { type: "endTurn", now: 60_000 }, { type: "confirm" })
}

it("keeps teams and members within the limits", () => {
  let g = run(initialTaboo, { type: "removeTeam", team: 0 }, { type: "removeMember", team: 0, member: 0 })
  expect(g).toEqual(initialTaboo)
  for (let i = 0; i < 20; i++) g = run(g, { type: "addTeam" }, { type: "addMember", team: 1 })
  expect(g.teams).toHaveLength(6)
  expect(new Set(g.teams.map((t) => t.color)).size).toBe(6)
  expect(g.teams.map((t) => t.members.length)).toEqual([2, 8, 2, 2, 2, 2])
})

it("finds a repeated name of a team, or of a member within one team", () => {
  const [a, b] = initialTaboo.teams
  expect(nameProblem([a, b])).toBeNull()
  expect(nameProblem([{ ...a, name: "ekipa 2" }, b])).toContain("Ekipa 2")
  expect(nameProblem([{ ...a, members: ["Ana", "ana"] }, b])).toContain("ana")
  expect(nameProblem([{ ...a, members: ["Ana", "Iva"] }, { ...b, members: ["Ana", "Luka"] }])).toBeNull()
})

it("alternates teams, and the members who explain, also with uneven teams", () => {
  const teams = [{ ...initialTaboo.teams[0], members: ["a", "b", "c"] }, initialTaboo.teams[1]]
  const order = Array.from({ length: 8 }, (_, turns) => onTurn({ teams, turns }))
  expect(order.map((o) => `${o.team}${o.member}`)).toEqual(["00", "10", "01", "11", "02", "10", "00", "11"])
})

it("scores a turn: a guess is +1, a forbidden word -1, a skip nothing", () => {
  let g = run(ready(), { type: "startTurn", now: 0 })
  for (const outcome of ["hit", "hit", "hit", "taboo", "skip"] as const) g = run(g, { type: "play", card: g.deck[0].id, outcome })
  expect(turnPoints(g.turn!)).toBe(2)
  g = run(g, { type: "endTurn", now: 60_000 })
  // The word on the screen is listed as not guessed, and can be corrected.
  expect(g.turn!.played).toHaveLength(6)
  expect(g.turn!.played[5].outcome).toBe("skip")
  g = run(g, { type: "correct", index: 5, outcome: "hit" }, { type: "confirm" })
  expect(g.teams.map((t) => t.points)).toEqual([3, 0])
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
  const g = run(initialTaboo, { type: "startGame" }, { type: "startTurn", now: 0 })
  expect(g.screen).toBe("ready")
})

it("does not add a card twice", () => {
  let g = run(ready(), { type: "startTurn", now: 0 })
  g = run(g, { type: "play", card: 1, outcome: "hit" }, { type: "addCards", cards: cards(1, 22) })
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
  expect(g.teams.map((t) => t.points)).toEqual([150, 120])
  expect(run(g, { type: "finish" }).screen).toBe("final")
})

it("corrects the points of a team between turns and at the end, not during a turn", () => {
  let g = run(turnOf(ready(), 1), { type: "adjust", team: 0, by: -1 }, { type: "adjust", team: 0, by: -1 }, { type: "adjust", team: 1, by: 1 })
  expect(g.teams.map((t) => t.points)).toEqual([-1, 1])
  const playing = run(g, { type: "startTurn", now: 0 })
  expect(run(playing, { type: "adjust", team: 0, by: 1 })).toBe(playing)
  g = run(g, { type: "finish" }, { type: "adjust", team: 0, by: 1 })
  expect(g.teams[0].points).toBe(0)
})

it("ends early with the standing, or back at the setup when nobody has played", () => {
  expect(run(ready(), { type: "finish" }).screen).toBe("setup")
  const g = run(turnOf(ready(), 2), { type: "startTurn", now: 0 }, { type: "finish" })
  expect(g).toMatchObject({ screen: "final", turn: null })
  expect(g.teams[0].points).toBe(2)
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
  })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("continues a turn after a reload, paused, with the time it had", () => {
  vi.setSystemTime(20_000)
  saveTaboo(run(ready(), { type: "startTurn", now: 0 }))
  vi.setSystemTime(500_000)
  const g = loadTaboo()
  expect(g.screen).toBe("turn")
  expect(g.turn).toMatchObject({ elapsed: 20_000, runningSince: null })
})

it("keeps only teams and settings of an old game, and after signing out", () => {
  const game = turnOf(ready({ seconds: 90 }), 3)
  saveTaboo(game)
  vi.setSystemTime(Date.now() + 4 * 60 * 60 * 1000)
  expect(loadTaboo()).toMatchObject({ screen: "setup", seconds: 90, turns: 0, deck: [] })
  saveTaboo(game)
  forgetTaboo()
  expect(loadTaboo()).toMatchObject({ screen: "setup", turns: 0, deck: [] })
  expect(loadTaboo().teams[0].points).toBe(0)
})
