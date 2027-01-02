/**
 * Online rooms: the state the server sends and the client that keeps it fresh. The room's socket
 * (room-socket.ts) says when to ask; while it is down, the client polls. See docs/online.md.
 */
import { ApiError, NETWORK_ERROR } from "./api"
import { type ImposterSettings, complete } from "./game-settings"
import type { Ballot, Winner } from "./scoring"

export type Phase = "roles" | "discuss" | "vote" | "result" | "guess" | "board"
export type Member = { id: number; name: string; color: number; is_host: boolean; away: boolean }
export type JoinRequest = { id: number; name: string; avatar_url: string }
/** What the room plays with: the settings of Uljez (docs/game-settings.md), complete as the server sends them. */
export type Settings = ImposterSettings
/** The room's settings as the server sends them, and the chosen categories, kept with them or beside them. */
export type RoomSettings = Partial<Settings> & { categories?: number[] }
/** A player of the game; `member` is null once they have left the room. */
export type Standing = { id: number; member: number | null; name: string; color: number; points: number }

/** `seat` is a player's place in `players`; every list of seats refers to it. */
export type RoomRound = {
  key: string
  number: number
  phase: Phase
  players: { player: number; name: string; color: number }[]
  me: { seat: number; role: "civilian" | "imposter"; secret: string | null } | null
  ready: number[]
  voted: number[]
  out: number[]
  ballot: number
  /** Minutes of each discussion, or null without a time limit; taken from the settings when the round started. */
  timer?: number | null
  discussion_ms: number
  discussion_since: string | null
  last_ballot: { out: number; was_imposter: boolean; counts: { seat: number; votes: number }[]; tied: number[] } | null
  judge: number | null
  result: {
    /** The host skipped the round: no winner and no points. */
    skipped: boolean
    winner: Winner | null
    word: { id: number; text: string }
    hints: string[]
    imposters: number[]
    guessed: boolean | null
    points: number[]
    ballots: Ballot[]
  } | null
}

/** Someone still waiting to be let in gets only `version`, `code`, `me` and `host`. */
export type Room = {
  version: number
  server_now: string
  code: string
  me: { member: number; status: "pending" | "accepted"; is_host: boolean }
  host: { name: string; away: boolean }
  members: Member[]
  requests: JoinRequest[]
  settings: RoomSettings | null
  /** The chosen categories, when the server does not keep them in `settings`; null for someone still waiting. */
  categories?: number[] | null
  last_game: { players: Standing[] } | null
  /** `settings` is the snapshot the game was started with, when the server sends it. */
  game: { key: string; rounds: number; players: Standing[]; settings?: Partial<Settings> } | null
  round: RoomRound | null
}

export type Command =
  | ""
  | "join/"
  | `current/${"leave" | "members" | "settings" | "start" | "ready" | "discuss" | "voting" | "skip" | "vote" | "guess" | "finish" | "claim"}/`

export type Snapshot = {
  /** `undefined` until the server has said, `null` when in no room. */
  room: Room | null | undefined
  /** The last poll failed. */
  offline: boolean
  /** A command is in flight. */
  busy: boolean
  /** The message of the last command that failed. */
  error: string
  /** How far the server's clock is ahead of this one. */
  skew: number
  /** Set when the room went away without this player leaving it. */
  ended: "declined" | "removed" | null
}

/** Only while the socket is down. */
export const POLL_MS = 3000
export const RETRY_MS = 5000
const COMMAND_FAILED = "Nije uspjelo. Pokušaj ponovno."

type Deps = {
  /** Resolves to `undefined` when `version` is still the newest. */
  get: (version?: number) => Promise<{ room: Room | null } | undefined>
  post: (command: Command, body: object) => Promise<unknown>
  visible: () => boolean
  /** The session is gone or refused; polling stops until `start`. */
  forbidden: () => void
}

export function createRoomClient({ get, post, visible, forbidden }: Deps) {
  let snapshot: Snapshot = { room: undefined, offline: false, busy: false, error: "", skew: 0, ended: null }
  const listeners = new Set<() => void>()
  let stopped = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let polling = false
  /** A poll was asked for while one was in flight. */
  let again = false
  /** How many commands have been sent, to tell whether one overlapped a poll. */
  let commands = 0
  /** The socket is up and brings the news, so there is no need to poll. */
  let live = false

  const set = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch }
    listeners.forEach((listener) => listener())
  }

  const sameRoom = (a: Room, b: Room) => a.code === b.code && a.me.member === b.me.member

  /** Shows a state from the server, unless it is older than the one shown. */
  const show = (next: Room | null, sentAt: number, patch: Partial<Snapshot> = {}) => {
    const shown = snapshot.room
    if (next && shown && sameRoom(shown, next) && next.version < shown.version) return set(patch)
    if (!next) {
      const ended = shown ? (shown.me.status === "pending" ? "declined" : "removed") : snapshot.ended
      return set({ ...patch, room: null, ended: patch.ended === undefined ? ended : patch.ended })
    }
    // The server's clock was read about half way between asking and hearing back.
    const skew = Date.parse(next.server_now) - (sentAt + Date.now()) / 2
    // An error belongs to the screen it happened on.
    const moved = shown?.round?.key !== next.round?.key || shown?.round?.phase !== next.round?.phase
    set({ ...(moved ? { error: "" } : {}), ...patch, room: next, ended: null, skew: Number.isFinite(skew) ? skew : 0 })
  }

  const schedule = () => {
    clearTimeout(timer)
    // Outside a room there is nothing to watch; a failed first question is asked again.
    if (stopped || !visible() || snapshot.room === null) return
    // A failed question is asked again even then: the socket only says that something changed.
    if (live && !snapshot.offline) return
    timer = setTimeout(poll, snapshot.offline ? RETRY_MS : POLL_MS)
  }

  async function poll(): Promise<void> {
    clearTimeout(timer)
    if (stopped || !visible()) return
    if (polling) {
      again = true
      return
    }
    polling = true
    const before = commands
    const busyBefore = snapshot.busy
    const sentAt = Date.now()
    try {
      const answer = await get(snapshot.room?.version)
      if (stopped) return
      const overlapped = busyBefore || before !== commands
      const next = answer?.room
      const shown = snapshot.room
      // A poll that crossed a command may only bring newer news of the same room.
      if (next === undefined || (overlapped && !(next && shown && sameRoom(shown, next)))) set({ offline: false })
      else show(next, sentAt, { offline: false })
    } catch (e) {
      if (stopped) return
      if (e instanceof ApiError && e.status === 403) {
        stop()
        forbidden()
      } else set({ offline: true })
    } finally {
      polling = false
      const rerun = again
      again = false
      if (rerun) void poll()
      else schedule()
    }
  }

  function stop() {
    stopped = true
    clearTimeout(timer)
  }

  /** Sends a command; a second one is ignored while the first is in flight. Resolves to whether it worked. */
  async function send(command: Command, body: object = {}): Promise<boolean> {
    if (snapshot.busy) return false
    commands++
    set({ busy: true, error: "" })
    const sentAt = Date.now()
    try {
      // The new state; only leaving answers with nothing.
      const next = ((await post(command, body)) as Room | undefined) ?? null
      show(next, sentAt, { busy: false, offline: false, ...(command === "current/leave/" ? { ended: null } : {}) })
      // Watching stops outside a room, so creating or joining one has to start it again.
      if (!polling) schedule()
      return true
    } catch (e) {
      const { status, message } = e as ApiError
      if (status === 403) {
        set({ busy: false, error: COMMAND_FAILED })
        stop()
        forbidden()
      } else {
        set({ busy: false, error: message || NETWORK_ERROR })
        void poll()
      }
      return false
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Starts, or starts again, asking for the state. */
    start() {
      stopped = false
      void poll()
    },
    stop,
    /** Whether the socket brings the news; polling stops while it does. */
    live(on: boolean) {
      live = on
      schedule()
    },
    /** The socket says the server has `version`: ask for the state when it is newer than the one shown. */
    heard(version: number) {
      const shown = snapshot.room
      if (!shown || version > shown.version) void poll()
    },
    /** The page became visible or hidden, or the connection returned. */
    wake() {
      if (visible()) void poll()
      else clearTimeout(timer)
    },
    send,
  }
}

export type RoomClient = ReturnType<typeof createRoomClient>

/** The room's settings with the defaults filled in, and its chosen categories. */
export function roomSettings(room: Pick<Room, "settings" | "categories">): { settings: Settings; categories: number[] } {
  const given = room.settings ?? {}
  // A server from before the settings had their own names.
  const old = given as { hints_on?: boolean }
  const settings = complete("imposter", { ...given, hints: given.hints ?? old.hints_on })
  return { settings, categories: given.categories ?? room.categories ?? [] }
}

/** What the round being played is scored and timed with: the game's own settings, or else the room's. */
export const playedSettings = (room: Pick<Room, "settings" | "categories" | "game">): Settings =>
  room.game?.settings ? complete("imposter", room.game.settings) : roomSettings(room).settings

/** The body of the settings command: Uljez's settings and the categories. */
export const settingsCommand = (settings: Settings, categories: number[]) => ({ settings, categories })

/** The time limit of a round's discussion in minutes: the round's own, or else the game's or the room's. */
export const roundTimer = (room: Pick<Room, "settings" | "categories" | "game">, round: Pick<RoomRound, "timer">) =>
  round.timer !== undefined ? round.timer : playedSettings(room).timer

/** Discussion time left with a time limit of `timer` minutes, or null without one. */
export const discussionLeftMs = (timer: number | null, elapsed: number) => (timer === null ? null : Math.max(0, timer * 60_000 - elapsed))

/** Discussion time so far; `skew` corrects this phone's clock. */
export function discussionMs(round: Pick<RoomRound, "discussion_ms" | "discussion_since">, now: number, skew: number): number {
  const since = round.discussion_since
  return round.discussion_ms + (since ? Math.max(0, now + skew - Date.parse(since)) : 0)
}

/**
 * Whether the last ballot's outcome is still to be shown before the next screen: the server goes
 * straight on when a ballot ends the round. `voted` and `seen` are the rounds whose vote and outcome
 * this phone has shown. A skipped round did not end by a ballot.
 */
export function outcomeUnseen(round: Pick<RoomRound, "key" | "last_ballot" | "result">, voted: string | null, seen: string | null): boolean {
  return voted === round.key && seen !== round.key && !!round.last_ballot && !round.result?.skipped
}

/** The four digits in what was typed or pasted; leading zeros stay. */
export function cleanCode(text: string): string {
  const digits = text.replace(/\D/g, "")
  // A pasted invitation has other digits around the code.
  const group = digits.length > 4 ? text.match(/(?<!\d)\d{4}(?!\d)/g)?.at(-1) : undefined
  return group ?? digits.slice(0, 4)
}

export const NAME_LENGTH = 14

export const firstName = (name: string) => (name.trim().split(/\s+/)[0] ?? "").slice(0, NAME_LENGTH)
