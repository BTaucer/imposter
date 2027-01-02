import { useEffect, useState } from "react"
import { CLOSE, Icon } from "@/components/icons"
import { Modal } from "@/components/modal"
import { Pawn } from "@/components/pawn"
import { RulesButton } from "@/components/rules"
import { Leaderboard } from "@/components/screens/board"
import { CategoryPicker, ImposterSettings, PointsSettings, TimeLimitSettings, imposterPointRows } from "@/components/settings"
import type { Category } from "@/lib/api"
import { MAX_PLAYERS, MIN_PLAYERS, initialGame, maxImposters, selectedCategories, toggled } from "@/lib/game"
import { isDefault, reset } from "@/lib/game-settings"
import { type Member, type Room, type RoomClient, type Settings, roomSettings, settingsCommand } from "@/lib/room"
import { ShareLink } from "./share"
import { Tap } from "./tap"

type Props = {
  room: Room
  client: RoomClient
  busy: boolean
  categories: Category[] | null
  categoriesFailed: boolean
  onLoadCategories: () => void
  onLeave: () => void
}

/** Between games, and after a cancelled round, when the game goes on. */
export function Lobby({ room, client, busy, categories, categoriesFailed, onLoadCategories, onLeave }: Props) {
  const { me, members, requests, game, last_game } = room
  const [removing, setRemoving] = useState<Member | null>(null)
  const { settings, categories: chosen } = roomSettings(room)
  /** The minutes the time limit comes back with when it is turned on again. */
  const [minutes, setMinutes] = useState(settings.timer ?? initialGame.minutes)
  const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, members.length))
  const imposters = Math.max(1, Math.min(settings.imposters, maxImposters(players)))
  // The server starts a room with the same categories chosen as on one phone.
  const selected = categories ? selectedCategories(chosen, categories) : chosen
  const current: Settings = { ...settings, imposters }
  const customPoints = !isDefault("imposter", settings.points, ["points"])
  const reason =
    members.length < MIN_PLAYERS ? `Potrebna su barem ${MIN_PLAYERS} igrača.`
      : members.length > MAX_PLAYERS ? `Najviše je ${MAX_PLAYERS} igrača.`
        : categories && !selected.length ? "Za igru odaberi barem jednu kategoriju."
          : ""

  // Daily limits change with every round, so ask on each visit.
  useEffect(() => {
    if (me.is_host || !categories) onLoadCategories()
  }, [me.is_host])

  const change = (patch: Partial<Settings>, picked = selected) => void client.send("current/settings/", settingsCommand({ ...current, ...patch }, picked))
  const setTimer = (timer: number | null) => {
    if (timer !== null) setMinutes(timer)
    change({ timer })
  }

  const start = async () => {
    const same = imposters === settings.imposters && selected.join() === chosen.join()
    if (!same && !(await client.send("current/settings/", settingsCommand(current, selected)))) return
    await client.send("current/start/", { after: null })
  }

  const names = (categories ?? []).filter((c) => chosen.includes(c.id)).map((c) => c.name)

  return (
    <section className="s">
      <header className="w wide top">
        <button className="ic" aria-label="Izađi iz sobe" onClick={onLeave}><Icon>{CLOSE}</Icon></button>
        <h1>Soba</h1>
      </header>
      <div className="scr">
        <div className="w wide cols">
          <div>
            {game && <p className="blk notice" role="status">Runda je poništena jer je netko izašao iz igre.</p>}
            {me.is_host && requests.length > 0 && (
              <div className="blk">
                <h2>Žele ući</h2>
                <ul className="people">
                  {requests.map((request) => (
                    <li key={request.id} className="asking">
                      <b>{request.name}</b>
                      <Tap className="yes" disabled={busy} onTap={() => void client.send("current/members/", { member: request.id, action: "accept" })}>Prihvati</Tap>
                      <Tap disabled={busy} onTap={() => void client.send("current/members/", { member: request.id, action: "decline" })}>Odbij</Tap>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="blk invite">
              <h2>Kod sobe</h2>
              <p className="d code">{room.code}</p>
              <ShareLink code={room.code} />
            </div>
            <div className="blk">
              <h2>{`U sobi: ${members.length}`}</h2>
              <ul className="people">
                {members.map((member) => (
                  <li key={member.id} className={member.away ? "away" : undefined}>
                    <Pawn color={member.color} />
                    <b>
                      {member.name}
                      <small>{[member.is_host && "Domaćin", member.id === me.member && "Ti", member.away && "Ne javlja se"].filter(Boolean).join(" · ")}</small>
                    </b>
                    {me.is_host && member.id !== me.member && (
                      <button className="rm" aria-label={`Ukloni: ${member.name}`} onClick={() => setRemoving(member)}>
                        <Icon size={20}>{CLOSE}</Icon>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div>
            {me.is_host ? (
              <>
                <ImposterSettings
                  players={players}
                  imposters={imposters}
                  hint={settings.hints}
                  disabled={busy}
                  onImposters={(count) => change({ imposters: count })}
                  onHint={() => change({ hints: !settings.hints })}
                />
                <TimeLimitSettings
                  timed={settings.timer !== null}
                  minutes={settings.timer ?? minutes}
                  disabled={busy}
                  onTimed={() => setTimer(settings.timer === null ? minutes : null)}
                  onMinutes={setTimer}
                />
                <PointsSettings
                  rows={imposterPointRows(settings.points, (reason, points) => change({ points: { ...settings.points, [reason]: points } }))}
                  custom={customPoints}
                  disabled={busy}
                  onReset={() => change({ points: reset("imposter").points })}
                />
                <CategoryPicker
                  categories={categories}
                  failed={categoriesFailed}
                  onRetry={onLoadCategories}
                  selected={selected}
                  onToggle={(id) => change({}, toggled(selected, id))}
                />
              </>
            ) : (
              <div className="blk">
                <h2>Postavke</h2>
                <dl className="facts">
                  <dt>Uljezi</dt>
                  <dd>{settings.imposters}</dd>
                  <dt>Hint za uljeze</dt>
                  <dd>{settings.hints ? "Da" : "Ne"}</dd>
                  <dt>Vrijeme za raspravu</dt>
                  <dd>{settings.timer === null ? "Bez ograničenja" : `${settings.timer} min`}</dd>
                  <dt>Bodovanje</dt>
                  <dd>{customPoints ? "Prilagođeno" : "Zadano"}</dd>
                  <dt>Kategorije</dt>
                  <dd>{names.length ? names.join(", ") : "Još nisu odabrane"}</dd>
                </dl>
              </div>
            )}
            {game ? (
              <>
                <h2 className="part">Poredak</h2>
                <Leaderboard rows={game.players} />
              </>
            ) : last_game && (
              <>
                <h2 className="part">Zadnja igra</h2>
                <Leaderboard rows={last_game.players} />
              </>
            )}
            <RulesButton />
          </div>
        </div>
      </div>
      <div className="w foot">
        {me.is_host ? (
          <>
            {reason && <p className="err" id="start-reason" role="status">{reason}</p>}
            <Tap className="btn" disabled={busy || !!reason} aria-describedby={reason ? "start-reason" : undefined} onTap={() => void start()}>
              {game ? "Sljedeća runda" : "Pokreni igru"}
            </Tap>
            {game && <Tap className="txt" disabled={busy} onTap={() => void client.send("current/finish/", { game: game.key })}>Završi igru</Tap>}
          </>
        ) : (
          <p className="waiting" role="status">Domaćin pokreće igru.</p>
        )}
      </div>
      {removing && <RemoveModal member={removing} busy={busy} client={client} onClose={() => setRemoving(null)} />}
    </section>
  )
}

export function RemoveModal({ member, busy, client, inRound, onClose }: { member: Member; busy: boolean; client: RoomClient; inRound?: boolean; onClose: () => void }) {
  const remove = async () => {
    if (await client.send("current/members/", { member: member.id, action: "remove" })) onClose()
  }
  return (
    <Modal title={`Ukloniti: ${member.name}?`} onClose={onClose}>
      <p>{inRound ? "Runda se poništava bez bodova, a ostali igraju dalje." : "Za povratak treba novi zahtjev."}</p>
      <button className="btn" disabled={busy} onClick={remove}>Ukloni</button>
      <button className="txt" onClick={onClose}>Odustani</button>
    </Modal>
  )
}
