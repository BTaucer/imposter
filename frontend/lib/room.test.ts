import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "./api"
import { DEFAULTS } from "./game-settings"
import { POLL_MS, RETRY_MS, type Room, cleanCode, createRoomClient, discussionLeftMs, discussionMs, firstName, outcomeUnseen, playedSettings, roomSettings, roundTimer, settingsCommand } from "./room"

const state = (version: number, patch: Partial<Room> = {}): Room => ({
  version,
  server_now: new Date().toISOString(),
  code: "0423",
  me: { member: 5, status: "accepted", is_host: true },
  host: { name: "Ana", away: false },
  members: [],
  requests: [],
  settings: null,
  last_game: null,
  game: null,
  round: null,
  ...patch,
})

/** A promise settled from outside. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}

function setup() {
  const polls: ReturnType<typeof deferred<{ room: Room | null } | undefined>>[] = []
  const posts: ReturnType<typeof deferred<unknown>>[] = []
  let visible = true
  const get = vi.fn((_version?: number) => {
    polls.push(deferred())
    return polls.at(-1)!.promise
  })
  const post = vi.fn(() => {
    posts.push(deferred())
    return posts.at(-1)!.promise
  })
  const forbidden = vi.fn()
  const client = createRoomClient({ get, post, visible: () => visible, forbidden })
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
  const answer = async (room: Room | null | undefined) => {
    polls.at(-1)!.resolve(room === undefined ? undefined : { room })
    await tick()
  }
  const show = (on: boolean) => {
    visible = on
    client.wake()
  }
  return { client, get, post, posts, polls, forbidden, tick, answer, show, snapshot: client.getSnapshot }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe("with the socket", () => {
  it("does not poll while it is live, and asks only for a newer version", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(3))
    t.client.live(true)
    await t.tick(10 * POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(1)
    t.client.heard(3)
    expect(t.get).toHaveBeenCalledTimes(1)
    t.client.heard(4)
    expect(t.get).toHaveBeenLastCalledWith(3)
    await t.answer(state(4))
    expect(t.snapshot().room?.version).toBe(4)
    await t.tick(10 * POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(2)
  })

  it("polls again once it is down, and retries failures even while it is up", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(3))
    t.client.live(true)
    t.client.heard(4)
    t.polls.at(-1)!.reject(new ApiError("x"))
    await t.tick(RETRY_MS)
    expect(t.get).toHaveBeenCalledTimes(3)
    await t.answer(state(4))
    t.client.live(false)
    await t.tick(POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(4)
  })
})

describe("polling", () => {
  it("without the socket, asks every POLL_MS with the version shown, and keeps the state on 204", async () => {
    const t = setup()
    t.client.start()
    expect(t.get).toHaveBeenLastCalledWith(undefined)
    await t.answer(state(3))
    await t.tick(POLL_MS)
    expect(t.get).toHaveBeenLastCalledWith(3)
    await t.answer(undefined)
    expect(t.snapshot().room?.version).toBe(3)
    await t.tick(POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(3)
  })

  it("never runs two polls at a time", async () => {
    const t = setup()
    t.client.start()
    t.client.wake()
    t.client.wake()
    await t.tick(10 * POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(1)
    await t.answer(state(1))
    // The waking asked for one more, at once.
    expect(t.get).toHaveBeenCalledTimes(2)
  })

  it("rests while the page is hidden and asks at once when it is back", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(1))
    t.show(false)
    await t.tick(10 * POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(1)
    t.show(true)
    expect(t.get).toHaveBeenCalledTimes(2)
  })

  it("backs off on errors and recovers", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(1))
    await t.tick(POLL_MS)
    t.polls.at(-1)!.reject(new ApiError("x"))
    await t.tick()
    expect(t.snapshot()).toMatchObject({ offline: true, room: { version: 1 } })
    await t.tick(RETRY_MS - 1)
    expect(t.get).toHaveBeenCalledTimes(2)
    await t.tick(1)
    await t.answer(undefined)
    expect(t.snapshot().offline).toBe(false)
  })

  it("stops on 403", async () => {
    const t = setup()
    t.client.start()
    t.polls[0].reject(new ApiError("x", 403))
    await t.tick(10 * POLL_MS)
    expect(t.forbidden).toHaveBeenCalledOnce()
    expect(t.get).toHaveBeenCalledTimes(1)
  })

  it("stops once there is no room, and says why it went", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(1, { me: { member: 5, status: "pending", is_host: false } }))
    await t.tick(POLL_MS)
    await t.answer(null)
    expect(t.snapshot()).toMatchObject({ room: null, ended: "declined" })
    await t.tick(10 * POLL_MS)
    expect(t.get).toHaveBeenCalledTimes(2)
  })
})

describe("versions and commands", () => {
  it("ignores an older version of the same room, not of another one", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(5))
    await t.tick(POLL_MS)
    await t.answer(state(4))
    expect(t.snapshot().room?.version).toBe(5)
    await t.tick(POLL_MS)
    await t.answer(state(1, { code: "9999" }))
    expect(t.snapshot().room?.code).toBe("9999")
  })

  it("keeps the newer state when a command and a poll overlap", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(5))
    await t.tick(POLL_MS)
    const sent = t.client.send("current/ready/")
    t.posts[0].resolve(state(7))
    await sent
    await t.answer(state(6))
    expect(t.snapshot().room?.version).toBe(7)
  })

  it("ignores a command's answer that a poll has overtaken", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(5))
    const sent = t.client.send("current/ready/")
    await t.tick(POLL_MS)
    await t.answer(state(9))
    t.posts[0].resolve(state(8))
    await sent
    expect(t.snapshot()).toMatchObject({ busy: false, room: { version: 9 } })
  })

  it("does not let an earlier poll undo joining or leaving", async () => {
    const t = setup()
    t.client.start()
    await t.answer(null)
    t.client.wake()
    const join = t.client.send("join/")
    t.posts[0].resolve(state(2))
    await join
    await t.answer(null)
    expect(t.snapshot().room?.version).toBe(2)

    await t.tick(POLL_MS)
    const leave = t.client.send("current/leave/")
    t.posts[1].resolve(undefined)
    await leave
    await t.answer(state(3))
    expect(t.snapshot()).toMatchObject({ room: null, ended: null })
  })

  it("starts watching again after joining", async () => {
    const t = setup()
    t.client.start()
    await t.answer(null)
    const join = t.client.send("join/")
    t.posts[0].resolve(state(2))
    await join
    await t.tick(POLL_MS)
    expect(t.get).toHaveBeenLastCalledWith(2)
  })

  it("sends one command at a time and shows the server's message", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(1))
    const first = t.client.send("current/start/")
    expect(await t.client.send("current/start/")).toBe(false)
    expect(t.post).toHaveBeenCalledTimes(1)
    expect(t.snapshot().busy).toBe(true)
    t.posts[0].reject(new ApiError("Premalo igrača.", 400))
    expect(await first).toBe(false)
    expect(t.snapshot()).toMatchObject({ busy: false, error: "Premalo igrača." })
  })

  it("measures how far the server's clock is ahead", async () => {
    const t = setup()
    t.client.start()
    await t.answer(state(1, { server_now: new Date(Date.now() + 60_000).toISOString() }))
    expect(t.snapshot().skew).toBe(60_000)
  })
})

it("counts discussion time on the server's clock", () => {
  const since = "2026-01-01T12:00:00Z"
  const now = Date.parse(since) - 50_000
  expect(discussionMs({ discussion_ms: 1000, discussion_since: since }, now, 60_000)).toBe(11_000)
  expect(discussionMs({ discussion_ms: 1000, discussion_since: null }, now, 60_000)).toBe(1000)
})

it("shows the outcome of the last ballot once, and not after a skipped round", () => {
  const last_ballot = { out: 1, was_imposter: false, counts: [], tied: [] }
  const result = {
    skipped: false, winner: "imposters" as const, word: { id: 1, text: "Pizza" }, hints: [], imposters: [0],
    guessed: null, points: [0, 0, 0], ballots: [],
  }
  expect(outcomeUnseen({ key: "a", last_ballot, result }, "a", null)).toBe(true)
  expect(outcomeUnseen({ key: "a", last_ballot, result: null }, "a", null)).toBe(true)
  expect(outcomeUnseen({ key: "a", last_ballot, result }, "a", "a")).toBe(false)
  expect(outcomeUnseen({ key: "a", last_ballot, result }, null, null)).toBe(false)
  expect(outcomeUnseen({ key: "a", last_ballot: null, result }, "a", null)).toBe(false)
  expect(outcomeUnseen({ key: "a", last_ballot, result: { ...result, skipped: true, winner: null } }, "a", null)).toBe(false)
})

it("picks the code out of what was typed or pasted", () => {
  expect(cleanCode("0042")).toBe("0042")
  expect(cleanCode(" 04-23 ")).toBe("0423")
  expect(cleanCode("04235")).toBe("0423")
  expect(cleanCode("Kod: 0423\nhttp://192.168.1.10:3000/?room=0423")).toBe("0423")
  expect(cleanCode("abc")).toBe("")
})

it("takes the first name, at most 14 long", () => {
  expect(firstName("  Ana Marija Kovač ")).toBe("Ana")
  expect(firstName("Maksimilijanovski")).toHaveLength(14)
  expect(firstName("")).toBe("")
})

describe("room settings", () => {
  it("fills in the defaults, also for a room without settings", () => {
    expect(roomSettings(state(1))).toEqual({ settings: DEFAULTS.imposter, categories: [] })
    const room = state(1, { settings: { imposters: 2, timer: 3, points: { hit: 4 }, categories: [1, 2] } as Room["settings"] })
    expect(roomSettings(room)).toEqual({ settings: { ...DEFAULTS.imposter, imposters: 2, timer: 3, points: { ...DEFAULTS.imposter.points, hit: 4 } }, categories: [1, 2] })
  })

  it("reads the categories beside the settings, and a server that still says hints_on", () => {
    const room = state(1, { settings: { imposters: 1, hints_on: false } as Room["settings"], categories: [3] })
    expect(roomSettings(room)).toMatchObject({ settings: { hints: false }, categories: [3] })
  })

  it("scores a round with the game's own settings when the server sends them", () => {
    const changed = state(1, { settings: { points: { ...DEFAULTS.imposter.points, word: 0 } } })
    expect(playedSettings(changed).points.word).toBe(0)
    const game = { key: "g", rounds: 1, players: [], settings: { points: { ...DEFAULTS.imposter.points, word: 5 } } }
    expect(playedSettings({ ...changed, game }).points.word).toBe(5)
  })

  it("sends the settings and the categories", () => {
    expect(settingsCommand(DEFAULTS.imposter, [1])).toEqual({ settings: DEFAULTS.imposter, categories: [1] })
  })

  it("times the discussion with the round's own limit, or else the room's", () => {
    const room = state(1, { settings: { timer: 4 } })
    expect(roundTimer(room, {})).toBe(4)
    expect(roundTimer(room, { timer: null })).toBeNull()
    expect(roundTimer(room, { timer: 2 })).toBe(2)
    expect(roomSettings({ settings: null, categories: null }).categories).toEqual([])
  })

  it("counts the discussion down with a time limit", () => {
    expect(discussionLeftMs(null, 5000)).toBeNull()
    expect(discussionLeftMs(2, 30_000)).toBe(90_000)
    expect(discussionLeftMs(1, 90_000)).toBe(0)
  })
})
