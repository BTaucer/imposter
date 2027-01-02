import type { DrawnWord } from "./api"
import { type Game, MAX_PLAYERS, MIN_PLAYERS, type Round, initialGame } from "./game"
import { complete } from "./game-settings"
import { queueFinish } from "./outbox"

const KEY = "imposter-v3"
/** Saved games from before categories had numeric ids. */
const OLD_KEY = "imposter-v2"
// Phones drop background tabs, and signing in leaves the page. A game this recent
// continues where it was; after that only names and settings are kept.
const RESUME_MS = 3 * 60 * 60 * 1000

export function saveGame(game: Game): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), game }))
  } catch {
    // Private mode or full storage: the game still works, it just isn't remembered.
  }
}

type OldWord = DrawnWord & { hint?: string }
/** What earlier versions saved: a single `hint`, and the players out instead of the ballots. */
type OldRound = Partial<Round> & { word: OldWord; out?: number[]; pick?: number | null }

/** Brings a round saved by an earlier version up to date, so that it goes on. */
function upgradeRound(game: Game): Game {
  if (!game.round) return game
  const { out, pick, ...round } = game.round as OldRound
  const { hint, ...word } = round.word
  if (!word.hints) word.hints = [hint ?? ""]
  if (round.ballots) return { ...game, round: { ...(round as Round), word } }
  // Who voted for whom was not kept, so those ballots have no votes. A vote in progress starts over.
  const ballots = (out ?? []).map((seat) => ({ votes: [], out: seat }))
  return {
    ...game,
    screen: game.screen === "vote" ? "discuss" : game.screen,
    round: { ...(round as Round), word, ballots, votes: [], guessed: null },
  }
}

export function loadGame(): Game | null {
  try {
    localStorage.removeItem(OLD_KEY)
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null")
    const count = saved?.game?.players?.length
    if (!(count >= MIN_PLAYERS && count <= MAX_PLAYERS)) return null
    // A game saved before the points were a setting plays with the defaults.
    const game = upgradeRound({ ...initialGame, ...saved.game, points: complete("imposter", { points: saved.game.points }).points })
    if (Date.now() - saved.savedAt < RESUME_MS) return game
    // Too old to continue: the game is over.
    if (game.key && game.rounds) queueFinish(game.key)
    return { ...game, screen: "home", round: null, key: null, rounds: 0, players: game.players.map((p) => ({ ...p, points: 0 })) }
  } catch {
    return null
  }
}
