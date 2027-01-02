import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError, type RoundRecord, api } from "./api"
import { DEFAULTS } from "./game-settings"
import { MAX_ITEMS, flush, queueFinish, queueGame, queueRound, setOwner } from "./outbox"

const stored = new Map<string, string>()
const sent: string[] = []
let signedIn: string | null
/** The status the server answers with, per sent item; absent means success. */
let failures: Record<string, number>

const record = (round: string): RoundRecord => ({
  game: { key: "g", players: ["a", "b", "c"], settings: DEFAULTS.imposter },
  round: { key: round, number: 1, word: 1, imposters: [0], ballots: [], guessed: null },
})
const deliver = async (name: string) => {
  if (name in failures) throw new ApiError("", failures[name])
  sent.push(name)
}
const waiting = () => JSON.parse(stored.get("imposter-outbox")!).items.length

beforeEach(() => {
  stored.clear()
  sent.length = 0
  signedIn = "a@x"
  failures = {}
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
  vi.spyOn(api, "user").mockImplementation(async () => (signedIn ? { name: "", email: signedIn, avatar_url: "", role: "basic" } : null))
  vi.spyOn(api, "recordRound").mockImplementation((r) => deliver(r.round.key))
  vi.spyOn(api, "recordGame").mockImplementation((g) => deliver(`${g.game} ${g.key}`))
  vi.spyOn(api, "finishGame").mockImplementation((key) => deliver(`finish ${key}`))
})
afterEach(async () => {
  await flush()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("outbox", () => {
  const offline = async (...rounds: string[]) => {
    failures = Object.fromEntries(rounds.map((r) => [r, 0]))
    setOwner("a@x")
    rounds.forEach((r) => queueRound(record(r)))
    await flush()
  }

  it("sends rounds and the finish in order", async () => {
    setOwner("a@x")
    queueRound(record("r1"))
    queueRound(record("r2"))
    queueFinish("g")
    await flush()
    expect(sent).toEqual(["r1", "r2", "finish g"])
    expect(waiting()).toBe(0)
  })

  it("sends a round queued with a second suspect", async () => {
    const old = record("r1")
    old.round.ballots = [{ votes: [{ voter: 0, target: 1, suspect: 2 } as { voter: number; target: number }], out: 1 }]
    stored.set("imposter-outbox", JSON.stringify({ owner: "a@x", items: [{ type: "round", record: old, id: 1, email: "a@x" }] }))
    await flush()
    expect(sent).toEqual(["r1"])
    expect(waiting()).toBe(0)
  })

  it.each([0, 403, 429, 500])("keeps everything, in order, on status %i", async (status) => {
    await offline("r1", "r2")
    failures = { r1: status }
    await flush()
    expect(sent).toEqual([])
    failures = {}
    await flush()
    expect(sent).toEqual(["r1", "r2"])
  })

  it.each([400, 404])("drops an item refused with %i", async (status) => {
    await offline("r1", "r2")
    failures = { r1: status }
    await flush()
    expect(sent).toEqual(["r2"])
    expect(waiting()).toBe(0)
  })

  it("never sends under another account", async () => {
    await offline("r1")
    failures = {}
    signedIn = "b@x"
    await flush()
    setOwner("b@x")
    queueRound(record("r2"))
    await flush()
    expect(sent).toEqual(["r2"])
    signedIn = "a@x"
    await flush()
    expect(sent).toEqual(["r2", "r1"])
  })

  it("queues nothing while no owner is known", async () => {
    setOwner(null)
    queueRound(record("r1"))
    await flush()
    expect(sent).toEqual([])
  })

  it("is limited in size and holds each round once", async () => {
    await offline("r0")
    failures = { r0: 0 }
    queueRound(record("r0"))
    expect(waiting()).toBe(1)
    for (let i = 1; i <= MAX_ITEMS + 5; i++) queueRound(record(`r${i}`))
    expect(waiting()).toBe(MAX_ITEMS)
  })

  it("sends a team game when it starts, then its finish, and each game once", async () => {
    failures = { "guess g1": 0 }
    setOwner("a@x")
    queueGame({ key: "g1", game: "guess", settings: DEFAULTS.guess })
    queueGame({ key: "g1", game: "guess", settings: DEFAULTS.guess })
    queueFinish("g1")
    await flush()
    expect(waiting()).toBe(2)
    failures = {}
    queueGame({ key: "g2", game: "trio", settings: DEFAULTS.trio })
    await flush()
    expect(sent).toEqual(["guess g1", "finish g1", "trio g2"])
  })
})
