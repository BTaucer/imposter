/** The rules of Pogađaj, free of React and of the network. Played on one phone, in teams, on the engine in `./teams`. */
import { DEFAULTS, type GuessPoints, type GuessSettings, SPEC, clamp, complete, reset } from "./game-settings"
import { queueFinish } from "./outbox"
import {
  type Settle, type Team, type TeamAction, type TeamGame, initialTeamGame, loadTeamGame, newTeam, onTurn, saveTeamGame, teamsReducer, turnPoints,
} from "./teams"

/** `points` is what each outcome of a word brings. */
export type Guess = TeamGame<Team> & { points: GuessPoints }

export const initialGuess: Guess = { ...initialTeamGame, points: DEFAULTS.guess.points }

export type GuessAction =
  | TeamAction
  | { type: "setForbidden"; forbidden: boolean }
  | { type: "setPoints"; points: Partial<GuessPoints> }
  | { type: "resetPoints" }

/** What the game is played with, as the server records it. */
export const guessSettings = ({ seconds, forbidden, points }: Guess): GuessSettings => ({ seconds, forbidden, points })

/** Only the team on turn scores, each word what the game's points say. */
const settle: Settle<Guess> = (game, turn) => {
  const { team } = onTurn(game)
  return game.teams.map((_, i) => (i === team ? turnPoints(turn, game.points) : 0))
}

export function guessReducer(game: Guess, action: GuessAction): Guess {
  switch (action.type) {
    case "setForbidden":
      // The cards are drawn with or without their forbidden words.
      if (game.screen !== "setup" || game.forbidden === action.forbidden) return game
      return { ...game, forbidden: action.forbidden, deck: [] }
    case "setPoints":
      if (game.screen !== "setup") return game
      return { ...game, points: complete("guess", { points: { ...game.points, ...action.points } }).points }
    case "resetPoints":
      return game.screen === "setup" ? { ...game, points: reset("guess").points } : game
    case "setSeconds":
      return { ...game, seconds: clamp(SPEC.guess.seconds, action.seconds) }
    default:
      return teamsReducer(game, action, newTeam, settle)
  }
}

/** Where the game is kept, and before that, newest first, where it was kept under its earlier names. */
const KEYS = ["guess-v1", "alias-v1", "taboo-v1"]

export const saveGuess = (game: Guess) => saveTeamGame(KEYS[0], game)

export function loadGuess(): Guess {
  const game = loadTeamGame(KEYS, initialGuess, (game) => guessReducer(game, { type: "reset" }),
    // A game saved before the order was random, or its cards before they had `forbidden`, starts over with its teams.
    (saved) => typeof saved.seed === "number" && typeof saved.forbidden === "boolean")
  // A game saved before the points were a setting plays with the defaults.
  const { seconds, points } = complete("guess", game)
  return { ...game, seconds, points }
}

/** For the next person who signs in: no game and no cards. The names of the teams and the settings may stay. */
export function forgetGuess(): void {
  const game = loadGuess()
  if (game.key) queueFinish(game.key)
  saveGuess({ ...guessReducer(game, { type: "reset" }), deck: [] })
}
