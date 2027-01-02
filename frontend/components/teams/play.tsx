import { type CSSProperties, type Dispatch, type ReactNode, useEffect, useState } from "react"
import { Pawn } from "@/components/pawn"
import { Leaderboard } from "@/components/screens/board"
import { Clock } from "@/components/screens/discuss"
import { Stepper } from "@/components/settings"
import type { Card } from "@/lib/api"
import type { GuessPoints } from "@/lib/game-settings"
import { plural } from "@/lib/plural"
import {
  type Outcome, type TeamAction, type TeamGame, type Turn, leadingTeams, nextOutcome, onTurn, remainingMs, teamName, turnPoints,
} from "@/lib/teams"
import { useTapGuard } from "@/lib/tap-guard"
import { useWakeLock } from "@/lib/wake-lock"
import type { Supply } from "./game"

type Props = { game: TeamGame; dispatch: Dispatch<TeamAction>; unit?: Unit }

/** How a game names its score, wherever it is shown. `count` says an amount, for the screens that name it. */
export type Unit = { name: string; edit: string; inTurn: string; lost: string; count?: (n: number) => string }
export const POINTS_UNIT: Unit = { name: "Bodovi", edit: "Uredi bodove", inTurn: "Bodovi u potezu", lost: "Bodovi iz ovog poteza se ne računaju." }
export const COINS_UNIT: Unit = {
  name: "Novčići",
  edit: "Uredi novčiće",
  inTurn: "Novčići u potezu",
  lost: "Novčići iz ovog poteza se ne računaju.",
  count: (n) => plural(Math.abs(n), "novčić", "novčića", "novčića"),
}
type Ending = { onFinish: () => void }

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0")

/** The standing, whose points can be corrected. */
export function Standing({ game: { teams }, dispatch, unit = POINTS_UNIT }: Props) {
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
                <Stepper label={`${unit.name}: ${name}`} value={team.points} min={-999} max={999} onChange={(points) => dispatch({ type: "adjust", team: i, by: points - team.points })} />
              </li>
            )
          })}
        </ul>
      ) : (
        <Leaderboard rows={teams.map((t, i) => ({ id: t.color, name: teamName(teams, i), color: t.color, points: t.points }))} />
      )}
      <button className="txt" onClick={() => setEditing(!editing)}>{editing ? "Gotovo" : unit.edit}</button>
    </>
  )
}

/**
 * Between turns: the team on turn with `lines` about it, then what the game puts there (`children`), the standing and
 * the `rules` button. `badge` goes under the lines.
 */
export function ReadyScreen({ game, dispatch, unit, error, busy, onRetry, onFinish, lines, badge, rules, children, empty = !game.deck.length }: Props & Supply & Ending & {
  lines: string[]
  /** Whether there is no card for the turn. */
  empty?: boolean
  badge?: ReactNode
  rules: ReactNode
  children?: ReactNode
}) {
  const { team } = onTurn(game)
  const guarded = useTapGuard()
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <div className="crew"><Pawn color={game.teams[team].color} /></div>
          <h1>{teamName(game.teams, team)}</h1>
          {lines.map((line) => <p key={line}>{line}</p>)}
          {badge}
        </div>
      </div>
      <div className="scr">
        <div className="w">
          {children}
          <Standing game={game} dispatch={dispatch} unit={unit} />
          {rules}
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
function CardInPlay({ card, forbidden, onPlay }: { card: Card; forbidden: boolean; onPlay: (outcome: Outcome) => void }) {
  const guarded = useTapGuard()
  const longest = Math.max(6, ...card.text.split(/\s/).map((part) => part.length))
  return (
    <>
      <div className="scr">
        <div className="w tcard">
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

/** The time left in a turn, ticking while the clock runs, and the end of the turn when it is up. */
export function useTurnClock(game: TeamGame, turn: Turn, dispatch: Dispatch<TeamAction>) {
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
  return { running, left }
}

/** The clock, the pause button and `score`, over a turn. */
export function TurnBar({ running, left, score, dispatch, unit = POINTS_UNIT }: { running: boolean; left: number; score: number; dispatch: Dispatch<TeamAction>; unit?: Unit }) {
  return (
    <div className="w tbar">
      <Clock seconds={Math.ceil(left / 1000)} />
      <button className="pz" onClick={() => dispatch({ type: running ? "pause" : "resume", now: Date.now() })}>{running ? "Pauza" : "Nastavi"}</button>
      <b className="pts" aria-label={unit.inTurn}>{signed(score)}</b>
    </div>
  )
}

/** The turn: the clock, the card on the screen and the points so far, each outcome worth what `points` says. */
export function TurnScreen({ game, turn, dispatch, error, busy, onRetry, points }: Props & Supply & { turn: Turn; points: GuessPoints }) {
  const { running, left } = useTurnClock(game, turn, dispatch)
  const card = game.deck[0]
  return (
    <section className="s time tturn">
      <TurnBar running={running} left={left} score={turnPoints(turn, points)} dispatch={dispatch} />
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

export const OUTCOMES: Record<Outcome, string> = { hit: "Pogođeno", forbidden: "Zabranjeno", skip: "Nije pogođeno" }

/**
 * After a turn: every word with its outcome, which a tap changes, and then what the game adds (`children`).
 * `total` is what the turn brings the team on turn; `worth` and `describe` what a word brings and what is said of it.
 */
export function ReviewScreen({ game, turn, dispatch, unit = POINTS_UNIT, total, worth, describe = (o) => OUTCOMES[o], children }: Props & {
  turn: Turn
  total: number
  worth: (outcome: Outcome, index: number) => number
  describe?: (outcome: Outcome, index: number) => string
  children?: ReactNode
}) {
  const { team } = onTurn(game)
  const guarded = useTapGuard()
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <h1>Kraj poteza</h1>
          <p>{`${teamName(game.teams, team)}: ${signed(total)}${unit.count ? ` ${unit.count(total)}` : ""}`}</p>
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
                  <small>{describe(outcome, index)}</small>
                  <i>{signed(worth(outcome, index))}</i>
                </button>
              </li>
            ))}
          </ul>
          {children}
        </div>
      </div>
      <div className="w foot"><button className="btn" onClick={guarded(() => dispatch({ type: "confirm" }))}>Dalje</button></div>
    </section>
  )
}

export function FinalScreen({ game, dispatch, unit }: Props) {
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
      <div className="scr"><div className="w"><Standing game={game} dispatch={dispatch} unit={unit} /></div></div>
      <div className="w foot"><button className="btn" onClick={() => dispatch({ type: "reset" })}>Nova igra</button></div>
    </section>
  )
}
