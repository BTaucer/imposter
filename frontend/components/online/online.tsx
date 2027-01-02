import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { CLOSE, Icon } from "@/components/icons"
import { Modal } from "@/components/modal"
import { type Category, api } from "@/lib/api"
import { recall, remember } from "@/lib/online-memory"
import { type Room, type RoomClient, createRoomClient, firstName } from "@/lib/room"
import { createRoomSocket, socketUrl } from "@/lib/room-socket"
import { useWakeLock } from "@/lib/wake-lock"
import { Entry, Waiting } from "./entry"
import { Lobby } from "./lobby"
import { RoundScreen } from "./round"
import { Tap } from "./tap"

type Props = {
  accountName: string
  categories: Category[] | null
  categoriesFailed: boolean
  onLoadCategories: () => void
  /** Asks who is signed in; resolves to a user while the session still holds. */
  onForbidden: () => Promise<unknown>
  /** Back to the home screen. */
  onClose: () => void
}

function useRoomClient(onForbidden: Props["onForbidden"]) {
  const forbidden = useRef(onForbidden)
  forbidden.current = onForbidden
  const [client] = useState(() => {
    let refused = 0
    const made: RoomClient = createRoomClient({
      get: api.room,
      post: api.roomCommand,
      visible: () => document.visibilityState === "visible",
      forbidden: () => {
        // Still signed in: carry on, but not for ever. Signed out: signing in takes over.
        const again = ++refused <= 3
        void forbidden.current().then((user) => again && typeof user === "object" && user && made.start())
      },
    })
    return made
  })
  useEffect(() => {
    const socket = createRoomSocket({
      open: () => new WebSocket(socketUrl(window.location)),
      onVersion: (version) => client.heard(version),
      onLive: (on) => client.live(on),
    })
    // Open while in a room, or waiting for one, and the page is seen: a hidden page counts as away.
    const follow = () => {
      const room = client.getSnapshot().room
      const visible = document.visibilityState === "visible"
      socket.want(room && visible ? `${room.code}:${room.me.member}` : null)
    }
    const wake = () => {
      client.wake()
      follow()
      socket.wake()
    }
    const unsubscribe = client.subscribe(follow)
    document.addEventListener("visibilitychange", wake)
    window.addEventListener("online", wake)
    client.start()
    return () => {
      unsubscribe()
      socket.want(null)
      client.stop()
      document.removeEventListener("visibilitychange", wake)
      window.removeEventListener("online", wake)
    }
  }, [client])
  return { client, ...useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot) }
}

function announcement(room: Room | null | undefined): string {
  if (!room) return ""
  if (room.me.status === "pending") return "Zahtjev je poslan."
  const { round } = room
  if (!round) return "Čekaonica"
  return {
    roles: "Uloge su podijeljene.",
    discuss: "Rasprava",
    vote: "Glasanje je počelo.",
    result: "Glasanje je završilo.",
    guess: "Uljez pogađa riječ.",
    board: "Runda je gotova.",
  }[round.phase]
}

function leaveWarning(room: Room): string {
  const { me, members, round } = room
  if (members.length <= 1) return "Soba se zatvara."
  const effects = []
  if (round?.me && round.phase !== "board") effects.push("Runda se poništava bez bodova, a ostali igraju dalje.")
  if (me.is_host) effects.push("Domaćin postaje osoba koja je najdulje u sobi.")
  effects.push("Za povratak treba novi zahtjev.")
  return effects.join(" ")
}

export function OnlineGame({ accountName, categories, categoriesFailed, onLoadCategories, onForbidden, onClose }: Props) {
  const { client, room, offline, busy, error, skew, ended } = useRoomClient(onForbidden)
  const [leaving, setLeaving] = useState(false)
  /** The invitation this screen was opened with, until it has been used, once. */
  const [invitation, setInvitation] = useState(() => {
    const code = recall("imposter-invite")
    const name = (recall("imposter-name") ?? firstName(accountName)).trim()
    return code && name ? { code, name } : null
  })

  useEffect(() => {
    if (room === undefined) return
    remember("imposter-online", room ? "1" : null)
    if (room) remember("imposter-invite", null)
    else setLeaving(false)
  }, [room])

  // Someone invited has already chosen the room by opening the link, so they ask to enter at once.
  const joining = useRef<Promise<boolean> | null>(null)
  useEffect(() => {
    if (!invitation || room === undefined) return
    if (joining.current) return
    if (room?.code === invitation.code) return setInvitation(null)
    // From another room too: the server moves a waiting request, and tells a member to leave first.
    joining.current = client.send("join/", invitation)
    void joining.current.then(() => setInvitation(null))
  }, [room, invitation])

  const back = () => {
    onClose()
    // Gone before the request got through: take it back, or the host could let in nobody.
    if (invitation) void joining.current?.then((ok) => ok && client.send("current/leave/"))
  }

  const round = room?.round ?? null
  useWakeLock(!!round && round.phase !== "board")

  const inRoom = room?.me.status === "accepted"
  const request = inRoom && round && room.me.is_host ? room.requests[0] : undefined
  const takeover = inRoom && !room.me.is_host && room.host.away
  const bars = offline || !!error || !!request || takeover

  const screen = () => {
    if (!room) {
      return (
        <Entry
          loading={room === undefined || invitation !== null}
          ended={ended}
          accountName={accountName}
          busy={busy}
          onBack={back}
          onCreate={(name) => void client.send("", { name })}
          onJoin={(code, name) => void client.send("join/", { code, name })}
        />
      )
    }
    if (room.me.status === "pending") {
      return <Waiting host={room.host.name} busy={busy} onCancel={() => void client.send("current/leave/")} />
    }
    if (!room.round) {
      return (
        <Lobby
          room={room}
          client={client}
          busy={busy}
          categories={categories}
          categoriesFailed={categoriesFailed}
          onLoadCategories={onLoadCategories}
          onLeave={() => setLeaving(true)}
        />
      )
    }
    return <RoundScreen room={room} round={room.round} client={client} busy={busy} skew={skew} />
  }

  return (
    <div className={`room ${bars ? "has-bar" : ""}`}>
      {/* Always there, so that a change of its text is read out. */}
      <p className="sr" role="status">{announcement(room)}</p>
      <div role="status">{offline && <p className="bar">Nema veze, pokušavam ponovno</p>}</div>
      {error && <p className="bar bad" role="alert">{error}</p>}
      {takeover && (
        <div className="bar ask">
          <span role="status">Domaćin se ne javlja.</span>
          <Tap className="yes" disabled={busy} onTap={() => void client.send("current/claim/")}>Preuzmi sobu</Tap>
        </div>
      )}
      {request && (
        <div className="bar ask" key={request.id}>
          <span role="status">{`${request.name} želi ući.${room!.requests.length > 1 ? ` Još ${room!.requests.length - 1}.` : ""}`}</span>
          <Tap className="yes" disabled={busy} onTap={() => void client.send("current/members/", { member: request.id, action: "accept" })}>Prihvati</Tap>
          <Tap disabled={busy} onTap={() => void client.send("current/members/", { member: request.id, action: "decline" })}>Odbij</Tap>
        </div>
      )}
      <div className="room-screen">
        {screen()}
        {inRoom && round && (
          // White on the violet and dark screens.
          <button className={`x ${round.phase === "roles" || round.phase === "vote" ? "" : "on-accent"}`} aria-label="Izađi iz sobe" onClick={() => setLeaving(true)}>
            <Icon>{CLOSE}</Icon>
          </button>
        )}
      </div>
      {leaving && room && (
        <Modal title="Izaći iz sobe?" onClose={() => setLeaving(false)}>
          <p>{leaveWarning(room)}</p>
          <button className="btn" disabled={busy} onClick={() => void client.send("current/leave/").then((ok) => ok && setLeaving(false))}>Izađi iz sobe</button>
          {error && <p className="err" role="alert">{error}</p>}
          <button className="txt" onClick={() => setLeaving(false)}>Ostani</button>
        </Modal>
      )}
    </div>
  )
}
