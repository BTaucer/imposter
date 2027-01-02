/**
 * The rules of a round: who is out, who has won and who gets which point. See docs/scoring.md.
 * Players are seats 0 to n-1; nothing here knows about screens or how the votes were collected.
 * The server has the same rules in Python; both pass docs/scoring-cases.json. What each reason is worth is a setting
 * of the game (docs/game-settings.md); with the defaults, scores are as in docs/scoring.md.
 */
import { DEFAULTS, type ImposterPoints } from "./game-settings"

export type Vote = { voter: number; target: number }
export type Ballot = { votes: Vote[]; out: number }
export type Winner = "civilians" | "imposters"
/** `guessed` is null unless the only impostor of a one-impostor round was caught. */
export type Played = { players: number; imposters: number[]; ballots: Ballot[]; guessed: boolean | null }
/** Why a point was given. */
export type ReasonKey = keyof ImposterPoints
export type Reason = { key: ReasonKey; points: number }

/** Surviving a ballot in which a civilian is out is rewarded at most this often. */
const MAX_SURVIVALS = 2

export const outSeats = (ballots: Ballot[]) => ballots.map((b) => b.out)

/** The seats still in the game, in seat order. */
export function seatsIn(players: number, ballots: Ballot[]): number[] {
  const out = new Set(outSeats(ballots))
  return Array.from({ length: players }, (_, i) => i).filter((i) => !out.has(i))
}

export function hiddenImposters(imposters: number[], ballots: Ballot[]): number[] {
  const out = outSeats(ballots)
  return imposters.filter((i) => !out.includes(i))
}

/** Null while the round goes on. */
export function roundWinner(players: number, imposters: number[], ballots: Ballot[]): Winner | null {
  const hidden = hiddenImposters(imposters, ballots).length
  if (!hidden) return "civilians"
  return seatsIn(players, ballots).length - hidden <= hidden ? "imposters" : null
}

/** Whether the only impostor has been caught and may guess the word. */
export const canGuess = (players: number, imposters: number[], ballots: Ballot[]) =>
  imposters.length === 1 && roundWinner(players, imposters, ballots) === "civilians"

/** Votes against each seat. */
export function voteCounts(players: number, votes: Vote[]): number[] {
  const counts = Array<number>(players).fill(0)
  for (const vote of votes) counts[vote.target]++
  return counts
}

/** The seats with the most votes; more than one is a tie. */
export function leaders(players: number, votes: Vote[]): number[] {
  const counts = voteCounts(players, votes)
  const most = Math.max(...counts)
  return most ? counts.flatMap((n, seat) => (n === most ? [seat] : [])) : []
}

/** The points of a finished round, by seat, each reason worth what `table` says. A reason worth nothing is not given. */
export function scoreRound({ players, imposters, ballots, guessed }: Played, table: ImposterPoints = DEFAULTS.imposter.points) {
  const winner = roundWinner(players, imposters, ballots)
  const hidden = hiddenImposters(imposters, ballots)
  const isImposter = (seat: number) => imposters.includes(seat)

  const reasons = Array.from({ length: players }, (_, seat) => {
    const given: Reason[] = []
    const give = (key: ReasonKey) => {
      if (table[key]) given.push({ key, points: table[key] })
    }
    const votesIn = (ballot?: Ballot) => ballot?.votes.filter((v) => v.voter === seat) ?? []

    if (!isImposter(seat)) {
      if (ballots.some((b) => votesIn(b).some((v) => isImposter(v.target)))) give("hit")
      if (votesIn(ballots[0]).some((v) => isImposter(v.target))) give("first")
      if (winner === "civilians") give("allCaught")
      return given
    }

    let survived = 0
    const out: number[] = []
    for (const ballot of ballots) {
      out.push(ballot.out)
      if (!isImposter(ballot.out) && !out.includes(seat) && survived < MAX_SURVIVALS) {
        survived++
        give("civilOut")
      }
    }
    if (hidden.includes(seat)) give("hidden")
    if (imposters.length === 1 && !hidden.includes(seat) && guessed) give("word")
    return given
  })

  return { winner, reasons, points: reasons.map((given) => given.reduce((sum, r) => sum + r.points, 0)) }
}
