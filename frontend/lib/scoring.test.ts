import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { type Played, type Winner, leaders, scoreRound, seatsIn } from "./scoring"

type Case = Played & { name: string; winner: Winner; points: number[] }
// Read at run time: the file is outside the frontend, which the Docker build does not see.
const cases: Case[] = JSON.parse(readFileSync(new URL("../../docs/scoring-cases.json", import.meta.url), "utf8"))

describe("docs/scoring-cases.json", () => {
  it.each(cases)("$name", ({ players, imposters, ballots, guessed, winner, points }) => {
    // The cases themselves follow the rules of voting.
    ballots.forEach((ballot, i) => {
      const before = ballots.slice(0, i)
      expect(ballot.votes.map((v) => v.voter)).toEqual(seatsIn(players, before))
      expect(leaders(players, ballot.votes)).toContain(ballot.out)
    })
    const scored = scoreRound({ players, imposters, ballots, guessed })
    expect(scored.winner).toBe(winner)
    expect(scored.points).toEqual(points)
  })
})
