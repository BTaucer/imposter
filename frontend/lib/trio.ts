/**
 * The rules of Sveta Trojka, free of React and of the network. Teams on one phone, on the engine in `./teams`:
 * each turn is a card of three words, each explained, drawn or mimed, and the captains of the other teams may bet on it.
 * What the words and the bets pay is in `./trio-rules`. The cards come from the server as they are; the engine's
 * own deck of single words stays empty.
 */
import type { TrioCard } from "./api"
import { DEFAULTS, SPEC, type TrioCoins, type TrioSettings, clamp, complete, reset } from "./game-settings"
import { queueFinish } from "./outbox"
import {
  type Team, type TeamAction, type TeamGame, type Turn, below, initialTeamGame, loadTeamGame, newTeam, onTurn, randoms, saveTeamGame, stopped,
  teamSeed, teamsReducer,
} from "./teams"
import { type Bet, type Method, betCoins, placedBet, settleTurn } from "./trio-rules"

/** `captain` is a member; `null` until one is picked, by the players or at the start by the game. */
export type TrioTeam = Team & { captain: number | null }

/** Teams keep their coins in `points`. */
export type Trio = TeamGame<TrioTeam> & {
  /** Whether the captains of the other teams may bet on each turn. */
  betting: boolean
  /** What the teams start with, what the words pay and how much may be staked. */
  coins: TrioCoins
  /** The bets on the turn being played, by team; a missing one is no bet. Placed before the turn, settled when it is confirmed. */
  bets: (Bet | null)[]
  /** Cards waiting to be played, one a turn. */
  cards: TrioCard[]
  /** The card of the turn being played or reviewed; its words are the turn's `played`, in order. */
  card: TrioCard | null
}

const blank = (color: number): TrioTeam => ({ ...newTeam(color), captain: null })

export const initialTrio: Trio = {
  ...initialTeamGame,
  teams: [blank(0), blank(1)],
  seconds: DEFAULTS.trio.seconds,
  betting: DEFAULTS.trio.betting,
  coins: DEFAULTS.trio.coins,
  bets: [],
  cards: [],
  card: null,
}

export type TrioAction =
  | TeamAction
  /** Picks a member as the captain, or, picked already, lets the game pick one. */
  | { type: "setCaptain"; team: number; member: number }
  | { type: "setBetting"; betting: boolean }
  | { type: "setCoins"; coins: Partial<TrioCoins> }
  | { type: "resetCoins" }
  | { type: "bet"; team: number; bet: Bet | null }
  | { type: "addTrioCards"; cards: TrioCard[] }

const CAPTAIN_SALT = 0x68e31da4

/** A team's captain, picked by the game when the players have not. */
export const drawnCaptain = (members: number, seed: number, team: number) => below(randoms(teamSeed(seed ^ CAPTAIN_SALT, team)), members)

/** What the game is played with, as the server records it. */
export const trioSettings = ({ seconds, betting, coins }: Trio): TrioSettings => ({ seconds, betting, coins })

/** The methods of the words of the turn on play, or before it of the next card, in the order they are given. */
export const methods = (game: Pick<Trio, "card" | "cards">): Method[] => (game.card ?? game.cards[0])?.words.map((w) => w.method) ?? []

/** Which of the words of a turn were guessed, in order. */
export const hitsOf = (turn: Turn) => turn.played.map((p) => p.outcome === "hit")

/** The bets on a turn, each with what it brings so far, in the order of the teams. */
export function betResults(game: Trio, turn: Turn): { team: number; bet: Bet; coins: number }[] {
  const guessed = hitsOf(turn).filter(Boolean).length
  const { team: playing } = onTurn(game)
  return game.teams.flatMap((t, team) => {
    const bet = game.bets[team] ?? null
    return !bet || team === playing ? [] : [{ team, bet, coins: betCoins(bet, guessed, t.points) }]
  })
}

/** What a confirmed turn brings each team, as `./trio-rules` says. */
const settle = (game: Trio, turn: Turn) => {
  const { team } = onTurn(game)
  return settleTurn(game.teams.map((t) => t.points), team, hitsOf(turn), game.teams.map((_, i) => (i === team ? null : game.bets[i] ?? null)), game.coins)
}

export function trioReducer(game: Trio, action: TrioAction): Trio {
  const { teams, turn, cards } = game
  switch (action.type) {
    case "setCaptain": {
      const team = teams[action.team]
      if (game.screen !== "setup" || !team || action.member >= team.members.length) return game
      const captain = team.captain === action.member ? null : action.member
      return { ...game, teams: teams.map((t, i) => (i === action.team ? { ...t, captain } : t)) }
    }
    case "setBetting":
      return game.screen === "setup" ? { ...game, betting: action.betting } : game
    case "setCoins":
      return game.screen === "setup" ? { ...game, coins: complete("trio", { coins: { ...game.coins, ...action.coins } }).coins } : game
    case "resetCoins":
      return game.screen === "setup" ? { ...game, coins: reset("trio").coins } : game
    case "setSeconds":
      return { ...game, seconds: clamp(SPEC.trio.seconds, action.seconds) }
    case "bet": {
      const team = teams[action.team]
      if (game.screen !== "ready" || !game.betting || !team || action.team === onTurn(game).team) return game
      const bet = placedBet(action.bet, team.points, game.coins)
      return { ...game, bets: teams.map((_, i) => (i === action.team ? bet : game.bets[i] ?? null)) }
    }
    case "removeMember": {
      const next = teamsReducer(game, action, blank, settle)
      const team = next.teams[action.team]
      if (!team || team.members.length === teams[action.team].members.length) return game
      // The captain stays the same person: gone with the member, or one place up when someone above leaves.
      const { captain } = team
      const moved = captain === null || captain === action.member ? null : captain > action.member ? captain - 1 : captain
      return { ...next, teams: next.teams.map((t, i) => (i === action.team ? { ...t, captain: moved } : t)) }
    }
    case "startGame": {
      const next = teamsReducer(game, action, blank, settle)
      const picked = (t: TrioTeam) => t.captain !== null && t.captain >= 0 && t.captain < t.members.length
      return {
        ...next,
        teams: next.teams.map((t, i) => ({ ...t, points: game.coins.start, captain: picked(t) ? t.captain : drawnCaptain(t.members.length, action.seed, i) })),
        bets: [],
      }
    }
    case "addTrioCards": {
      const known = new Set([...cards, ...(game.card ? [game.card] : [])].map((c) => c.id))
      return { ...game, cards: [...cards, ...action.cards.filter((c) => !known.has(c.id) && c.words.length)] }
    }
    case "toggleCategory":
      // The cards left from the last game may be of a category that is no longer chosen.
      return { ...teamsReducer(game, action, blank, settle), cards: [] }
    // The words of a turn are on the screen together, each guessed or not until the review.
    case "startTurn": {
      const [card, ...rest] = cards
      if (game.screen !== "ready" || !card) return game
      const played = card.words.map((w) => ({ card: { id: w.id, text: w.text, forbidden: [] }, outcome: "skip" as const }))
      return { ...game, screen: "turn", cards: rest, card, turn: { played, elapsed: 0, runningSince: action.now } }
    }
    case "play":
    case "addCards":
      return game
    case "correct":
      if (game.screen !== "turn" && game.screen !== "review") return game
      if (!turn || !turn.played[action.index] || (action.outcome !== "hit" && action.outcome !== "skip")) return game
      return { ...game, turn: { ...turn, played: turn.played.map((p, i) => (i === action.index ? { ...p, outcome: action.outcome } : p)) } }
    case "endTurn":
      return game.screen === "turn" && turn ? { ...game, screen: "review", turn: stopped(turn, action.now) } : game
    case "confirm": {
      const next = teamsReducer(game, action, blank, settle)
      return next === game ? game : { ...next, bets: [], card: null }
    }
    case "finish":
    case "reset":
      return { ...teamsReducer(game, action, blank, settle), bets: [], card: null }
    default:
      return teamsReducer(game, action, blank, settle)
  }
}

const KEY = "trio-v1"

export const saveTrio = (game: Trio) => saveTeamGame(KEY, game)

export function loadTrio(): Trio {
  const game = loadTeamGame([KEY], initialTrio, (game) => ({ ...trioReducer(game, { type: "reset" }), cards: [] }),
    (saved) => typeof saved.seed === "number" && typeof saved.betting === "boolean" && Array.isArray(saved.bets) && Array.isArray(saved.cards))
  // A game saved before the coins were a setting plays with the defaults.
  const { seconds, coins } = complete("trio", game)
  return { ...game, seconds, coins }
}

/** For the next person who signs in: no game and no cards. The names of the teams and the settings may stay. */
export function forgetTrio(): void {
  const game = loadTrio()
  if (game.key) queueFinish(game.key)
  saveTrio({ ...trioReducer(game, { type: "reset" }), deck: [], cards: [] })
}
