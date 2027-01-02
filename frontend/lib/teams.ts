/**
 * What the team games share, free of React and of the network: teams on one phone, turns against the clock,
 * a deck of cards, a fair random order and the points. Pogađaj and Sveta Trojka add their own rules around it.
 */
import type { Card, Category } from "./api"
import { defaultName, selectedCategories, toggled } from "./game"
import { DEFAULTS, type GuessPoints, type Range, SPEC, clamp } from "./game-settings"
import { queueFinish } from "./outbox"

export const MIN_TEAMS = 2
export const MAX_TEAMS = 6
/** One explains, at least one guesses. */
export const MIN_MEMBERS = 2
export const MAX_MEMBERS = 8
/** The length of a turn, unless the game has its own. */
export const SECONDS: Range = SPEC.guess.seconds
/** More cards are fetched when fewer than this are left, so that a turn does not wait for the network. */
export const LOW_DECK = 12
export const DECK_BATCH = 20

export type Screen = "setup" | "ready" | "turn" | "review" | "final"
export type Team = { name: string; color: number; members: string[]; points: number }
export type Outcome = "hit" | "forbidden" | "skip"
export type Played = { card: Card; outcome: Outcome }

export type Turn = {
  played: Played[]
  /** Time so far; `runningSince` is set while the clock runs. */
  elapsed: number
  runningSince: number | null
}

export type TeamGame<T extends Team = Team> = {
  screen: Screen
  teams: T[]
  seconds: number
  /** Whether every card comes with five words that may not be said. Only Pogađaj can switch it on. */
  forbidden: boolean
  /** Chosen category ids; `null` until the player has chosen. */
  categories: number[] | null
  /** Cards waiting to be played; the first is on the screen during a turn. */
  deck: Card[]
  /** Finished turns of this game. Whose turn it is follows from it and from `seed`. */
  turns: number
  /** Drawn when the game starts; the team that begins and the order of the explainers follow from it. */
  seed: number
  /** Names the game on the server from its start; `null` between games and for a game saved before it existed. */
  key: string | null
  turn: Turn | null
}

export const newTeam = (color: number): Team => ({ name: "", color, members: ["", ""], points: 0 })

export const initialTeamGame: TeamGame = {
  screen: "setup",
  teams: [newTeam(0), newTeam(1)],
  seconds: DEFAULTS.guess.seconds,
  forbidden: DEFAULTS.guess.forbidden,
  categories: null,
  deck: [],
  turns: 0,
  seed: 0,
  key: null,
  turn: null,
}

export type TeamAction =
  | { type: "addTeam" }
  | { type: "removeTeam"; team: number }
  | { type: "renameTeam"; team: number; name: string }
  | { type: "addMember"; team: number }
  | { type: "removeMember"; team: number; member: number }
  | { type: "renameMember"; team: number; member: number; name: string }
  | { type: "setSeconds"; seconds: number }
  | { type: "toggleCategory"; id: number; available: Category[] }
  /** `forbidden` is what the cards were drawn with, so that a late answer to an earlier setting is dropped. */
  | { type: "addCards"; cards: Card[]; forbidden: boolean }
  /** `seed` is random and `key` new, both made by the caller. */
  | { type: "startGame"; seed: number; key?: string }
  | { type: "startTurn"; now: number }
  /** `card` is the one that was on the screen, so that a late tap does not judge the next one. */
  | { type: "play"; card: number; outcome: Outcome }
  | { type: "pause"; now: number }
  | { type: "resume"; now: number }
  | { type: "endTurn"; now: number }
  /** Corrects a card after the turn. */
  | { type: "correct"; index: number; outcome: Outcome }
  | { type: "confirm" }
  /** Corrects the points of a team between turns, or at the end. */
  | { type: "adjust"; team: number; by: number }
  | { type: "finish" }
  | { type: "reset" }

export const teamName = (teams: Team[], i: number) => teams[i].name.trim() || `Ekipa ${i + 1}`
export const memberName = (team: Team, i: number) => team.members[i].trim() || defaultName(i)

/** What each outcome of a word brings, unless the game says otherwise. */
export const POINTS: GuessPoints = DEFAULTS.guess.points

/** The outcomes a card can have, in the order a tap on the review screen goes through them. */
export const outcomes = (forbidden: boolean): Outcome[] => (forbidden ? ["hit", "forbidden", "skip"] : ["hit", "skip"])

export function nextOutcome(forbidden: boolean, outcome: Outcome): Outcome {
  const all = outcomes(forbidden)
  return all[(all.indexOf(outcome) + 1) % all.length]
}

export const turnPoints = (turn: Turn, points: GuessPoints = POINTS) => turn.played.reduce((sum, { outcome }) => sum + points[outcome], 0)
export const turnHits = (turn: Turn) => turn.played.filter((p) => p.outcome === "hit").length

/** Numbers from 0 to 1, the same ones for the same seed (mulberry32). */
export function randoms(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const below = (random: () => number, n: number) => Math.floor(random() * n)
const swap = (list: number[], i: number, j: number) => {
  [list[i], list[j]] = [list[j], list[i]]
}

/** Numbers of their own for each team, so that one team's order does not depend on the others. */
export const teamSeed = (seed: number, team: number) => seed + Math.imul(team + 1, 0x9e3779b9)

/**
 * The `nth` pick, from 0, out of `count` things. Each comes once in a random order before any comes again,
 * and the order is drawn anew each time, never with the same one twice in a row.
 */
export function fairPick(count: number, seed: number, nth: number): number {
  const random = randoms(seed)
  let order: number[] = []
  for (let cycle = 0; cycle <= Math.floor(nth / count); cycle++) {
    const last = order.at(-1)
    order = Array.from({ length: count }, (_, i) => i)
    for (let i = count - 1; i > 0; i--) swap(order, i, below(random, i + 1))
    if (count > 1 && order[0] === last) swap(order, 0, 1 + below(random, count - 1))
  }
  return order[nth % count]
}

/** The team that begins. */
export const firstTeam = ({ teams, seed }: Pick<TeamGame, "teams" | "seed">) => below(randoms(seed), teams.length)

/** The member who explains in a team's `nth` turn, from 0: everybody once before anybody again. */
export const explainer = (members: number, seed: number, team: number, nth: number) => fairPick(members, teamSeed(seed, team), nth)

/** How many turns a team has finished before the game's `turns`-th one. */
export const nthTurn = ({ teams, turns }: Pick<TeamGame, "teams" | "turns">) => Math.floor(turns / teams.length)

/** The team on turn and its member who explains. Teams alternate in a fixed order from a random one. */
export function onTurn(game: Pick<TeamGame, "teams" | "turns" | "seed">): { team: number; member: number } {
  const { teams, turns, seed } = game
  const team = (firstTeam(game) + turns) % teams.length
  return { team, member: explainer(teams[team].members.length, seed, team, nthTurn(game)) }
}

/** The circle being played, from 1. In each, every team has one turn. */
export const circle = (game: Pick<TeamGame, "teams" | "turns">) => nthTurn(game) + 1

/** Whether every team has had as many turns. */
export const isCircleDone = ({ teams, turns }: Pick<TeamGame, "teams" | "turns">) => turns % teams.length === 0

const elapsedMs = (turn: Turn, now: number) =>
  turn.elapsed + (turn.runningSince === null ? 0 : Math.max(0, now - turn.runningSince))

export const remainingMs = (game: Pick<TeamGame, "seconds">, turn: Turn, now: number) =>
  Math.max(0, game.seconds * 1000 - elapsedMs(turn, now))

export const stopped = (turn: Turn, now: number): Turn => ({ ...turn, elapsed: elapsedMs(turn, now), runningSince: null })

/** The teams with the most points. */
export function leadingTeams(teams: Team[]): number[] {
  const top = Math.max(...teams.map((t) => t.points))
  return teams.map((_, i) => i).filter((i) => teams[i].points === top)
}

/** What is wrong with the names, or null. */
export function nameProblem(teams: Team[]): string | null {
  const repeated = (names: string[]) => {
    const keys = names.map((name) => name.toLocaleLowerCase("hr"))
    return names.find((_, i) => keys.indexOf(keys[i]) !== i)
  }
  const team = repeated(teams.map((_, i) => teamName(teams, i)))
  if (team) return `Dvije ekipe zovu se ${team}. Promijeni jedno ime.`
  for (let i = 0; i < teams.length; i++) {
    const member = repeated(teams[i].members.map((_, j) => memberName(teams[i], j)))
    if (member) return `${teamName(teams, i)}: dva igrača zovu se ${member}. Promijeni jedno ime.`
  }
  return null
}

/** What a confirmed turn brings each team, in the order of the teams. */
export type Settle<G> = (game: G, turn: Turn) => number[]

/** A point a word: only the team on turn scores. */
export const wordPoints: Settle<TeamGame<Team>> = (game, turn) => {
  const { team } = onTurn(game)
  return game.teams.map((_, i) => (i === team ? turnPoints(turn) : 0))
}

/**
 * The rules every team game shares. `blank` makes the team that "addTeam" adds; `settle` scores a confirmed turn.
 * The games handle their own actions, and what they add to these, around it.
 */
export function teamsReducer<G extends TeamGame<T>, T extends Team>(
  game: G,
  action: TeamAction,
  blank: (color: number) => T,
  settle: Settle<G> = wordPoints,
): G {
  const { teams, turn, deck } = game
  const withTeam = (index: number, change: (team: T) => T): G => ({
    ...game,
    teams: teams.map((t, i) => (i === index ? change(t) : t)),
  })
  const withoutPoints = () => teams.map((t) => ({ ...t, points: 0 }))
  const allowed = (outcome: Outcome) => outcomes(game.forbidden).includes(outcome)
  switch (action.type) {
    case "addTeam": {
      if (teams.length >= MAX_TEAMS) return game
      let color = 0
      while (teams.some((t) => t.color === color)) color++
      return { ...game, teams: [...teams, blank(color)] }
    }
    case "removeTeam":
      return teams.length <= MIN_TEAMS ? game : { ...game, teams: teams.filter((_, i) => i !== action.team) }
    case "renameTeam":
      return withTeam(action.team, (t) => ({ ...t, name: action.name }))
    case "addMember":
      return withTeam(action.team, (t) => (t.members.length >= MAX_MEMBERS ? t : { ...t, members: [...t.members, ""] }))
    case "removeMember":
      return withTeam(action.team, (t) =>
        t.members.length <= MIN_MEMBERS ? t : { ...t, members: t.members.filter((_, i) => i !== action.member) })
    case "renameMember":
      return withTeam(action.team, (t) => ({ ...t, members: t.members.map((m, i) => (i === action.member ? action.name : m)) }))
    case "setSeconds":
      return { ...game, seconds: clamp(SECONDS, action.seconds) }
    case "toggleCategory": {
      const gone = !!game.categories?.length && !action.available.some((c) => game.categories!.includes(c.id))
      const chosen = gone || !game.categories ? selectedCategories(null, action.available) : game.categories
      // The cards left from the last game may be of a category that is no longer chosen.
      return { ...game, categories: toggled(chosen, action.id), deck: [] }
    }
    case "addCards": {
      if (action.forbidden !== game.forbidden) return game
      const known = new Set([...deck, ...(turn?.played.map((p) => p.card) ?? [])].map((c) => c.id))
      return { ...game, deck: [...deck, ...action.cards.filter((c) => !known.has(c.id))] }
    }
    case "startGame":
      return { ...game, screen: "ready", teams: withoutPoints(), turns: 0, seed: action.seed, key: action.key ?? null, turn: null }
    case "startTurn":
      if (game.screen !== "ready" || !deck.length) return game
      return { ...game, screen: "turn", turn: { played: [], elapsed: 0, runningSince: action.now } }
    case "play": {
      const [card, ...rest] = deck
      if (game.screen !== "turn" || !turn || turn.runningSince === null || card?.id !== action.card || !allowed(action.outcome)) return game
      return { ...game, deck: rest, turn: { ...turn, played: [...turn.played, { card, outcome: action.outcome }] } }
    }
    case "pause":
      return game.screen === "turn" && turn ? { ...game, turn: stopped(turn, action.now) } : game
    case "resume":
      if (game.screen !== "turn" || !turn || turn.runningSince !== null) return game
      return { ...game, turn: { ...turn, runningSince: action.now } }
    case "endTurn": {
      if (game.screen !== "turn" || !turn) return game
      // The word that was on the screen counts as not guessed until it is corrected.
      const [card, ...rest] = deck
      const played: Played[] = card ? [...turn.played, { card, outcome: "skip" }] : turn.played
      return { ...game, screen: "review", deck: rest, turn: { ...stopped(turn, action.now), played } }
    }
    case "correct":
      if (game.screen !== "review" || !turn || !allowed(action.outcome)) return game
      return { ...game, turn: { ...turn, played: turn.played.map((p, i) => (i === action.index ? { ...p, outcome: action.outcome } : p)) } }
    case "confirm": {
      if (game.screen !== "review" || !turn) return game
      const won = settle(game, turn)
      return { ...game, teams: teams.map((t, i) => ({ ...t, points: t.points + (won[i] ?? 0) })), screen: "ready", turns: game.turns + 1, turn: null }
    }
    case "adjust":
      if (game.screen !== "ready" && game.screen !== "final") return game
      return withTeam(action.team, (t) => ({ ...t, points: t.points + action.by }))
    case "finish":
      // A turn in progress does not count. Without a finished one there is no standing to show.
      return game.turns ? { ...game, screen: "final", key: null, turn: null } : teamsReducer(game, { type: "reset" }, blank, settle)
    case "reset":
      return { ...game, screen: "setup", teams: withoutPoints(), turns: 0, key: null, turn: null }
  }
}

/** A game this recent continues where it was; after that only teams and settings are kept. */
const RESUME_MS = 3 * 60 * 60 * 1000

export function saveTeamGame(key: string, game: TeamGame<Team>): void {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), game }))
  } catch {
    // Private mode or full storage: the game still works, it just isn't remembered.
  }
}

/**
 * The saved game, from `keys[0]` or else from where it was kept before, newest first; those are read once and removed.
 * A game that is too old, or that `current` does not accept as saved, starts over with its teams and settings.
 */
export function loadTeamGame<G extends TeamGame<Team>>(
  keys: string[],
  initial: G,
  reset: (game: G) => G,
  current: (saved: Record<string, unknown>) => boolean,
): G {
  try {
    const [key, ...older] = keys
    const old = older.map((k) => {
      const value = localStorage.getItem(k)
      localStorage.removeItem(k)
      return value
    }).find((value) => value !== null)
    const saved = JSON.parse(localStorage.getItem(key) ?? old ?? "null")
    if (!(saved?.game?.teams?.length >= MIN_TEAMS)) return initial
    const game: G = { ...initial, ...saved.game }
    if (!current(saved.game) || Date.now() - saved.savedAt >= RESUME_MS) {
      // Too old to continue: the game is over.
      if (game.key) queueFinish(game.key)
      return { ...reset(game), deck: [] }
    }
    // A turn cut off by a reload waits, paused, and does not lose the time in between.
    return game.turn ? { ...game, turn: stopped(game.turn, saved.savedAt) } : game
  } catch {
    return initial
  }
}
