import { ApiError, NETWORK_ERROR, type Role, csrfToken } from "./api"
import { type Query, toQuery } from "./admin"

// The admin's API, as docs/manage-api.md describes it.

export type GameId = "imposter" | "guess" | "trio"
export type PerGame = Record<GameId, number>
export type Ref = { id: number; name: string }
export type Person = { id: number; email: string; name: string }
export type Page<T> = { count: number; results: T[] }
/** `initial` is used in the game, `suggested` waits for approval. */
export type ClueStatus = "initial" | "suggested"
/** Hints (Uljez) and forbidden words (Pogađaj) share one shape and one set of endpoints. */
export type ClueKind = "hints" | "forbidden"
export type Rating = "up" | "down"
/** How a word of a Sveta Trojka card is given away. */
export type TrioMethod = "explain" | "draw" | "act"

export type Meta = {
  icons: { value: string; label: string }[]
  roles: { value: Role; label: string }[]
  games: { id: GameId; name: string }[]
  methods: { value: TrioMethod; label: string }[]
}

export type Stats = {
  users: { total: number; active: number; new: number; by_role: Record<Role, number>; signed_in: number }
  words: {
    categories: number
    words: number
    active: number
    hints: Record<ClueStatus, number>
    forbidden: Record<ClueStatus, number>
    without_hint: number
    without_forbidden: number
    trio_cards: { total: number; active: number }
  }
  draws: { total: number; period: number; by_game: PerGame }
  imposter: { games: number; rounds: number; online_rounds: number; civilian_wins: number; imposter_wins: number }
  rooms: { open: number; playing: number; members: number }
  feedback: Record<Rating, number>
  /** Games started in the period, by game. */
  games: PerGame
  per_day: StatsDay[]
  top_words: { id: number; text: string; category: string; draws: number }[]
  worst_words: { id: number; text: string; category: string; up: number; down: number }[]
}
export type StatsDay = { date: string; draws: PerGame; games: PerGame; rounds: number; new_users: number; active_users: number }

// What a game was played with, as docs/game-settings.md describes it: a complete snapshot, the defaults filled in.

export type ImposterPoints = { hit: number; first: number; allCaught: number; civilOut: number; hidden: number; word: number }
export type ImposterSettings = {
  imposters: number
  hints: boolean
  /** Minutes of each discussion, or `null` for no limit. */
  timer: number | null
  points: ImposterPoints
}
export type GuessSettings = { seconds: number; forbidden: boolean; points: { hit: number; forbidden: number; skip: number } }
export type TrioSettings = {
  seconds: number
  betting: boolean
  /** `words`: the coins of the 1st, 2nd and 3rd word. */
  coins: { start: number; words: [number, number, number]; bonus: number; maxStake: number }
}
export type SettingsOf = { imposter: ImposterSettings; guess: GuessSettings; trio: TrioSettings }
export type GameSettings = SettingsOf[GameId]

export type AdminCategory = {
  id: number
  name: string
  icon: string
  required_role: Role
  daily_limit: number | null
  position: number
  active: boolean
  word_count: number
  active_word_count: number
}
export type CategoryInput = Pick<AdminCategory, "name" | "icon" | "required_role" | "daily_limit" | "active">

export type WordRow = {
  id: number
  text: string
  active: boolean
  category: Ref
  hints: Record<ClueStatus, number>
  forbidden: Record<ClueStatus, number>
  draws: number
}
export type Clue = { id: number; text: string; status: ClueStatus; created_at: string }
export type WordDetail = {
  id: number
  text: string
  active: boolean
  category: Ref
  hints: Clue[]
  forbidden: Clue[]
  draws: number
  feedback: Record<Rating, number>
}
export type QueuedClue = Clue & { word: { id: number; text: string }; category: Ref }

export type Feedback = {
  id: number
  created_at: string
  rating: Rating
  comment: string
  word: { id: number; text: string } | null
  category: Ref | null
  user: Person | null
}

export type AdminUser = {
  id: number
  email: string
  name: string
  avatar_url: string
  role: Role
  is_active: boolean
  last_login: string | null
  created_at: string
  sessions: number
  draws: number
}
export type AdminUserDetail = AdminUser & { games: number; draws_by_game: PerGame }

export type Session = { id: string; user: Person; last_activity: string; expires_at: string; current: boolean }

export type RoomStatus = "open" | "playing" | "closed"
export type AdminRoom = {
  id: number
  code: string
  status: RoomStatus
  host: Person | null
  members: { name: string; status: string; away: boolean }[]
  rounds: number
  settings: ImposterSettings
  created_at: string
  changed_at: string
  closed_at: string | null
}

export type GameMode = "single_phone" | "online"
/** Any game played, of any kind. `players` and `rounds` are empty/0 for Pogađaj and Sveta Trojka. */
export type StoredGame = {
  id: number
  game: GameId
  created_at: string
  finished_at: string | null
  mode: GameMode
  /** Who started it (online: the room's host). */
  host: Person | null
  settings: GameSettings
  players: string[]
  rounds: number
}
export type Points = { name: string; points: number }
export type StoredRound = {
  number: number
  word: string
  winner: "civilians" | "imposters"
  word_guessed: boolean | null
  imposters: string[]
  points: Points[]
  ballots: { number: number; votes: { voter: string; for: string; also: string[] }[]; out: string }[]
}
/** Rounds and totals only for Uljez; empty for the others. */
export type StoredGameDetail = Omit<StoredGame, "rounds"> & { totals: Points[]; rounds: StoredRound[] }

/** A Sveta Trojka card: three words of its category, in order, worth 1, 2 and 3 coins. */
export type TrioCard = {
  id: number
  active: boolean
  category: Ref
  words: { id: number; text: string; method: TrioMethod }[]
  draws: number
}
export type TrioCardInput = { category: number; active?: boolean; words: { word: number; method: TrioMethod }[] }

/** An admin error; `extra` is what the server added to a 400. */
export class ManageError extends ApiError {
  constructor(message: string, status: number, readonly extra: Record<string, unknown> = {}) {
    super(message, status)
  }
}

export const FORBIDDEN_MESSAGE = "Nemaš pristup administraciji."

type Method = "GET" | "POST" | "PATCH" | "DELETE"

async function call<T>(method: Method, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/manage/${path}`, {
      method,
      headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-CSRFToken": csrfToken() },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new ManageError(NETWORK_ERROR, 0)
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    if (response.status === 401 || response.status === 403) throw new ManageError(FORBIDDEN_MESSAGE, response.status)
    if (response.status === 404) throw new ManageError("Toga više nema.", 404)
    throw new ManageError((response.status === 400 && data?.message) || NETWORK_ERROR, response.status, data?.extra)
  }
  return data
}

const get = <T>(path: string, query: Query = {}) => call<T>("GET", path + toQuery(query))
const post = <T>(path: string, body: unknown = {}) => call<T>("POST", path, body)
const patch = <T>(path: string, body: unknown) => call<T>("PATCH", path, body)
const del = (path: string) => call<void>("DELETE", path)

export const manage = {
  meta: () => get<Meta>("meta/"),
  stats: (days: number) => get<Stats>("stats/", { days }),

  categories: () => get<AdminCategory[]>("categories/"),
  createCategory: (input: CategoryInput) => post<AdminCategory>("categories/", input),
  updateCategory: (id: number, input: Partial<CategoryInput>) => patch<AdminCategory>(`categories/${id}/`, input),
  deleteCategory: (id: number) => del(`categories/${id}/`),
  orderCategories: (ids: number[]) => post<void>("categories/order/", { ids }),

  words: (query: Query) => get<Page<WordRow>>("words/", query),
  word: (id: number) => get<WordDetail>(`words/${id}/`),
  createWord: (input: { category: number; text: string; active: boolean }) => post<WordDetail>("words/", input),
  bulkWords: (category: number, texts: string[]) =>
    post<{ created: number; skipped: string[] }>("words/bulk/", { category, texts }),
  updateWord: (id: number, input: { text?: string; category?: number; active?: boolean }) =>
    patch<WordDetail>(`words/${id}/`, input),
  deleteWord: (id: number) => del(`words/${id}/`),

  addClue: (kind: ClueKind, word: number, text: string, status: ClueStatus = "initial") =>
    post<Clue>(`words/${word}/${kind}/`, { text, status }),
  updateClue: (kind: ClueKind, id: number, input: { text?: string; status?: ClueStatus }) =>
    patch<Clue>(`${kind}/${id}/`, input),
  deleteClue: (kind: ClueKind, id: number) => del(`${kind}/${id}/`),
  clues: (kind: ClueKind, query: Query) => get<Page<QueuedClue>>(`${kind}/`, query),
  useClues: (kind: ClueKind, ids: number[]) => post<{ updated: number }>(`${kind}/use/`, { ids }),

  trioCards: (query: Query) => get<Page<TrioCard>>("trio-cards/", query),
  trioCard: (id: number) => get<TrioCard>(`trio-cards/${id}/`),
  createTrioCard: (input: TrioCardInput) => post<TrioCard>("trio-cards/", input),
  updateTrioCard: (id: number, input: Partial<TrioCardInput>) => patch<TrioCard>(`trio-cards/${id}/`, input),
  deleteTrioCard: (id: number) => del(`trio-cards/${id}/`),

  feedback: (query: Query) => get<Page<Feedback>>("feedback/", query),
  deleteFeedback: (id: number) => del(`feedback/${id}/`),

  users: (query: Query) => get<Page<AdminUser>>("users/", query),
  user: (id: number) => get<AdminUserDetail>(`users/${id}/`),
  updateUser: (id: number, input: { role?: Role; is_active?: boolean }) => patch<AdminUser>(`users/${id}/`, input),
  deleteUser: (id: number) => del(`users/${id}/`),
  signOutUser: (id: number) => post<{ ended: number }>(`users/${id}/sign-out/`),

  sessions: (query: Query) => get<Page<Session>>("sessions/", query),
  endSession: (id: string) => del(`sessions/${encodeURIComponent(id)}/`),

  rooms: (query: Query) => get<Page<AdminRoom>>("rooms/", query),
  closeRoom: (id: number) => post<AdminRoom>(`rooms/${id}/close/`),

  games: (query: Query) => get<Page<StoredGame>>("games/", query),
  game: (id: number) => get<StoredGameDetail>(`games/${id}/`),
  deleteGame: (id: number) => del(`games/${id}/`),
}
