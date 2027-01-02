/** The rules of the game, free of React and of the network. */
import type { Category, DrawnWord, Rating } from "./api"
import { DEFAULTS, type ImposterPoints, type ImposterSettings, SPEC, clamp, reset } from "./game-settings"
import { type Ballot, type ReasonKey, type Vote, type Winner, canGuess, leaders, roundWinner, scoreRound, seatsIn } from "./scoring"

export const MIN_PLAYERS = 3
export const MAX_PLAYERS = 12
export const MIN_MINUTES = SPEC.imposter.timer.min
export const MAX_MINUTES = SPEC.imposter.timer.max

export type Screen = "home" | "setup" | "pass" | "discuss" | "vote" | "result" | "guess" | "board" | "final"
export type Player = { name: string; color: number; points: number }

/** The opinion on a round's word and hint; `sent` once the server has this rating and comment. */
export type Feedback = { rating: Rating; comment: string; sent: boolean }

export type Round = {
  word: DrawnWord
  imposters: number[]
  /** The finished ballots; each put one player out. */
  ballots: Ballot[]
  /** The votes of the ballot in progress. */
  votes: Vote[]
  turn: number
  /** Discussion time so far; `runningSince` is set while the clock runs. */
  elapsed: number
  runningSince: number | null
  winner: Winner | null
  /** Whether the only impostor, once caught, guessed the word. */
  guessed: boolean | null
  /** This round's points by seat; empty until the round is scored. */
  gained: number[]
  /** The group skipped the round: no winner, no points, and it is not sent to the server. */
  skipped?: boolean
  feedback?: Feedback
}

export type Game = {
  screen: Screen
  players: Player[]
  imposters: number
  hint: boolean
  /** Whether each discussion is limited to `minutes`; those are kept while it is off. */
  timed: boolean
  minutes: number
  /** What each reason of docs/scoring.md is worth in this game's rounds. */
  points: ImposterPoints
  /** Chosen category ids; `null` until the player has chosen, see `selectedCategories`. */
  categories: number[] | null
  /** Names this game on the server; `null` for a game saved before it existed. */
  key: string | null
  rounds: number
  round: Round | null
}

export const initialGame: Game = {
  screen: "home",
  players: [0, 1, 2, 3].map((color) => ({ name: "", color, points: 0 })),
  imposters: DEFAULTS.imposter.imposters,
  hint: DEFAULTS.imposter.hints,
  timed: DEFAULTS.imposter.timer !== null,
  minutes: DEFAULTS.imposter.timer ?? 5,
  points: DEFAULTS.imposter.points,
  categories: null,
  key: null,
  rounds: 0,
  round: null,
}

export type Action =
  | { type: "restore"; game: Game }
  | { type: "show"; screen: Screen }
  | { type: "addPlayer" }
  | { type: "removePlayer"; index: number }
  | { type: "rename"; index: number; name: string }
  | { type: "setImposters"; count: number }
  | { type: "toggleHint" }
  | { type: "toggleTimed" }
  | { type: "setMinutes"; minutes: number }
  | { type: "setPoints"; reason: ReasonKey; points: number }
  | { type: "resetPoints" }
  | { type: "toggleCategory"; id: number; available: Category[] }
  | { type: "startRound"; word: DrawnWord; imposters: number[]; newGame: boolean; gameKey?: string }
  | { type: "nextTurn"; now: number }
  | { type: "pauseClock"; now: number }
  | { type: "discuss"; now: number }
  | { type: "vote"; now: number }
  | ({ type: "castVote" } & Vote)
  /** The group's choice among the tied players. */
  | { type: "eject"; seat: number }
  | { type: "guess"; guessed: boolean }
  | { type: "skip"; now: number }
  | { type: "feedback"; roundId: string; feedback: Feedback }
  | { type: "reset" }

/** The name of the player at index `i` until they type their own. */
export const defaultName = (i: number) => `Igrač ${i + 1}`

export const playerName = (players: Player[], i: number) => players[i].name.trim() || defaultName(i)

export const maxImposters = (players: number) => Math.max(1, Math.min(SPEC.imposter.imposters.max, Math.floor((players - 1) / 2)))

/** What the game is played with, as the server records it. */
export const imposterSettings = (game: Game): ImposterSettings => ({
  imposters: game.imposters,
  hints: game.hint,
  timer: game.timed ? game.minutes : null,
  points: game.points,
})

/** Whose turn it is to vote, in seat order; `null` when everyone still in has voted. */
export function nextVoter(players: number, round: Round): number | null {
  return seatsIn(players, round.ballots).find((seat) => !round.votes.some((v) => v.voter === seat)) ?? null
}

/** A finished round whose points have been given. */
export const isScored = (round: Round) => round.gained.length > 0

export const elapsedMs = (r: Round, now: number) =>
  r.elapsed + (r.runningSince === null ? 0 : Math.max(0, now - r.runningSince))

/** Discussion time left, or null when playing without a time limit. */
export const remainingMs = (game: Game, r: Round, now: number) =>
  game.timed ? Math.max(0, game.minutes * 60_000 - elapsedMs(r, now)) : null

/** The saved choice, or null when there is none or every category in it has been deleted. */
function savedChoice(chosen: number[] | null, available: Category[]): number[] | null {
  const allGone = !!chosen?.length && !available.some((c) => chosen.includes(c.id))
  return allGone ? null : chosen
}

/**
 * The ids in play: the player's choice, or the first two open categories while there is none.
 * Ids that are gone or closed are left out.
 */
export function selectedCategories(chosen: number[] | null, available: Category[]): number[] {
  const open = available.filter((c) => c.access === "open").map((c) => c.id)
  const saved = savedChoice(chosen, available)
  return saved === null ? open.slice(0, 2) : saved.filter((id) => open.includes(id))
}

export const toggled = (ids: number[], id: number) => (ids.includes(id) ? ids.filter((c) => c !== id) : [...ids, id])

export function duplicateName(players: Player[]): string | null {
  const names = new Set<string>()
  for (let i = 0; i < players.length; i++) {
    const name = playerName(players, i)
    const key = name.toLocaleLowerCase("hr")
    if (names.has(key)) return name
    names.add(key)
  }
  return null
}

/**
 * The hint of the impostor in seat `seat`. Each gets a different one while there are enough.
 * The server sends them in a random order, so no seat is favoured.
 */
export function imposterHint(round: Round, seat: number): string | undefined {
  const k = round.imposters.indexOf(seat)
  return k < 0 ? undefined : round.word.hints[k % round.word.hints.length]
}

/** The hints the impostors of this round were shown, each once; none when playing without hints. */
export function shownHints(game: Game, round: Round): string[] {
  if (!game.hint) return []
  return [...new Set(round.imposters.map((seat) => imposterHint(round, seat)).filter((h) => h !== undefined))]
}

function randomBelow(n: number): number {
  // Drop the uneven tail of the range so every player is equally likely.
  const limit = Math.floor(2 ** 32 / n) * n
  const box = new Uint32Array(1)
  do crypto.getRandomValues(box)
  while (box[0] >= limit)
  return box[0] % n
}

/** A random UUID. `crypto.randomUUID` is missing on plain-http LAN addresses. */
export function newGameKey(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-")
}

export function pickImposters(players: number, count: number): number[] {
  const pool = Array.from({ length: players }, (_, i) => i)
  const picked: number[] = []
  for (let i = 0; i < Math.min(count, maxImposters(players)); i++) {
    picked.push(pool.splice(randomBelow(pool.length), 1)[0])
  }
  return picked.sort((a, b) => a - b)
}

const withPlayers = (game: Game, players: Player[]): Game => ({
  ...game,
  players,
  imposters: Math.min(game.imposters, maxImposters(players.length)),
})

const withRound = (game: Game, patch: Partial<Round>, screen = game.screen): Game =>
  game.round ? { ...game, screen, round: { ...game.round, ...patch } } : game

const stopped = (r: Round, now: number) => ({ elapsed: elapsedMs(r, now), runningSince: null })

/** Gives the points of a finished round. */
function score(game: Game, round: Round, screen: Screen): Game {
  const { imposters, ballots, guessed } = round
  const { points, winner } = scoreRound({ players: game.players.length, imposters, ballots, guessed }, game.points)
  return {
    ...game,
    screen,
    rounds: game.rounds + 1,
    players: game.players.map((p, i) => ({ ...p, points: p.points + points[i] })),
    round: { ...round, winner, gained: points },
  }
}

/** Closes the ballot: `seat` is out. A round that is over is scored, unless the word is still to be guessed. */
function putOut(game: Game, round: Round, seat: number): Game {
  const ballots = [...round.ballots, { votes: round.votes, out: seat }]
  const players = game.players.length
  const winner = roundWinner(players, round.imposters, ballots)
  // With a time limit, the discussion after each ballot gets the full time again.
  const elapsed = game.timed ? 0 : round.elapsed
  const judged = { ...round, ballots, votes: [], winner, elapsed }
  if (winner && !canGuess(players, round.imposters, ballots)) return score(game, judged, "result")
  return { ...game, screen: "result", round: judged }
}

function castVote(game: Game, { voter, target }: Vote): Game {
  const { round } = game
  const players = game.players.length
  if (!round || round.winner || game.screen !== "vote" || voter !== nextVoter(players, round)) return game
  if (target === voter || !seatsIn(players, round.ballots).includes(target)) return game

  const voted = { ...round, votes: [...round.votes, { voter, target }] }
  const top = leaders(players, voted.votes)
  if (nextVoter(players, voted) === null && top.length === 1) return putOut(game, voted, top[0])
  return { ...game, round: voted }
}

export function reducer(game: Game, action: Action): Game {
  const { players, round } = game
  switch (action.type) {
    case "restore":
      return action.game
    case "show":
      return { ...game, screen: action.screen }
    case "addPlayer": {
      if (players.length >= MAX_PLAYERS) return game
      let color = 0
      while (players.some((p) => p.color === color)) color++
      return withPlayers(game, [...players, { name: "", color, points: 0 }])
    }
    case "removePlayer":
      if (players.length <= MIN_PLAYERS) return game
      return withPlayers(game, players.filter((_, i) => i !== action.index))
    case "rename":
      return { ...game, players: players.map((p, i) => (i === action.index ? { ...p, name: action.name } : p)) }
    case "setImposters":
      return { ...game, imposters: Math.max(1, Math.min(maxImposters(players.length), action.count)) }
    case "toggleHint":
      return { ...game, hint: !game.hint }
    case "toggleTimed":
      return { ...game, timed: !game.timed }
    case "setMinutes":
      return { ...game, minutes: Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, action.minutes)) }
    case "setPoints":
      return { ...game, points: { ...game.points, [action.reason]: clamp(SPEC.imposter.points[action.reason], action.points) } }
    case "resetPoints":
      return { ...game, points: reset("imposter").points }
    case "toggleCategory": {
      const { id } = action
      // A saved choice is edited as it is, so a category closed only for today stays chosen.
      const chosen = savedChoice(game.categories, action.available) ?? selectedCategories(null, action.available)
      return { ...game, categories: toggled(chosen, id) }
    }
    case "startRound": {
      const { word } = action
      return {
        ...game,
        screen: "pass",
        players: action.newGame ? players.map((p) => ({ ...p, points: 0 })) : players,
        key: action.newGame ? (action.gameKey ?? null) : game.key,
        rounds: action.newGame ? 0 : game.rounds,
        round: {
          word,
          imposters: action.imposters,
          ballots: [],
          votes: [],
          turn: 0,
          elapsed: 0,
          runningSince: null,
          winner: null,
          guessed: null,
          gained: [],
        },
      }
    }
    case "nextTurn":
      if (!round) return game
      return round.turn < players.length - 1
        ? withRound(game, { turn: round.turn + 1 })
        : withRound(game, { runningSince: action.now }, "discuss")
    case "pauseClock":
      return round ? withRound(game, stopped(round, action.now)) : game
    case "discuss":
      return withRound(game, { runningSince: round?.runningSince ?? action.now, votes: [] }, "discuss")
    case "vote":
      return round && !round.winner ? withRound(game, { ...stopped(round, action.now), votes: [] }, "vote") : game
    case "castVote":
      return castVote(game, action)
    case "eject": {
      if (!round || round.winner || game.screen !== "vote" || nextVoter(players.length, round) !== null) return game
      return leaders(players.length, round.votes).includes(action.seat) ? putOut(game, round, action.seat) : game
    }
    case "guess": {
      if (!round || isScored(round) || !canGuess(players.length, round.imposters, round.ballots)) return game
      return score(game, { ...round, guessed: action.guessed }, "board")
    }
    case "skip":
      if (!round || round.winner || !["discuss", "result"].includes(game.screen)) return game
      return withRound(game, { ...stopped(round, action.now), skipped: true }, "board")
    case "feedback":
      // An answer can arrive after the next round has started.
      return round?.word.round_id === action.roundId ? withRound(game, { feedback: action.feedback }) : game
    case "reset":
      return { ...game, screen: "setup", players: players.map((p) => ({ ...p, points: 0 })), key: null, rounds: 0, round: null }
  }
}
