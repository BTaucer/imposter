/**
 * The room's WebSocket: it only says that the room changed, and keeps this phone counted as present.
 * The state itself still comes over HTTP, so every player gets only their own view. See docs/online.md.
 */

export const SOCKET_PATH = "/api/rooms/current/socket/"
/** How often this phone says it is here; the server calls a player away after 20 s. */
export const PING_MS = 10_000
/** No word from the server for this long: the connection is dead even if it looks open. */
export const SILENT_MS = 2 * PING_MS + 5_000
export const BACKOFF_MIN_MS = 1_000
export const BACKOFF_MAX_MS = 30_000

export type ServerMessage = { type: "changed" | "pong"; version: number }

/** The wait before reconnecting after `attempt` failures in a row (from 0): doubling, capped, with jitter. */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** Math.max(0, attempt))
  // Between half and all of it, so that phones that lost the server together do not return together.
  return Math.round(ceiling * (0.5 + random() / 2))
}

/** A message from the server, or null for anything else. */
export function parseMessage(data: unknown): ServerMessage | null {
  if (typeof data !== "string") return null
  let message: unknown
  try {
    message = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof message !== "object" || message === null) return null
  const { type, version } = message as Record<string, unknown>
  if ((type !== "changed" && type !== "pong") || typeof version !== "number" || !Number.isInteger(version)) return null
  return { type, version }
}

/** The socket's address on the page's own host: the same cookies, and the same proxy as /api. */
export function socketUrl(location: Pick<Location, "protocol" | "host">): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${SOCKET_PATH}`
}

/** The part of the browser's WebSocket that is used here. */
export type SocketLike = Pick<WebSocket, "send" | "close" | "onopen" | "onmessage" | "onclose">

type Deps = {
  open: () => SocketLike
  /** The server has this version of the room. */
  onVersion: (version: number) => void
  /** Whether news arrives by the socket; while it does not, the room client polls. */
  onLive: (live: boolean) => void
  random?: () => number
}

export function createRoomSocket({ open, onVersion, onLive, random = Math.random }: Deps) {
  /** Which room and membership the socket is for; null to keep it closed. */
  let wanted: string | null = null
  let socket: SocketLike | null = null
  let live = false
  let attempt = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let ping: ReturnType<typeof setInterval> | undefined
  let silence: ReturnType<typeof setTimeout> | undefined

  const setLive = (on: boolean) => {
    if (live === on) return
    live = on
    onLive(on)
  }

  const heard = () => {
    clearTimeout(silence)
    silence = setTimeout(() => drop(true), SILENT_MS)
  }

  /** Closes the socket; `again` reconnects after a backoff if it is still wanted. */
  function drop(again: boolean) {
    clearInterval(ping)
    clearTimeout(silence)
    clearTimeout(retry)
    const old = socket
    socket = null
    if (old) {
      old.onopen = old.onmessage = old.onclose = null
      old.close()
    }
    setLive(false)
    if (again && wanted !== null) retry = setTimeout(connect, backoffMs(attempt++, random))
  }

  function connect() {
    if (wanted === null) return
    let made: SocketLike
    try {
      made = open()
    } catch {
      retry = setTimeout(connect, backoffMs(attempt++, random))
      return
    }
    socket = made
    made.onopen = () => {
      attempt = 0
      heard()
      ping = setInterval(() => made.send(JSON.stringify({ type: "ping" })), PING_MS)
    }
    made.onmessage = (event) => {
      const message = parseMessage(event.data)
      if (!message) return
      heard()
      // The first word from the server: from now on news comes this way.
      setLive(true)
      onVersion(message.version)
    }
    // Refused, closed by the server or lost: polling takes over until it is back.
    made.onclose = () => drop(true)
  }

  return {
    /** Opens the socket for `key` (the room and membership), keeps it, or closes it for null. */
    want(key: string | null) {
      if (key === wanted) return
      wanted = key
      attempt = 0
      drop(false)
      connect()
    },
    /** The network came back: do not wait for the backoff. */
    wake() {
      if (wanted !== null && socket === null) {
        clearTimeout(retry)
        connect()
      }
    },
    isLive: () => live,
  }
}

export type RoomSocket = ReturnType<typeof createRoomSocket>
