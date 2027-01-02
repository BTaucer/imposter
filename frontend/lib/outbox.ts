/**
 * Finished rounds, and games of Pogađaj and Sveta Trojka as they start, on their way to the server. Nothing here is waited for: an item stays in
 * storage until the server has taken or refused it, and is sent under its owner's account only.
 */
import { ApiError, type GameRecord, type RoundRecord, api } from "./api"

const KEY = "imposter-outbox"
/** The oldest items go first when there are more. */
export const MAX_ITEMS = 100

type Payload = { type: "round"; record: RoundRecord } | { type: "game"; record: GameRecord } | { type: "finish"; game: string }
type Item = Payload & { id: number; email: string }
/** `owner` is the email last known to be signed in; it stays known without a connection. */
type Box = { owner: string | null; items: Item[] }

function read(): Box {
  try {
    const box = JSON.parse(localStorage.getItem(KEY) ?? "null")
    if (box && Array.isArray(box.items)) return box
  } catch {
    // No storage or a broken value: start empty.
  }
  return { owner: null, items: [] }
}

function write(box: Box): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(box))
  } catch {
    // Private mode or full storage: the round is not recorded.
  }
}

/** Call with the server's answer about who is signed in; `null` when nobody is. */
export function setOwner(email: string | null): void {
  write({ ...read(), owner: email })
  if (email) void flush()
}

const gameOf = (item: Payload) => (item.type === "round" ? item.record.game.key : item.type === "game" ? item.record.key : item.game)
const sameThing = (a: Payload, b: Payload) =>
  a.type === b.type && gameOf(a) === gameOf(b) && (a.type !== "round" || b.type !== "round" || a.record.round.key === b.record.round.key)

function queue(payload: Payload): void {
  const { owner, items } = read()
  if (!owner) return
  const id = items.reduce((max, item) => Math.max(max, item.id), 0) + 1
  const others = items.filter((item) => item.email !== owner || !sameThing(item, payload))
  write({ owner, items: [...others, { ...payload, id, email: owner }].slice(-MAX_ITEMS) })
  void flush()
}

export const queueRound = (record: RoundRecord) => queue({ type: "round", record })
export const queueGame = (record: GameRecord) => queue({ type: "game", record })
export const queueFinish = (game: string) => queue({ type: "finish", game })

/** Sends the signed-in user's items in order, until one has to wait. */
async function drain(): Promise<void> {
  if (!read().items.length) return
  // Asked every time: the session may by now belong to someone else.
  const user = await api.user()
  if (!user) return
  for (;;) {
    const item = read().items.find((i) => i.email === user.email)
    if (!item) return
    try {
      if (item.type === "round") await api.recordRound(item.record)
      else if (item.type === "game") await api.recordGame(item.record)
      else await api.finishGame(item.game)
    } catch (e) {
      // Only a refusal for good drops an item.
      if (!(e instanceof ApiError && (e.status === 400 || e.status === 404))) return
    }
    const box = read()
    write({ ...box, items: box.items.filter((i) => i.id !== item.id) })
  }
}

let running: Promise<void> | null = null
let again = false

/** Tries to send what waits. One run at a time; a call during a run starts another after it. */
export function flush(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      // No connection: the items wait for the next try.
      await drain().catch(() => {})
    } while (again)
  })().finally(() => {
    running = null
  })
  return running
}
