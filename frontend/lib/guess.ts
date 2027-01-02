/** The rules of Pogađaj, free of React and of the network. Played on one phone, in teams, on the engine in `./teams`. */
import { type Team, type TeamAction, type TeamGame, initialTeamGame, loadTeamGame, newTeam, saveTeamGame, teamsReducer } from "./teams"

export type Guess = TeamGame<Team>

export const initialGuess: Guess = initialTeamGame

export type GuessAction = TeamAction | { type: "setForbidden"; forbidden: boolean }

export function guessReducer(game: Guess, action: GuessAction): Guess {
  if (action.type !== "setForbidden") return teamsReducer(game, action, newTeam)
  // The cards are drawn with or without their forbidden words.
  if (game.screen !== "setup" || game.forbidden === action.forbidden) return game
  return { ...game, forbidden: action.forbidden, deck: [] }
}

/** Where the game is kept, and before that, newest first, where it was kept under its earlier names. */
const KEYS = ["guess-v1", "alias-v1", "taboo-v1"]

export const saveGuess = (game: Guess) => saveTeamGame(KEYS[0], game)

export const loadGuess = (): Guess =>
  loadTeamGame(KEYS, initialGuess, (game) => guessReducer(game, { type: "reset" }),
    // A game saved before the order was random, or its cards before they had `forbidden`, starts over with its teams.
    (saved) => typeof saved.seed === "number" && typeof saved.forbidden === "boolean")

/** For the next person who signs in: no game and no cards. The names of the teams may stay. */
export function forgetGuess(): void {
  saveGuess({ ...guessReducer(loadGuess(), { type: "reset" }), deck: [] })
}
