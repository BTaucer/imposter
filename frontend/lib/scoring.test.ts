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

describe("custom points", () => {
  // Five players, impostor in seat 4: the first ballot puts civilian 0 out, the second the impostor.
  const round: Played = {
    players: 5,
    imposters: [4],
    ballots: [
      { votes: [{ voter: 0, target: 4 }, { voter: 1, target: 0 }, { voter: 2, target: 0 }, { voter: 3, target: 0 }, { voter: 4, target: 0 }], out: 0 },
      { votes: [{ voter: 1, target: 4 }, { voter: 2, target: 4 }, { voter: 3, target: 4 }, { voter: 4, target: 1 }], out: 4 },
    ],
    guessed: true,
  }

  it("pays each reason what the table says", () => {
    expect(scoreRound(round).points).toEqual([3, 2, 2, 2, 4])
    const table = { hit: 3, first: 0, allCaught: 5, civilOut: 1, hidden: 4, word: 0 }
    const scored = scoreRound(round, table)
    expect(scored.winner).toBe("civilians")
    expect(scored.points).toEqual([8, 8, 8, 8, 1])
    // A reason worth nothing is not listed.
    expect(scored.reasons[0].map((r) => r.key)).toEqual(["hit", "allCaught"])
    expect(scored.reasons[4]).toEqual([{ key: "civilOut", points: 1 }])
  })

  it("gives nothing with every reason at 0", () => {
    const zero = { hit: 0, first: 0, allCaught: 0, civilOut: 0, hidden: 0, word: 0 }
    expect(scoreRound(round, zero).points).toEqual([0, 0, 0, 0, 0])
    expect(scoreRound(round, zero).reasons.flat()).toEqual([])
  })
})
