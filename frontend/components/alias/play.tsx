import { type CSSProperties, type Dispatch, useEffect, useState } from "react"
import { Pawn } from "@/components/pawn"
import { Leaderboard } from "@/components/screens/board"
import { Clock } from "@/components/screens/discuss"
import { Stepper } from "@/components/settings"
import {
  type Alias, type AliasAction, type Outcome, POINTS, type Turn, circle, leadingTeams, memberName, nextOutcome, onTurn, remainingMs, teamName, turnPoints,
} from "@/lib/alias"
import type { AliasCard } from "@/lib/api"
import { useTapGuard } from "@/lib/tap-guard"
import { useWakeLock } from "@/lib/wake-lock"
import { AliasRulesButton } from "./rules"

type Props = { game: Alias; dispatch: Dispatch<AliasAction> }
/** `onRetry` asks for more cards. */
type Supply = { error: string; busy: boolean; onRetry: () => void }
type Ending = { onFinish: () => void }

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0")

/** The standing, whose points can be corrected. */
function Standing({ game: { teams }, dispatch }: Props) {
  const [editing, setEditing] = useState(false)
  return (
    <>
      {editing ? (
        // In the order of play, so that the rows do not move under the finger.
        <ul className="blk edit">
          {teams.map((team, i) => {
            const name = teamName(teams, i)
            return (
              <li className="row" key={team.color}>
                <b>{name}</b>
                <Stepper label={`Bodovi: ${name}`} value={team.points} min={-999} max={999} onChange={(points) => dispatch({ type: "adjust", team: i, by: points - team.points })} />
              </li>
            )
          })}
        </ul>
      ) : (
        <Leaderboard rows={teams.map((t, i) => ({ id: t.color, name: teamName(teams, i), color: t.color, points: t.points }))} />
      )}
      <button className="txt" onClick={() => setEditing(!editing)}>{editing ? "Gotovo" : "Uredi bodove"}</button>
    </>
  )
}

/** Between turns: who explains next, and the standing. */
export function ReadyScreen({ game, dispatch, error, busy, onRetry, onFinish }: Props & Supply & Ending) {
  const { team, member } = onTurn(game)
  const guarded = useTapGuard()
  const empty = !game.deck.length
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <div className="crew"><Pawn color={game.teams[team].color} /></div>
          <h1>{teamName(game.teams, team)}</h1>
          <p>{`${circle(game)}. krug · Objašnjava: ${memberName(game.teams[team], member)}`}</p>
        </div>
      </div>
      <div className="scr">
        <div className="w">
          <p className="blk notice">{game.forbidden ? "Uzmi mobitel i sakrij ga od svoje ekipe. Protivnici gledaju s tobom." : "Uzmi mobitel i sakrij ga od svoje ekipe."}</p>
          <Standing game={game} dispatch={dispatch} />
          <AliasRulesButton forbidden={game.forbidden} />
        </div>
      </div>
      <div className="w foot">
        {empty && error && <p className="err" role="alert">{error}</p>}
        {empty
          ? <button className="btn" disabled={busy} onClick={onRetry}>{busy ? "Učitavanje…" : "Pokušaj ponovno"}</button>
          : <button className="btn" onClick={guarded(() => dispatch({ type: "startTurn", now: Date.now() }))}>Kreni</button>}
        {game.turns > 0 && <button className="txt" onClick={onFinish}>Završi igru</button>}
      </div>
    </section>
  )
}

/** One card, with its forbidden words if the game has them. Rendered with its id as the key, so a double tap does not judge the next one too. */
function CardInPlay({ card, forbidden, onPlay }: { card: AliasCard; forbidden: boolean; onPlay: (outcome: Outcome) => void }) {
  const guarded = useTapGuard()
  const longest = Math.max(6, ...card.text.split(/\s/).map((part) => part.length))
  return (
    <>
      <div className="scr">
        <div className="w acard">
          <h1 style={{ "--len": longest } as CSSProperties}>{card.text}</h1>
          {forbidden && card.forbidden.length > 0 && (
            <ul aria-label="Zabranjene riječi">{card.forbidden.map((word) => <li key={word}>{word}</li>)}</ul>
          )}
        </div>
      </div>
      <div className="w foot judge">
        {forbidden && <button className="btn" onClick={guarded(() => onPlay("forbidden"))}>Zabranjeno</button>}
        <button className="btn inv" onClick={guarded(() => onPlay("skip"))}>Preskoči</button>
        <button className="btn ok" onClick={guarded(() => onPlay("hit"))}>Točno</button>
      </div>
    </>
  )
}

export function TurnScreen({ game, turn, dispatch, error, busy, onRetry }: Props & Supply & { turn: Turn }) {
  const running = turn.runningSince !== null
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [running])
  useWakeLock(running)

  const left = remainingMs(game, turn, now)
  useEffect(() => {
    if (left > 0) return
    navigator.vibrate?.([200, 100, 200])
    dispatch({ type: "endTurn", now: Date.now() })
  }, [left === 0])

  const card = game.deck[0]
  return (
    <section className="s time aturn">
      <div className="w tbar">
        <Clock seconds={Math.ceil(left / 1000)} />
        <button className="pz" onClick={() => dispatch({ type: running ? "pause" : "resume", now: Date.now() })}>{running ? "Pauza" : "Nastavi"}</button>
        <b className="pts" aria-label="Bodovi u potezu">{signed(turnPoints(turn))}</b>
      </div>
      {!running ? (
        <div className="mid"><h2>Pauza</h2></div>
      ) : card ? (
        <CardInPlay key={card.id} card={card} forbidden={game.forbidden} onPlay={(outcome) => dispatch({ type: "play", card: card.id, outcome })} />
      ) : (
        <>
          <div className="mid w"><h2 role="status">{busy ? "Učitavanje…" : error || "Nema više riječi."}</h2></div>
          <div className="w foot">
            <button className="btn inv" disabled={busy} onClick={onRetry}>Pokušaj ponovno</button>
            <button className="txt" onClick={() => dispatch({ type: "endTurn", now: Date.now() })}>Završi potez</button>
          </div>
        </>
      )}
    </section>
  )
}

const OUTCOMES: Record<Outcome, string> = { hit: "Pogođeno", forbidden: "Zabranjeno", skip: "Nije pogođeno" }

/** After a turn: every word with its outcome, which a tap changes. */
export function ReviewScreen({ game, turn, dispatch }: Props & { turn: Turn }) {
  const { team } = onTurn(game)
  const guarded = useTapGuard()
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <h1>Kraj poteza</h1>
          <p>{`${teamName(game.teams, team)}: ${signed(turnPoints(turn))}`}</p>
        </div>
      </div>
      <div className="scr">
        <div className="w">
          {turn.played.length > 0 && <p className="blk notice">Dodirni riječ za ispravak.</p>}
          <ul className="played">
            {turn.played.map(({ card, outcome }, index) => (
              <li key={card.id}>
                <button className={outcome} onClick={() => dispatch({ type: "correct", index, outcome: nextOutcome(game.forbidden, outcome) })}>
                  <b>{card.text}</b>
                  <small>{OUTCOMES[outcome]}</small>
                  <i>{signed(POINTS[outcome])}</i>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="w foot"><button className="btn" onClick={guarded(() => dispatch({ type: "confirm" }))}>Dalje</button></div>
    </section>
  )
}

export function AliasFinalScreen({ game, dispatch }: Props) {
  const winners = leadingTeams(game.teams)
  const names = winners.map((i) => teamName(game.teams, i))
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <div className="crew">{winners.slice(0, 4).map((i) => <Pawn key={i} color={game.teams[i].color} className="pop" />)}</div>
          <h1>{names.length > 1 ? "Izjednačeno" : `Pobjeđuje ${names[0]}`}</h1>
          {names.length > 1 && <p>{`${names.slice(0, -1).join(", ")} i ${names.at(-1)}`}</p>}
        </div>
      </div>
      <div className="scr"><div className="w"><Standing game={game} dispatch={dispatch} /></div></div>
      <div className="w foot"><button className="btn" onClick={() => dispatch({ type: "reset" })}>Nova igra</button></div>
    </section>
  )
}
