import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { type Team, type TeamAction, type TeamGame, fairPick, initialTeamGame, loadTeamGame, newTeam, saveTeamGame, teamsReducer } from "./teams"

it("picks each of a few things once before any again, never the same twice in a row", () => {
  for (const count of [1, 2, 3, 4]) {
    for (let seed = 0; seed < 100; seed++) {
      const picks = Array.from({ length: count * 5 }, (_, nth) => fairPick(count, seed, nth))
      for (let cycle = 0; cycle < 5; cycle++) expect(new Set(picks.slice(cycle * count, (cycle + 1) * count)).size).toBe(count)
      if (count > 1) for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1])
    }
  }
})

type Tagged = Team & { tag: string }
const tagged = (color: number): Tagged => ({ ...newTeam(color), tag: `t${color}` })
const run = (game: TeamGame<Tagged>, ...actions: TeamAction[]) => actions.reduce((g, a) => teamsReducer(g, a, tagged), game)
const start: TeamGame<Tagged> = { ...initialTeamGame, teams: [tagged(0), tagged(1)] }

it("keeps what a game adds to its teams, and makes new teams its way", () => {
  const g = run(start, { type: "addTeam" }, { type: "renameTeam", team: 0, name: "A" }, { type: "addMember", team: 1 }, { type: "startGame", seed: 3 })
  expect(g.teams.map((t) => t.tag)).toEqual(["t0", "t1", "t2"])
  expect(g.teams[0].name).toBe("A")
})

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

it("reads the newest of the places a game was kept, and removes the older ones", () => {
  const named = (name: string) => ({ savedAt: Date.now(), game: { ...start, teams: start.teams.map((t) => ({ ...t, name })) } })
  stored.set("old", JSON.stringify(named("old")))
  stored.set("older", JSON.stringify(named("older")))
  const load = () => loadTeamGame(["new", "old", "older"], start, (g) => run(g, { type: "reset" }), () => true)
  expect(load().teams[0].name).toBe("old")
  expect([...stored.keys()]).toEqual([])
  saveTeamGame("new", load())
  expect(load()).toEqual(start)
  // Something that is not a game is no game.
  stored.set("new", "{")
  expect(load()).toBe(start)
})
