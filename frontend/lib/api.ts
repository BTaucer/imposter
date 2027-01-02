import type { GuessSettings, ImposterSettings, TrioSettings } from "./game-settings"
import type { Command, Room } from "./room"
import type { Ballot } from "./scoring"

export type Role = "basic" | "premium" | "admin"
export type User = { name: string; email: string; avatar_url: string; role: Role }
export type CategoryAccess = "open" | "used_up" | "locked"
/** `required_role` is the lowest role that may play it. */
export type Category = { id: number; name: string; icon: string; required_role: Role; access: CategoryAccess; words_left: number | null }
/** `hints` come in a random order, one for each impostor to get. `round_id` names this draw in feedback; rounds saved before it existed do not have one. */
export type DrawnWord = { id: number; category: number; text: string; hints: string[]; round_id: string }
/** A word to explain in Pogađaj, with the five words that may not be said; none when they were not asked for. */
export type Card = { id: number; text: string; forbidden: string[] }
/** A turn of Sveta Trojka: three words, each with how it is given, in order, the easiest first. */
export type TrioCard = { id: number; category: number; words: { id: number; text: string; method: "explain" | "draw" | "act" }[] }
export type Rating = "up" | "down"
export type FeedbackRequest = { word: number; round_id: string; rating: Rating; comment: string }

/** A finished round, as the server records it. Players are seats; `settings` are those the game is played with. */
export type RoundRecord = {
  game: { key: string; players: string[]; settings: ImposterSettings }
  round: { key: string; number: number; word: number; imposters: number[]; ballots: Ballot[]; guessed: boolean | null }
}

/** A game of Pogađaj or Sveta Trojka, recorded when it starts: nothing but what it is played with. */
export type GameRecord = { key: string } & ({ game: "guess"; settings: GuessSettings } | { game: "trio"; settings: TrioSettings })

export const LOGIN_URL = "/api/auth/google/"

/** An error whose message can be shown to the player as is. */
export class ApiError extends Error {
  /** `status` is 0 when the server did not answer at all. */
  constructor(message: string, readonly status = 0) {
    super(message)
  }
}

export const NETWORK_ERROR = "Nema veze s poslužiteljem. Provjeri internet i pokušaj ponovno."

export const csrfToken = () => document.cookie.match(/(?:^|; )imposter_csrf=([^;]*)/)?.[1] ?? ""

async function request<T>(path: string, body?: unknown, keepalive = false): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "Content-Type": "application/json", "X-CSRFToken": csrfToken() },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      keepalive,
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new ApiError(NETWORK_ERROR)
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    // Only business rules (400) and the request limit (429) carry a message written for players.
    throw new ApiError(([400, 429].includes(response.status) && data?.message) || NETWORK_ERROR, response.status)
  }
  return data
}

export const api = {
  user: () => request<{ user: User | null }>("/api/auth/user/").then((r) => r.user),
  logout: () => request<void>("/api/auth/logout/", {}),
  categories: () => request<Category[]>("/api/categories/"),
  drawWord: (categories: number[]) => request<DrawnWord>("/api/words/draw/", { categories }),
  /** Up to `count` cards; fewer when the words or the daily limits run out. */
  drawCards: (categories: number[], count: number, forbidden: boolean) =>
    request<Card[]>("/api/words/cards/", { categories, count, forbidden }),
  /** Up to `count` (1 to 10) cards of Sveta Trojka; fewer when they or the daily limits run out. */
  drawTrioCards: (categories: number[], count: number) => request<TrioCard[]>("/api/trio/cards/", { categories, count }),
  // Kept alive: it may be sent while the page is being left.
  sendFeedback: (feedback: FeedbackRequest) => request<void>("/api/words/feedback/", feedback, true),
  recordRound: (record: RoundRecord) => request<unknown>("/api/games/rounds/", record, true),
  recordGame: (record: GameRecord) => request<unknown>("/api/games/", record, true),
  finishGame: (key: string) => request<void>(`/api/games/${key}/finish/`, {}, true),
  // Answers nothing when `version` is still the newest.
  room: (version?: number) =>
    request<{ room: Room | null } | undefined>(`/api/rooms/current/${version === undefined ? "" : `?version=${version}`}`),
  roomCommand: (command: Command, body: object) => request<unknown>(`/api/rooms/${command}`, body),
}
