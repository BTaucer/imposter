import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  BACKOFF_MAX_MS,
  PING_MS,
  SILENT_MS,
  type SocketLike,
  backoffMs,
  createRoomSocket,
  parseMessage,
  socketUrl,
} from "./room-socket"

class FakeSocket implements SocketLike {
  sent: string[] = []
  closed = false
  onopen: SocketLike["onopen"] = null
  onmessage: SocketLike["onmessage"] = null
  onclose: SocketLike["onclose"] = null
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    this.closed = true
  }
  open() {
    this.onopen?.call(this as unknown as WebSocket, new Event("open"))
  }
  receive(data: unknown) {
    this.onmessage?.call(this as unknown as WebSocket, { data } as MessageEvent)
  }
  say(message: object) {
    this.receive(JSON.stringify(message))
  }
  lose() {
    this.onclose?.call(this as unknown as WebSocket, new Event("close") as CloseEvent)
  }
}

function setup() {
  const sockets: FakeSocket[] = []
  const onVersion = vi.fn()
  const onLive = vi.fn()
  const socket = createRoomSocket({
    open: () => {
      sockets.push(new FakeSocket())
      return sockets.at(-1)!
    },
    onVersion,
    onLive,
    random: () => 1,
  })
  return { socket, sockets, onVersion, onLive, last: () => sockets.at(-1)! }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it("waits longer after every failure, up to a limit, with jitter", () => {
  expect([0, 1, 2, 3].map((attempt) => backoffMs(attempt, () => 1))).toEqual([1000, 2000, 4000, 8000])
  expect(backoffMs(0, () => 0)).toBe(500)
  expect(backoffMs(50, () => 1)).toBe(BACKOFF_MAX_MS)
})

it("reads only the messages it knows", () => {
  expect(parseMessage('{"type":"changed","version":7}')).toEqual({ type: "changed", version: 7 })
  expect(parseMessage('{"type":"pong","version":8}')).toEqual({ type: "pong", version: 8 })
  for (const data of ["nope", "null", "[]", '{"type":"changed"}', '{"type":"state","version":1}', '{"type":"pong","version":"1"}', 3]) {
    expect(parseMessage(data)).toBeNull()
  }
})

it("connects to the page's own host", () => {
  expect(socketUrl({ protocol: "https:", host: "imposter.example" })).toBe("wss://imposter.example/api/rooms/current/socket/")
  expect(socketUrl({ protocol: "http:", host: "localhost:3000" })).toBe("ws://localhost:3000/api/rooms/current/socket/")
})

describe("the socket", () => {
  it("is live from the server's first word, passes versions on and pings", () => {
    const t = setup()
    t.socket.want("0423:5")
    t.last().open()
    expect(t.onLive).not.toHaveBeenCalled()
    t.last().say({ type: "changed", version: 3 })
    expect(t.onLive).toHaveBeenLastCalledWith(true)
    expect(t.onVersion).toHaveBeenLastCalledWith(3)
    t.last().receive("junk")
    expect(t.onVersion).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(PING_MS)
    expect(t.last().sent).toEqual(['{"type":"ping"}'])
    t.last().say({ type: "pong", version: 4 })
    expect(t.onVersion).toHaveBeenLastCalledWith(4)
  })

  it("reconnects with a growing backoff, and starts over once it is back", () => {
    const t = setup()
    t.socket.want("0423:5")
    t.last().open()
    t.last().say({ type: "changed", version: 3 })
    t.last().lose()
    expect(t.onLive).toHaveBeenLastCalledWith(false)
    vi.advanceTimersByTime(1000)
    expect(t.sockets).toHaveLength(2)
    t.last().lose() // refused
    vi.advanceTimersByTime(1999)
    expect(t.sockets).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(t.sockets).toHaveLength(3)
    t.last().open()
    t.last().lose()
    vi.advanceTimersByTime(1000)
    expect(t.sockets).toHaveLength(4)
  })

  it("gives up on a connection the server has gone silent on", () => {
    const t = setup()
    t.socket.want("0423:5")
    t.last().open()
    t.last().say({ type: "changed", version: 3 })
    vi.advanceTimersByTime(SILENT_MS)
    expect(t.sockets[0]!.closed).toBe(true)
    expect(t.onLive).toHaveBeenLastCalledWith(false)
    vi.advanceTimersByTime(1000)
    expect(t.sockets).toHaveLength(2)
  })

  it("moves with the room and closes outside one", () => {
    const t = setup()
    t.socket.want("0423:5")
    t.socket.want("0423:5")
    expect(t.sockets).toHaveLength(1)
    t.socket.want("9999:8")
    expect(t.sockets[0]!.closed).toBe(true)
    expect(t.sockets).toHaveLength(2)
    t.socket.want(null)
    expect(t.last().closed).toBe(true)
    vi.advanceTimersByTime(BACKOFF_MAX_MS)
    expect(t.sockets).toHaveLength(2)
  })

  it("tries at once when the network is back", () => {
    const t = setup()
    t.socket.want("0423:5")
    t.last().lose()
    t.socket.wake()
    expect(t.sockets).toHaveLength(2)
    t.socket.wake() // already trying
    expect(t.sockets).toHaveLength(2)
  })
})
