import { useEffect, useMemo, useRef, useState } from "react"
import { CHECK, Icon } from "@/components/icons"
import { Pawn } from "@/components/pawn"
import { RulesButton } from "@/components/rules"
import { Leaderboard, RoundReport, VotesReport } from "@/components/screens/board"
import { Clock } from "@/components/screens/discuss"
import { BallotPicker, Outcome } from "@/components/screens/vote"
import { SecretCard } from "@/components/secret-card"
import { SkipButton } from "@/components/skip"
import { WordFeedback } from "@/components/word-feedback"
import type { Feedback } from "@/lib/game"
import { type Member, type Room, type RoomClient, type RoomRound, discussionLeftMs, discussionMs, outcomeUnseen, playedSettings, roundTimer } from "@/lib/room"
import { RemoveModal } from "./lobby"
import { Tap } from "./tap"

type Props = { room: Room; round: RoomRound; client: RoomClient; busy: boolean }

/** Ratings by round, kept while the page is open. */
const ratings = new Map<string, Feedback>()

/** The seats still in the game. */
const stillIn = (round: RoomRound) => round.players.map((_, seat) => seat).filter((seat) => !round.out.includes(seat))

const waitingFor = (text: string) => <p className="waiting" role="status">{text}</p>

export function RoundScreen({ skew, ...props }: Props & { skew: number }) {
  const { round } = props
  /** The round whose vote this phone saw, so that its outcome is shown before the next screen. */
  const [voted, setVoted] = useState<string | null>(null)
  const [seen, setSeen] = useState<string | null>(null)
  useEffect(() => {
    if (round.phase === "vote") setVoted(round.key)
  }, [round.key, round.phase])

  const unseen = outcomeUnseen(round, voted, seen)
  const see = () => setSeen(round.key)

  // Keyed, so that every phase starts afresh: cards covered, no choice made, taps guarded.
  const key = `${round.key}-${round.phase}-${round.ballot}`
  switch (round.phase) {
    case "roles":
      return <Roles key={key} {...props} />
    case "discuss":
      return <Discuss key={key} {...props} skew={skew} />
    case "vote":
      return <Vote key={key} {...props} />
    case "result":
      return <Result key={key} {...props} />
    case "guess":
      return unseen ? <Result key={key} {...props} onSeen={see} /> : <Guess key={key} {...props} />
    case "board":
      return unseen ? <Result key={key} {...props} onSeen={see} /> : <Board key={key} {...props} />
  }
}

function RoleCard({ round }: { round: RoomRound }) {
  const me = round.me!
  const { name, color } = round.players[me.seat]
  return <SecretCard name={name} color={color} imposter={me.role === "imposter"} secret={me.secret} />
}

/** The player's own role again, covered until they uncover it. */
function Peek({ round, onClose }: { round: RoomRound; onClose: () => void }) {
  return (
    <section className="s pass">
      <RoleCard round={round} />
      <div className="w foot"><Tap className="btn" autoFocus onTap={onClose}>Natrag</Tap></div>
    </section>
  )
}

/** Players by seat; `mark` says who is done. */
function People({ room, round, seats, mark, onRemove }: { room: Room; round: RoomRound; seats: number[]; mark?: number[]; onRemove?: (member: Member) => void }) {
  return (
    <ul className="people chips">
      {seats.map((seat) => {
        const { player, name, color } = round.players[seat]
        const id = room.game?.players.find((p) => p.id === player)?.member
        const member = room.members.find((m) => m.id === id)
        const done = mark?.includes(seat)
        return (
          <li key={seat} className={member?.away ? "away" : undefined}>
            <Pawn color={color} />
            <b>
              {name}
              {member?.away && <small>Ne javlja se</small>}
            </b>
            {done && <span className="done" role="img" aria-label="Gotovo"><Icon size={18}>{CHECK}</Icon></span>}
            {onRemove && !done && member?.away && member.id !== room.me.member && (
              <button className="yes" onClick={() => onRemove(member)}>Ukloni</button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Roles({ room, round, client, busy }: Props) {
  const { me } = round
  const count = `Spremni: ${round.ready.length} od ${round.players.length}`
  const force = room.me.is_host && (
    <>
      <Tap className="txt" disabled={busy} onTap={() => void client.send("current/discuss/", { round: round.key, ballot: round.ballot })}>Nastavi bez čekanja</Tap>
      <SkipButton busy={busy} onSkip={() => void client.send("current/skip/", { round: round.key, ballot: round.ballot })} />
    </>
  )
  if (!me) return <Watching title="Uloge su podijeljene." note={count}>{force}</Watching>
  const ready = round.ready.includes(me.seat)
  return (
    <section className="s pass">
      <RoleCard round={round} />
      <div className="w foot">
        <p className="waiting" role="status">{ready ? `Čekamo ostale. ${count}` : count}</p>
        <Tap className="btn" disabled={busy || ready} onTap={() => void client.send("current/ready/", { round: round.key })}>Spremno</Tap>
        {force}
      </div>
    </section>
  )
}

/** For someone who joined during the round. */
function Watching({ title, note, children }: { title: string; note: string; children?: React.ReactNode }) {
  return (
    <section className="s res">
      <div className="mid w">
        <h1>{title}</h1>
        <p role="status">{note}</p>
        <p>Igraš od sljedeće runde.</p>
      </div>
      <div className="w foot">{children}</div>
    </section>
  )
}

function Discuss({ room, round, client, busy, skew }: Props & { skew: number }) {
  const [now, setNow] = useState(() => Date.now())
  const [peeking, setPeeking] = useState(false)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [])
  const elapsed = discussionMs(round, now, skew)
  const left = discussionLeftMs(roundTimer(room, round), elapsed)
  const timeUp = left === 0
  const wasUp = useRef(timeUp)
  useEffect(() => {
    if (timeUp && !wasUp.current) navigator.vibrate?.([200, 100, 200])
    wasUp.current = timeUp
  }, [timeUp])
  if (peeking && round.me) return <Peek round={round} onClose={() => setPeeking(false)} />
  return (
    <section className="s time">
      <div className="scr">
        <div className="mid w">
          {/* Rounded up with a time limit, so that 0:00 shows only once the time is really up. */}
          <Clock seconds={left === null ? Math.floor(elapsed / 1000) : Math.ceil(left / 1000)} />
          {timeUp && <h2 role="alert">Vrijeme je isteklo!</h2>}
          {!round.me && <p>Igraš od sljedeće runde.</p>}
          {round.me && round.out.includes(round.me.seat) && <p>Ne glasaš, samo pratiš.</p>}
          <h2>Još u igri</h2>
          <People room={room} round={round} seats={stillIn(round)} />
          {round.me && <button className="pz" onClick={() => setPeeking(true)}>Moja uloga</button>}
        </div>
      </div>
      <div className="w foot">
        {room.me.is_host ? (
          <>
            <Tap className="btn inv" disabled={busy} onTap={() => void client.send("current/voting/", { round: round.key, ballot: round.ballot })}>Pokreni glasanje</Tap>
            <SkipButton busy={busy} onSkip={() => void client.send("current/skip/", { round: round.key, ballot: round.ballot })} />
          </>
        ) : (
          waitingFor("Domaćin pokreće glasanje.")
        )}
      </div>
    </section>
  )
}

function Vote({ room, round, client, busy }: Props) {
  const { me } = round
  const [removing, setRemoving] = useState<Member | null>(null)
  useEffect(() => {
    navigator.vibrate?.(30)
  }, [])
  const voters = stillIn(round)
  const playing = !!me && voters.includes(me.seat)

  if (playing && !round.voted.includes(me.seat)) {
    return (
      <BallotPicker
        players={round.players}
        others={voters.filter((seat) => seat !== me.seat)}
        lead="Odaberi jednu osobu. Glas je tajan."
        busy={busy}
        onConfirm={(target) => void client.send("current/vote/", { round: round.key, ballot: round.ballot, target })}
      />
    )
  }
  return (
    <section className="s vote">
      <div className="w mid-w">
        <h1>{playing ? "Glas je predan" : "Glasanje traje"}</h1>
        <p className="lead" role="status">{`Glasali: ${round.voted.length} od ${voters.length}`}</p>
        {!playing && <p className="lead">{me ? "Ne glasaš, samo pratiš." : "Igraš od sljedeće runde."}</p>}
      </div>
      <div className="scr">
        <div className="w mid-w">
          <People room={room} round={round} seats={voters} mark={round.voted} onRemove={room.me.is_host ? setRemoving : undefined} />
        </div>
      </div>
      <div className="w foot">{waitingFor("Čekamo ostale glasove.")}</div>
      {removing && <RemoveModal member={removing} busy={busy} client={client} inRound onClose={() => setRemoving(null)} />}
    </section>
  )
}

/** Who the last ballot put out. `onSeen` is given when the round is already over. */
function Result({ room, round, client, busy, onSeen }: Props & { onSeen?: () => void }) {
  const ballot = round.last_ballot
  if (!ballot) return <Watching title="Glasanje je završilo." note="Čekamo domaćina." />
  const accused = round.players[ballot.out]
  const caught = ballot.was_imposter
  const counts = round.players.map((_, seat) => ballot.counts.find((c) => c.seat === seat)?.votes ?? 0)
  const at = { round: round.key, ballot: round.ballot }
  const button = `btn ${caught ? "inv" : ""}`
  const messages = [
    ...(ballot.tied.length > 1 ? ["Izjednačeno, odlučio je slučaj."] : []),
    !onSeen ? (caught ? "Bravo! Runda ide dalje." : "Pogrešno. Runda ide dalje.")
      : caught ? "Time su uhvaćeni svi uljezi." : "Pogrešno, a ostalo je premalo civila za pobjedu.",
    ...(!onSeen && caught && round.me?.seat === ballot.out ? [`Ne govori riječ${playedSettings(room).hints ? " ni hint" : ""}.`] : []),
  ]
  return (
    <Outcome accused={accused} caught={caught} messages={messages} players={round.players} counts={counts}>
      {onSeen ? (
        <Tap className={button} onTap={onSeen}>{round.phase === "board" ? "Pogledaj rezultate" : "Dalje"}</Tap>
      ) : room.me.is_host ? (
        <>
          <Tap className={button} disabled={busy} onTap={() => void client.send("current/voting/", at)}>Glasaj ponovno</Tap>
          <Tap className="txt" disabled={busy} onTap={() => void client.send("current/discuss/", at)}>Natrag na raspravu</Tap>
          <SkipButton busy={busy} onSkip={() => void client.send("current/skip/", { round: round.key, ballot: round.ballot })} />
        </>
      ) : (
        waitingFor("Domaćin bira: rasprava ili novo glasanje.")
      )}
    </Outcome>
  )
}

function Guess({ round, client, busy }: Props) {
  const [peeking, setPeeking] = useState(false)
  useEffect(() => {
    navigator.vibrate?.([30, 40, 30])
  }, [])
  const seat = round.last_ballot?.out
  const imposter = seat === undefined ? undefined : round.players[seat]
  const name = imposter?.name ?? "Uljez"
  const judge = round.judge === null ? null : round.players[round.judge]
  const judging = !!round.me && round.me.seat === round.judge
  const guessing = !!round.me && round.me.seat === seat
  const guess = (guessed: boolean) => void client.send("current/guess/", { round: round.key, guessed })

  if (peeking && judging) return <Peek round={round} onClose={() => setPeeking(false)} />
  return (
    <section className="s res accent">
      <div className="scr">
        <div className="mid w" role="status">
          {imposter && <Pawn color={imposter.color} mask className="pop" />}
          <h1>{guessing ? "Koja je riječ?" : `${name} pogađa riječ`}</h1>
          {round.last_ballot && round.last_ballot.tied.length > 1 && <p>Izjednačeno, odlučio je slučaj.</p>}
          <p>{guessing ? "Uljez je uhvaćen. Reci riječ naglas." : `${name} je uljez i sada naglas pogađa riječ.`}</p>
          {!judging && judge && <p>{`Presudu upisuje ${judge.name}.`}</p>}
        </div>
      </div>
      <div className="w foot">
        {judging ? (
          <>
            <Tap className="btn inv" disabled={busy} onTap={() => guess(true)}>Pogođeno</Tap>
            <Tap className="txt" disabled={busy} onTap={() => guess(false)}>Nije pogođeno</Tap>
            <button className="txt" onClick={() => setPeeking(true)}>Moja uloga</button>
          </>
        ) : (
          waitingFor("Čekamo presudu.")
        )}
      </div>
    </section>
  )
}

function Board({ room, round, client, busy }: Props) {
  const { result, players, me } = round
  const [feedback, setFeedback] = useState(() => ratings.get(round.key))
  // The same object across polls: a new one would make the feedback box send unfinished text.
  const rated = useMemo(
    () => result && { ...result.word, category: 0, hints: result.hints, round_id: round.key },
    [round.key, !result],
  )
  if (!result || !rated) return <Watching title="Runda je gotova." note="Čekamo rezultate." />
  const { skipped, imposters, winner, word, hints, ballots, guessed, points } = result
  const rows = (room.game?.players ?? []).map((p) => {
    const seat = players.findIndex((s) => s.player === p.id)
    return { ...p, gained: points[seat], imposter: imposters.includes(seat) }
  })
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <div className="crew">{imposters.map((i) => <Pawn key={i} color={players[i].color} mask />)}</div>
          <h1>{skipped ? "Runda je preskočena" : winner === "civilians" ? "Civili pobjeđuju" : imposters.length === 1 ? "Uljez pobjeđuje" : "Uljezi pobjeđuju"}</h1>
          <p>{`Riječ je bila: ${word.text}`}</p>
          <p>{`${imposters.length === 1 ? "Uljez" : "Uljezi"}: ${imposters.map((i) => players[i].name).join(", ")}`}</p>
        </div>
      </div>
      <div className="scr">
        <div className="w">
          {/* A skipped round is not stored, so the server takes one opinion on it. */}
          {(skipped ? room.me.is_host : me) && (
            <WordFeedback
              word={rated}
              hints={hints}
              feedback={feedback}
              onChange={(next) => {
                ratings.set(round.key, next)
                setFeedback(next)
              }}
            />
          )}
          {!skipped ? (
            <RoundReport players={players} imposters={imposters} ballots={ballots} guessed={guessed} points={playedSettings(room).points} />
          ) : (
            ballots.length > 0 && <VotesReport players={players} ballots={ballots} />
          )}
          <Leaderboard rows={rows} />
          <RulesButton />
        </div>
      </div>
      <div className="w foot">
        {room.me.is_host ? (
          <>
            <Tap className="btn" disabled={busy} onTap={() => void client.send("current/start/", { after: round.key })}>Sljedeća runda</Tap>
            <Tap className="txt" disabled={busy || !room.game} onTap={() => void client.send("current/finish/", { game: room.game!.key })}>Završi igru</Tap>
          </>
        ) : (
          waitingFor("Domaćin pokreće sljedeću rundu.")
        )}
      </div>
    </section>
  )
}
