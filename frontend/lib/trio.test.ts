import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { onTurn } from "./teams"
import { type Trio, type TrioAction, betResults, drawnCaptain, forgetTrio, hitsOf, initialTrio, loadTrio, methods, saveTrio, trioReducer } from "./trio"
import { DEFAULT_COINS } from "./trio-rules"

const START_COINS = DEFAULT_COINS.start

const METHODS = ["draw", "explain", "act"] as const
/** Cards of three words, each word's id ten times the card's and more. */
const cards = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: from + i, category: 1, words: METHODS.map((method, j) => ({ id: (from + i) * 10 + j, text: `w${j}`, method })) }))
const run = (game: Trio, ...actions: TrioAction[]) => actions.reduce(trioReducer, game)
const threeTeams = run(initialTrio, { type: "addTeam" })
const ready = (game: Trio = threeTeams, seed = 1) => run(game, { type: "addTrioCards", cards: cards(1, 5) }, { type: "startGame", seed })
const others = (game: Trio) => [0, 1, 2].filter((t) => t !== onTurn(game).team)

/** One turn, from the bets to its review, with these words guessed. */
const turnOf = (game: Trio, hits: boolean[], bets: [number, number, number][] = []) => {
  let g = run(game, ...bets.map(([team, guess, stake]): TrioAction => ({ type: "bet", team, bet: { guess, stake } })))
  g = run(g, { type: "addTrioCards", cards: cards(1000 * (g.turns + 1), 5) }, { type: "startTurn", now: 0 })
  g = run(g, ...hits.flatMap((hit, index): TrioAction[] => (hit ? [{ type: "correct", index, outcome: "hit" }] : [])))
  return run(g, { type: "endTurn", now: 60_000 })
}

it("starts with bets on, 90-second turns and no forbidden words", () => {
  expect(initialTrio).toMatchObject({ betting: true, seconds: 90, forbidden: false, bets: [] })
})

it("keeps the captain a team picks, and draws one for a team that did not", () => {
  let g = run(threeTeams, { type: "addMember", team: 0 }, { type: "setCaptain", team: 0, member: 2 })
  expect(g.teams.map((t) => t.captain)).toEqual([2, null, null])
  // A second tap lets the game pick again.
  expect(run(g, { type: "setCaptain", team: 0, member: 2 }).teams[0].captain).toBeNull()
  g = ready(g, 9)
  expect(g.teams[0].captain).toBe(2)
  expect(g.teams[1].captain).toBe(drawnCaptain(2, 9, 1))
  // Drawn, not always the first name.
  const drawn = new Set(Array.from({ length: 40 }, (_, seed) => ready(threeTeams, seed).teams[1].captain))
  expect(drawn).toEqual(new Set([0, 1]))
  // Only in the setup.
  expect(run(g, { type: "setCaptain", team: 1, member: 0 })).toBe(g)
})

it("keeps the same person captain when a member leaves the team", () => {
  let g = run(initialTrio, { type: "addMember", team: 0 }, { type: "addMember", team: 0 }, { type: "setCaptain", team: 0, member: 2 })
  g = run(g, { type: "removeMember", team: 0, member: 0 })
  expect(g.teams[0].captain).toBe(1)
  g = run(g, { type: "removeMember", team: 0, member: 1 })
  expect(g.teams[0].captain).toBeNull()
  // Two members are the least; nobody leaves, the captain stays.
  g = run(g, { type: "setCaptain", team: 0, member: 1 }, { type: "removeMember", team: 0, member: 0 })
  expect(g.teams[0].captain).toBe(1)
})

it("starts every team with 9 coins, and a turn with the three words of a card, in its order", () => {
  const g0 = ready()
  expect(g0.teams.map((t) => t.points)).toEqual([START_COINS, START_COINS, START_COINS])
  // The methods of the next card are told before the turn.
  expect(methods(g0)).toEqual(METHODS)
  const g = run(g0, { type: "startTurn", now: 0 })
  expect(g.turn!.played.map((p) => [p.card.id, p.card.text, p.outcome])).toEqual([[10, "w0", "skip"], [11, "w1", "skip"], [12, "w2", "skip"]])
  expect(g.card!.id).toBe(1)
  expect(g.cards.map((c) => c.id)).toEqual([2, 3, 4, 5])
  expect(methods(g)).toEqual(METHODS)
  const next = run(g, { type: "endTurn", now: 1 }, { type: "confirm" })
  expect(next.card).toBeNull()
  expect(run(next, { type: "startTurn", now: 2 }).card!.id).toBe(2)
  // Words are not judged one by one, and there is no forbidden word; single words are not this game's cards.
  expect(run(g, { type: "play", card: 10, outcome: "hit" })).toBe(g)
  expect(run(g, { type: "correct", index: 0, outcome: "forbidden" })).toBe(g)
  expect(run(g0, { type: "addCards", cards: [{ id: 1, text: "x", forbidden: [] }], forbidden: false })).toBe(g0)
})

it("does not start a turn without a card, nor add one twice, and drops waiting cards when the categories change", () => {
  const g = run(threeTeams, { type: "startGame", seed: 1 })
  expect(run(g, { type: "startTurn", now: 0 }).screen).toBe("ready")
  const playing = run(ready(), { type: "startTurn", now: 0 })
  expect(run(playing, { type: "addTrioCards", cards: cards(1, 7) }).cards.map((c) => c.id)).toEqual([2, 3, 4, 5, 6, 7])
  const available = [1, 2].map((id) => ({ id, name: "", icon: "", required_role: "basic" as const, access: "open" as const, words_left: null }))
  expect(run(ready(), { type: "toggleCategory", id: 2, available }).cards).toEqual([])
})

it("lets words be marked during the turn and corrected after it, and ends the turn on time or on Gotovo", () => {
  let g = run(ready(), { type: "startTurn", now: 0 }, { type: "correct", index: 1, outcome: "hit" })
  expect(hitsOf(g.turn!)).toEqual([false, true, false])
  g = run(g, { type: "endTurn", now: 30_000 })
  expect(g).toMatchObject({ screen: "review", turn: { elapsed: 30_000, runningSince: null } })
  expect(g.cards).toHaveLength(4)
  g = run(g, { type: "correct", index: 1, outcome: "skip" }, { type: "correct", index: 2, outcome: "hit" })
  expect(hitsOf(g.turn!)).toEqual([false, false, true])
})

it("pays the team on turn for its words and settles the bets when the turn is confirmed", () => {
  const g0 = ready()
  const playing = onTurn(g0).team
  const [a, b] = others(g0)
  // The team on turn cannot bet on itself.
  expect(run(g0, { type: "bet", team: playing, bet: { guess: 1, stake: 3 } })).toBe(g0)
  let g = turnOf(g0, [true, true, false], [[a, 2, 4], [b, 3, 9]])
  expect(betResults(g, g.turn!)).toEqual([{ team: a, bet: { guess: 2, stake: 4 }, coins: 4 }, { team: b, bet: { guess: 3, stake: 9 }, coins: -9 }].sort((x, y) => x.team - y.team))
  g = run(g, { type: "confirm" })
  expect(g.teams[playing].points).toBe(START_COINS + 3)
  expect(g.teams[a].points).toBe(START_COINS + 4)
  expect(g.teams[b].points).toBe(0)
  expect(g).toMatchObject({ screen: "ready", turns: 1, turn: null, bets: [] })
  // With no coins left there is nothing to bet.
  if (onTurn(g).team !== b) expect(run(g, { type: "bet", team: b, bet: { guess: 1, stake: 2 } }).bets[b]).toBeNull()
})

it("takes bets only before a turn, within the limits, and none when betting is off", () => {
  const g0 = ready()
  const [other] = others(g0)
  expect(run(g0, { type: "bet", team: other, bet: { guess: 5, stake: 99 } }).bets[other]).toEqual({ guess: 3, stake: 9 })
  expect(run(g0, { type: "bet", team: other, bet: { guess: 1, stake: 2 } }, { type: "bet", team: other, bet: null }).bets[other]).toBeNull()
  const playing = run(g0, { type: "startTurn", now: 0 })
  expect(run(playing, { type: "bet", team: other, bet: { guess: 1, stake: 2 } })).toBe(playing)
  const off = ready(run(threeTeams, { type: "setBetting", betting: false }))
  expect(run(off, { type: "bet", team: other, bet: { guess: 1, stake: 2 } })).toBe(off)
  // Only in the setup.
  expect(run(g0, { type: "setBetting", betting: false })).toBe(g0)
})

it("drops the bets of a turn that is quit", () => {
  const g = run(turnOf(ready(), [true, false, false]), { type: "confirm" })
  const [other] = others(g)
  const betting = run(g, { type: "bet", team: other, bet: { guess: 2, stake: 2 } })
  expect(betting.bets[other]).toEqual({ guess: 2, stake: 2 })
  expect(run(betting, { type: "finish" })).toMatchObject({ screen: "final", bets: [] })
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

it("continues after a reload with its bets, captains and the turn paused", () => {
  vi.setSystemTime(20_000)
  const g0 = ready()
  const [other] = others(g0)
  saveTrio(run(g0, { type: "bet", team: other, bet: { guess: 2, stake: 6 } }, { type: "startTurn", now: 0 }))
  vi.setSystemTime(500_000)
  const g = loadTrio()
  expect(g).toMatchObject({ screen: "turn", turn: { elapsed: 20_000, runningSince: null } })
  expect(g.bets[other]).toEqual({ guess: 2, stake: 6 })
  expect(g.teams.map((t) => t.captain)).toEqual(g0.teams.map((t) => t.captain))
})

it("keeps only teams and settings of an old game, or one saved in another shape, and after signing out", () => {
  const game = run(turnOf(ready(run(threeTeams, { type: "setSeconds", seconds: 120 })), [true, true, true]), { type: "confirm" })
  saveTrio(game)
  vi.setSystemTime(Date.now() + 4 * 60 * 60 * 1000)
  expect(loadTrio()).toMatchObject({ screen: "setup", seconds: 120, turns: 0, cards: [], card: null, bets: [] })
  const { betting: _, ...shapeless } = game
  stored.set("trio-v1", JSON.stringify({ savedAt: Date.now(), game: shapeless }))
  expect(loadTrio()).toMatchObject({ screen: "setup", betting: true, turns: 0 })
  saveTrio(game)
  forgetTrio()
  expect(loadTrio()).toMatchObject({ screen: "setup", turns: 0, cards: [] })
  expect(loadTrio().teams.every((t) => t.points === 0)).toBe(true)
})

it("pays, starts and limits the bets with the game's coins, set in the setup only", () => {
  const coins = { start: 5, words: [2, 0, 4], bonus: 10, maxStake: 2 }
  let g = run(threeTeams, { type: "setCoins", coins: { start: 5, words: [2, 0, 99] } }, { type: "setCoins", coins: { bonus: 10, maxStake: 2 } })
  expect(g.coins).toEqual({ ...coins, words: [2, 0, 10] })
  g = run(g, { type: "setCoins", coins: { words: [2, 0, 4] } })
  expect(g.coins).toEqual(coins)
  const g0 = ready(g)
  expect(run(g0, { type: "setCoins", coins: { start: 1 } })).toBe(g0)
  expect(g0.teams.map((t) => t.points)).toEqual([5, 5, 5])
  const [a] = others(g0)
  const played = turnOf(g0, [true, true, true], [[a, 3, 5]])
  expect(played.bets[a]).toEqual({ guess: 3, stake: 2 })
  const next = run(played, { type: "confirm" })
  expect(next.teams[onTurn(g0).team].points).toBe(5 + 2 + 0 + 4 + 10)
  expect(next.teams[a].points).toBe(5 + 2)
  expect(run(next, { type: "finish" }, { type: "reset" }, { type: "resetCoins" }).coins).toEqual(DEFAULT_COINS)
})

it("keeps the seconds of a turn within its own range", () => {
  expect(run(initialTrio, { type: "setSeconds", seconds: 300 }).seconds).toBe(300)
  expect(run(initialTrio, { type: "setSeconds", seconds: 999 }).seconds).toBe(300)
})

it("plays a game saved before the coins were a setting with the defaults", () => {
  const { coins: _, ...old } = ready()
  stored.set("trio-v1", JSON.stringify({ savedAt: Date.now(), game: old }))
  expect(loadTrio()).toMatchObject({ screen: "ready", coins: DEFAULT_COINS })
  saveTrio(run(initialTrio, { type: "setCoins", coins: { start: 20 } }))
  expect(loadTrio().coins.start).toBe(20)
})
