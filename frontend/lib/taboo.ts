/** The rules of Taboo, free of React and of the network. Played on one phone, in teams. */
import type { Category, TabooCard } from "./api"
import { defaultName, selectedCategories, toggled } from "./game"

export const MIN_TEAMS = 2
export const MAX_TEAMS = 6
/** One explains, at least one guesses. */
export const MIN_MEMBERS = 2
export const MAX_MEMBERS = 8
export const SECONDS = { min: 30, max: 180, step: 15 }
export const TARGET = { min: 10, max: 100, step: 5 }
export const SKIPS = { min: 0, max: 10, step: 1 }
/** More cards are fetched when fewer than this are left, so that a turn does not wait for the network. */
export const LOW_DECK = 12
export const DECK_BATCH = 20

export type Screen = "setup" | "ready" | "turn" | "review" | "final"
export type Team = { name: string; color: number; members: string[]; points: number }
export type Outcome = "hit" | "taboo" | "skip"
export type Played = { card: TabooCard; outcome: Outcome }

export type Turn = {
  played: Played[]
  /** Time so far; `runningSince` is set while the clock runs. */
  elapsed: number
  runningSince: number | null
}

export type Taboo = {
  screen: Screen
  teams: Team[]
  seconds: number
  target: number
  /** How many words may be skipped in one turn. */
  skips: number
  /** Chosen category ids; `null` until the player has chosen. */
  categories: number[] | null
  /** Cards waiting to be played; the first is on the screen during a turn. */
  deck: TabooCard[]
  /** Finished turns of this game. Whose turn it is follows from it. */
  turns: number
  turn: Turn | null
}

const newTeam = (color: number): Team => ({ name: "", color, members: ["", ""], points: 0 })

export const initialTaboo: Taboo = {
  screen: "setup",
  teams: [newTeam(0), newTeam(1)],
  seconds: 60,
  target: 30,
  skips: 3,
  categories: null,
  deck: [],
  turns: 0,
  turn: null,
}

export type TabooAction =
  | { type: "addTeam" }
  | { type: "removeTeam"; team: number }
  | { type: "renameTeam"; team: number; name: string }
  | { type: "addMember"; team: number }
  | { type: "removeMember"; team: number; member: number }
  | { type: "renameMember"; team: number; member: number; name: string }
  | { type: "set"; setting: "seconds" | "target" | "skips"; value: number }
  | { type: "toggleCategory"; id: number; available: Category[] }
  | { type: "addCards"; cards: TabooCard[] }
  | { type: "startGame" }
  | { type: "startTurn"; now: number }
  /** `card` is the one that was on the screen, so that a late tap does not judge the next one. */
  | { type: "play"; card: number; outcome: Outcome }
  | { type: "pause"; now: number }
  | { type: "resume"; now: number }
  | { type: "endTurn"; now: number }
  /** Corrects a card after the turn. */
  | { type: "correct"; index: number; outcome: Outcome }
  | { type: "confirm" }
  | { type: "finish" }
  | { type: "reset" }

export const teamName = (teams: Team[], i: number) => teams[i].name.trim() || `Ekipa ${i + 1}`
export const memberName = (team: Team, i: number) => team.members[i].trim() || defaultName(i)

export const POINTS: Record<Outcome, number> = { hit: 1, taboo: -1, skip: 0 }
export const NEXT_OUTCOME: Record<Outcome, Outcome> = { hit: "taboo", taboo: "skip", skip: "hit" }

export const turnPoints = (turn: Turn) => turn.played.reduce((sum, { outcome }) => sum + POINTS[outcome], 0)

/** The team on turn and its member who explains. Teams alternate, and so do the members of each. */
export function onTurn({ teams, turns }: Pick<Taboo, "teams" | "turns">): { team: number; member: number } {
  const team = turns % teams.length
  return { team, member: Math.floor(turns / teams.length) % teams[team].members.length }
}

export const skipsLeft = (game: Taboo, turn: Turn) =>
  Math.max(0, game.skips - turn.played.filter((p) => p.outcome === "skip").length)

const elapsedMs = (turn: Turn, now: number) =>
  turn.elapsed + (turn.runningSince === null ? 0 : Math.max(0, now - turn.runningSince))

export const remainingMs = (game: Taboo, turn: Turn, now: number) =>
  Math.max(0, game.seconds * 1000 - elapsedMs(turn, now))

export const stopped = (turn: Turn, now: number): Turn => ({ ...turn, elapsed: elapsedMs(turn, now), runningSince: null })

/** The teams with the most points. */
export function leadingTeams(teams: Team[]): number[] {
  const top = Math.max(...teams.map((t) => t.points))
  return teams.map((_, i) => i).filter((i) => teams[i].points === top)
}

/** Over once every team has had as many turns and one alone leads with enough points. */
export function isOver({ teams, turns, target }: Pick<Taboo, "teams" | "turns" | "target">): boolean {
  const leading = leadingTeams(teams)
  return turns > 0 && turns % teams.length === 0 && leading.length === 1 && teams[leading[0]].points >= target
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

const withoutPoints = (teams: Team[]) => teams.map((t) => ({ ...t, points: 0 }))
const clamp = (value: number, { min, max }: { min: number; max: number }) => Math.max(min, Math.min(max, value))
const LIMITS = { seconds: SECONDS, target: TARGET, skips: SKIPS }

export function tabooReducer(game: Taboo, action: TabooAction): Taboo {
  const { teams, turn, deck } = game
  const withTeam = (index: number, change: (team: Team) => Team): Taboo => ({
    ...game,
    teams: teams.map((t, i) => (i === index ? change(t) : t)),
  })
  switch (action.type) {
    case "addTeam": {
      if (teams.length >= MAX_TEAMS) return game
      let color = 0
      while (teams.some((t) => t.color === color)) color++
      return { ...game, teams: [...teams, newTeam(color)] }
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
    case "set":
      return { ...game, [action.setting]: clamp(action.value, LIMITS[action.setting]) }
    case "toggleCategory": {
      const gone = !!game.categories?.length && !action.available.some((c) => game.categories!.includes(c.id))
      const chosen = gone || !game.categories ? selectedCategories(null, action.available) : game.categories
      // The cards left from the last game may be of a category that is no longer chosen.
      return { ...game, categories: toggled(chosen, action.id), deck: [] }
    }
    case "addCards": {
      const known = new Set([...deck, ...(turn?.played.map((p) => p.card) ?? [])].map((c) => c.id))
      return { ...game, deck: [...deck, ...action.cards.filter((c) => !known.has(c.id))] }
    }
    case "startGame":
      return { ...game, screen: "ready", teams: withoutPoints(teams), turns: 0, turn: null }
    case "startTurn":
      if (game.screen !== "ready" || !deck.length) return game
      return { ...game, screen: "turn", turn: { played: [], elapsed: 0, runningSince: action.now } }
    case "play": {
      const [card, ...rest] = deck
      if (game.screen !== "turn" || !turn || turn.runningSince === null || card?.id !== action.card) return game
      if (action.outcome === "skip" && !skipsLeft(game, turn)) return game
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
      if (game.screen !== "review" || !turn) return game
      return { ...game, turn: { ...turn, played: turn.played.map((p, i) => (i === action.index ? { ...p, outcome: action.outcome } : p)) } }
    case "confirm": {
      if (game.screen !== "review" || !turn) return game
      const { team } = onTurn(game)
      const next = {
        ...withTeam(team, (t) => ({ ...t, points: t.points + turnPoints(turn) })),
        turns: game.turns + 1,
        turn: null,
      }
      return { ...next, screen: isOver(next) ? "final" : "ready" }
    }
    case "finish":
      // A turn in progress does not count. Without a finished one there is no standing to show.
      return game.turns ? { ...game, screen: "final", turn: null } : tabooReducer(game, { type: "reset" })
    case "reset":
      return { ...game, screen: "setup", teams: withoutPoints(teams), turns: 0, turn: null }
  }
}

const KEY = "taboo-v1"
/** A game this recent continues where it was; after that only teams and settings are kept. */
const RESUME_MS = 3 * 60 * 60 * 1000

export function saveTaboo(game: Taboo): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), game }))
  } catch {
    // Private mode or full storage: the game still works, it just isn't remembered.
  }
}

export function loadTaboo(): Taboo {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null")
    if (!(saved?.game?.teams?.length >= MIN_TEAMS)) return initialTaboo
    const game: Taboo = { ...initialTaboo, ...saved.game }
    if (Date.now() - saved.savedAt >= RESUME_MS) return { ...tabooReducer(game, { type: "reset" }), deck: [] }
    // A turn cut off by a reload waits, paused, and does not lose the time in between.
    return game.turn ? { ...game, turn: stopped(game.turn, saved.savedAt) } : game
  } catch {
    return initialTaboo
  }
}

/** For the next person who signs in: no game and no cards. The names of the teams may stay. */
export function forgetTaboo(): void {
  saveTaboo({ ...tabooReducer(loadTaboo(), { type: "reset" }), deck: [] })
}
